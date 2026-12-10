export interface User {
  id: string
  email: string
  displayName: string
  quotaBytes: number
  totpEnabled: boolean
}

export interface Folder {
  id: string
  parentId: string | null
  name: string
  createdAt: string
}

export interface FileItem {
  id: string
  folderId: string | null
  name: string
  mime: string
  size: string
  version: number
  createdAt: string
  updatedAt: string
}

export interface Execution {
  id: string
  command: string
  status: string
  exitCode: number | null
  timedOut: boolean
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  output?: string
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code)
  }
}

function readCookie(name: string): string | undefined {
  const row = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`))
  return row?.slice(name.length + 1)
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set('content-type', 'application/json')
  }
  const method = (options.method ?? 'GET').toUpperCase()
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = readCookie('vs_csrf')
    if (csrf) headers.set('x-csrf-token', decodeURIComponent(csrf))
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
    credentials: 'include',
  })

  if (!response.ok) {
    let code = `http_${response.status}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) code = body.error
    } catch {
      // non-JSON error body
    }
    throw new ApiError(response.status, code)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export function formatBytes(size: string | number): string {
  const bytes = typeof size === 'string' ? Number(size) : size
  if (!Number.isFinite(bytes)) return '?'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.code.replaceAll('_', ' ')
  if (err instanceof Error) return err.message
  return 'unexpected error'
}
