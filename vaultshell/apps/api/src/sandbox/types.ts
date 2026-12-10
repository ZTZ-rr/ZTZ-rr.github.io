import type { Readable } from 'node:stream'

export interface SandboxFile {
  name: string
  stream: Readable
}

export interface RunOptions {
  executionId?: string
  command: string
  files: SandboxFile[]
  timeoutSeconds?: number
  signal?: AbortSignal
  onOutput(chunk: string): void
}

export interface RunResult {
  exitCode: number | null
  timedOut: boolean
  output: string
}

export interface TerminalOptions {
  onOutput(chunk: string): void
  onExit?(): void
}

export interface InteractiveSession {
  write(data: string): void
  resize(cols: number, rows: number): Promise<void>
  close(): Promise<void>
}

export interface SandboxManager {
  available(): Promise<boolean>
  run(options: RunOptions): Promise<RunResult>
  openTerminal(options: TerminalOptions): Promise<InteractiveSession>
}
