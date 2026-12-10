import { randomUUID } from 'node:crypto'
import { PassThrough } from 'node:stream'
import Dockerode from 'dockerode'
import tar from 'tar-stream'
import type { Config } from '../config'
import { sanitizeFilename } from '../lib/paths'
import { streamToBuffer } from '../lib/streams'
import { buildHostConfig, SANDBOX_USER } from './config'
import type {
  InteractiveSession,
  RunOptions,
  RunResult,
  SandboxFile,
  SandboxManager,
  TerminalOptions,
} from './types'

class Semaphore {
  private active = 0
  private readonly waiters: Array<() => void> = []

  constructor(private readonly max: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
    this.active += 1
  }

  release(): void {
    this.active -= 1
    this.waiters.shift()?.()
  }
}

async function packFiles(files: SandboxFile[]): Promise<Buffer> {
  const pack = tar.pack()
  const chunks: Buffer[] = []
  pack.on('data', (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array))
  })
  const finished = new Promise<void>((resolve, reject) => {
    pack.on('end', resolve)
    pack.on('error', reject)
  })
  for (const file of files) {
    const data = await streamToBuffer(file.stream)
    pack.entry(
      { name: sanitizeFilename(file.name), size: data.length, mode: 0o644, uid: 1000, gid: 1000 },
      data,
    )
  }
  pack.finalize()
  await finished
  return Buffer.concat(chunks)
}

export class DockerSandbox implements SandboxManager {
  private readonly docker = new Dockerode()
  private readonly semaphore: Semaphore

  constructor(private readonly config: Config) {
    this.semaphore = new Semaphore(config.EXECUTION_CONCURRENCY)
  }

  async available(): Promise<boolean> {
    try {
      await this.docker.ping()
      return true
    } catch {
      return false
    }
  }

  /** Removes sandbox containers left behind by a crash/restart. */
  async cleanupStale(): Promise<number> {
    try {
      const containers = await this.docker.listContainers({
        all: true,
        filters: { label: ['vaultshell.sandbox=true'] },
      })
      await Promise.all(
        containers.map((c) => this.docker.getContainer(c.Id).remove({ force: true }).catch(() => {})),
      )
      return containers.length
    } catch {
      return 0
    }
  }

  private async createContainer(): Promise<Dockerode.Container> {
    const container = await this.docker.createContainer({
      name: sandboxContainerName(),
      Image: this.config.SANDBOX_IMAGE,
      Cmd: ['sleep', 'infinity'],
      WorkingDir: '/workspace',
      User: SANDBOX_USER,
      Env: ['HOME=/home/sandbox', 'TMPDIR=/tmp'],
      Tty: false,
      Labels: { 'vaultshell.sandbox': 'true' },
      HostConfig: buildHostConfig(this.config),
    })
    await container.start()
    return container
  }

  async run(options: RunOptions): Promise<RunResult> {
    await this.semaphore.acquire()
    const container = await this.createContainer()
    const maxOutput = this.config.SANDBOX_MAX_OUTPUT_KB * 1024
    let output = ''
    const append = (chunk: Buffer | string): void => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (output.length >= maxOutput) return
      const slice = text.slice(0, maxOutput - output.length)
      output += slice
      options.onOutput(slice)
    }

    let timedOut = false
    try {
      if (options.files.length > 0) {
        await container.putArchive(await packFiles(options.files), { path: '/workspace' })
      }

      const exec = await container.exec({
        Cmd: ['/bin/bash', '-lc', options.command],
        AttachStdout: true,
        AttachStderr: true,
        WorkingDir: '/workspace',
        User: SANDBOX_USER,
      })
      const stream = await exec.start({ Detach: false, Tty: false })
      const stdout = new PassThrough()
      const stderr = new PassThrough()
      stdout.on('data', append)
      stderr.on('data', append)
      this.docker.modem.demuxStream(stream, stdout, stderr)

      const ended = new Promise<void>((resolve) => {
        stream.once('end', resolve)
        stream.once('error', () => resolve())
      })
      const timeoutMs =
        (options.timeoutSeconds ?? this.config.SANDBOX_TIMEOUT_SECONDS) * 1000
      let timer: NodeJS.Timeout | undefined
      const timedOutPromise = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true
          resolve('timeout')
        }, timeoutMs)
      })
      const abortedPromise = new Promise<'aborted'>((resolve) => {
        if (options.signal?.aborted) return resolve('aborted')
        options.signal?.addEventListener('abort', () => resolve('aborted'), { once: true })
      })

      const winner = await Promise.race([ended.then(() => 'ended' as const), timedOutPromise, abortedPromise])
      if (timer) clearTimeout(timer)
      if (winner !== 'ended') {
        await container.kill({ signal: 'SIGKILL' }).catch(() => {})
      }
      await ended

      const info = await exec.inspect().catch(() => undefined)
      return { exitCode: info?.ExitCode ?? null, timedOut, output }
    } finally {
      await container.remove({ force: true }).catch(() => {})
      this.semaphore.release()
    }
  }

  async openTerminal(options: TerminalOptions): Promise<InteractiveSession> {
    await this.semaphore.acquire()
    const container = await this.createContainer()
    let closed = false
    let idleTimer: NodeJS.Timeout | undefined
    let maxTimer: NodeJS.Timeout | undefined

    const exec = await container.exec({
      Cmd: ['/bin/bash', '-l'],
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
      WorkingDir: '/workspace',
      User: SANDBOX_USER,
    })
    const stream = await exec.start({ hijack: true, stdin: true, Tty: true })

    const close = async (): Promise<void> => {
      if (closed) return
      closed = true
      if (idleTimer) clearTimeout(idleTimer)
      if (maxTimer) clearTimeout(maxTimer)
      stream.destroy()
      await container.remove({ force: true }).catch(() => {})
      this.semaphore.release()
      options.onExit?.()
    }

    const resetIdle = (): void => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(
        () => void close(),
        this.config.SANDBOX_IDLE_TIMEOUT_SECONDS * 1000,
      )
    }
    resetIdle()
    maxTimer = setTimeout(
      () => void close(),
      this.config.SANDBOX_IDLE_TIMEOUT_SECONDS * 2 * 1000,
    )

    stream.on('data', (chunk: Buffer) => {
      options.onOutput(chunk.toString('utf8'))
    })
    stream.once('end', () => void close())
    stream.once('error', () => void close())

    return {
      write(data: string): void {
        if (closed) return
        resetIdle()
        stream.write(data)
      },
      async resize(cols: number, rows: number): Promise<void> {
        try {
          await exec.resize({ h: rows, w: cols })
        } catch {
          // resizing is best effort
        }
      },
      close,
    }
  }
}

export function sandboxContainerName(): string {
  return `vaultshell-sandbox-${randomUUID()}`
}
