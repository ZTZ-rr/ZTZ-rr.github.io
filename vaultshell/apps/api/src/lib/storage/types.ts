import type { Readable } from 'node:stream'

export interface StorageDriver {
  put(key: string, data: Buffer | Readable, contentType?: string): Promise<void>
  getStream(key: string): Promise<Readable>
  getBuffer(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
  /** Present when the backend can serve downloads directly (S3). */
  signedUrl?(key: string, expiresSeconds: number): Promise<string>
}
