import { resolve, sep } from 'node:path'

/**
 * Normalizes a user-supplied filename. Never returns path separators,
 * control characters, or the special entries "." / "..".
 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .trim()
  if (!cleaned || /^[._]+$/.test(cleaned)) return 'unnamed'
  // Avoid Windows reserved device names if files ever leave the Linux sandbox.
  const safe = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned)
    ? `_${cleaned}`
    : cleaned
  return safe.slice(0, 200)
}

/** Object-storage key for a user's file. Owner id namespaces everything. */
export function storageKey(ownerId: string, fileId: string, version = 1): string {
  return `${ownerId}/${fileId}/v${version}`
}

/** Resolves `key` under `root`, throwing if the result escapes `root`. */
export function safeJoin(root: string, key: string): string {
  const resolvedRoot = resolve(root)
  const target = resolve(resolvedRoot, key)
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + sep)) {
    throw new Error('path escapes storage root')
  }
  return target
}
