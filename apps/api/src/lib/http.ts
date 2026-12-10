import { sanitizeFilename } from './paths'

/** Always served as an attachment, never inline. */
export function contentDisposition(name: string): string {
  const ascii = sanitizeFilename(name).replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'")
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}
