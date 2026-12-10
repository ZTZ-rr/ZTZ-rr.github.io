import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { safeJoin } from '../paths'
import type { StorageDriver } from './types'

/** Development/single-node backend. Paths are confined to `root`. */
export class LocalStorage implements StorageDriver {
  constructor(private readonly root: string) {}

  async put(key: string, data: Buffer | Readable): Promise<void> {
    const target = safeJoin(this.root, key)
    await mkdir(dirname(target), { recursive: true })
    const tmp = `${target}.${randomUUID()}.tmp`
    if (Buffer.isBuffer(data)) {
      await writeFile(tmp, data)
    } else {
      await pipeline(data, createWriteStream(tmp))
    }
    await rename(tmp, target)
  }

  async getStream(key: string): Promise<Readable> {
    const target = safeJoin(this.root, key)
    await stat(target)
    return createReadStream(target)
  }

  async getBuffer(key: string): Promise<Buffer> {
    return readFile(safeJoin(this.root, key))
  }

  async delete(key: string): Promise<void> {
    await rm(safeJoin(this.root, key), { force: true })
  }
}
