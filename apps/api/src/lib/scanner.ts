import net from 'node:net'

/** Content sniffing by magic bytes. Client-provided MIME types are never trusted. */
export function sniffMime(data: Buffer): string | undefined {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png'
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.subarray(0, 6).toString('ascii') === 'GIF87a' || data.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return 'image/gif'
  }
  if (data.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf'
  if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) {
    return 'application/zip'
  }
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) return 'application/gzip'
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
    return 'application/x-elf'
  }
  if (data.length >= 2 && data[0] === 0x4d && data[1] === 0x5a) return 'application/x-msdownload'
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))) {
    return 'application/wasm'
  }
  return undefined
}

export type ScanResult = 'clean' | 'infected' | 'skipped' | 'error'

/**
 * Streams a buffer to clamd using the INSTREAM protocol.
 * Returns 'error' on timeout/failure so callers can fail closed.
 */
export function scanWithClamav(data: Buffer, host: string, port: number): Promise<ScanResult> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    let response = ''
    let settled = false
    const finish = (result: ScanResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => finish('error'), 10_000)

    socket.on('connect', () => {
      socket.write('zINSTREAM\0')
      const chunkSize = 64 * 1024
      for (let offset = 0; offset < data.length; offset += chunkSize) {
        const chunk = data.subarray(offset, Math.min(offset + chunkSize, data.length))
        const length = Buffer.alloc(4)
        length.writeUInt32BE(chunk.length, 0)
        socket.write(length)
        socket.write(chunk)
      }
      socket.write(Buffer.from([0, 0, 0, 0]))
    })
    socket.on('data', (chunk) => {
      response += chunk.toString()
    })
    socket.on('end', () => {
      if (response.includes('FOUND')) finish('infected')
      else if (response.trim().endsWith('OK')) finish('clean')
      else finish('error')
    })
    socket.on('error', () => finish('error'))
  })
}
