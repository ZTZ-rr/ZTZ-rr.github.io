import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { api, errorMessage, formatBytes } from '../api'

interface ShareMeta {
  fileName: string
  size: string
  mime: string
  passwordProtected: boolean
  expiresAt: string | null
}

export default function SharePage() {
  const { token } = useParams<{ token: string }>()
  const [meta, setMeta] = useState<ShareMeta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [unlockToken, setUnlockToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    api<ShareMeta>(`/s/${token}`)
      .then((result) => {
        if (!cancelled) setMeta(result)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [token])

  async function unlock(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const result = await api<{ token: string | null }>(`/s/${token}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      })
      setUnlockToken(result.token)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const downloadUrl = token
    ? `/api/s/${token}/download${unlockToken ? `?token=${encodeURIComponent(unlockToken)}` : ''}`
    : '#'

  return (
    <div className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl">
        <h1 className="text-xl font-bold tracking-tight">
          Vault<span className="text-cyan-400">shell</span> share
        </h1>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-900 bg-rose-950/50 px-3 py-2 text-sm text-rose-300">
            {error}
          </div>
        )}

        {!meta && !error && <p className="mt-4 text-sm text-slate-400">Loading…</p>}

        {meta && (
          <div className="mt-4 space-y-4">
            <div>
              <div className="truncate text-lg font-medium" title={meta.fileName}>
                {meta.fileName}
              </div>
              <div className="text-sm text-slate-400">
                {formatBytes(meta.size)}
                {meta.expiresAt
                  ? ` · expires ${new Date(meta.expiresAt).toLocaleString()}`
                  : ' · no expiry'}
              </div>
            </div>

            {meta.passwordProtected && !unlockToken ? (
              <form onSubmit={(event) => void unlock(event)} className="space-y-3">
                <label className="block text-sm">
                  <span className="mb-1 block text-slate-400">This share is password protected</span>
                  <input
                    type="password"
                    autoFocus
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-cyan-500 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {busy ? 'Checking…' : 'Unlock'}
                </button>
              </form>
            ) : (
              <a
                href={downloadUrl}
                className="block w-full rounded-lg bg-cyan-500 px-4 py-2 text-center font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Download
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
