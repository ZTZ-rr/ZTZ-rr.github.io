import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ApiError, api } from '../api'
import { useAuth } from '../auth'

export default function LoginPage() {
  const { user, refresh } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [totp, setTotp] = useState('')
  const [needsTotp, setNeedsTotp] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/" replace />

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'register') {
        await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, displayName }),
        })
      } else {
        await api('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            totp: needsTotp ? totp : undefined,
          }),
        })
      }
      await refresh()
      navigate('/', { replace: true })
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'request_failed'
      if (code === 'totp_required' || code === 'invalid_totp') setNeedsTotp(true)
      setError(code.replaceAll('_', ' '))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight">Vaultshell</h1>
          <p className="mt-1 text-sm text-slate-400">
            Cloud storage with a sandboxed terminal.
          </p>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-1 text-sm">
          {(['login', 'register'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`rounded-md px-3 py-1.5 capitalize transition ${
                mode === value ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => {
                setMode(value)
                setError(null)
                setNeedsTotp(false)
              }}
            >
              {value}
            </button>
          ))}
        </div>

        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {mode === 'register' && (
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Display name</span>
              <input
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
                maxLength={80}
              />
            </label>
          )}

          <label className="block text-sm">
            <span className="mb-1 block text-slate-400">Email</span>
            <input
              type="email"
              autoComplete="email"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block text-slate-400">Password</span>
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {mode === 'register' && (
              <span className="mt-1 block text-xs text-slate-500">
                At least 10 characters, with a letter and a digit.
              </span>
            )}
          </label>

          {needsTotp && (
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Two-factor code</span>
              <input
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="123456"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 tracking-widest outline-none focus:border-cyan-500"
                value={totp}
                onChange={(event) => setTotp(event.target.value.replace(/\D/g, ''))}
                required
              />
            </label>
          )}

          {error && (
            <div className="rounded-lg border border-rose-900 bg-rose-950/50 px-3 py-2 text-sm text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-cyan-500 px-4 py-2 font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            {busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  )
}
