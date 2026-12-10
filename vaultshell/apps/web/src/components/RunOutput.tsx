import { useEffect, useState } from 'react'
import { api, errorMessage, type Execution } from '../api'

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'timeout', 'cancelled'])

export function RunOutput({ id, onClose }: { id: string; onClose(): void }) {
  const [execution, setExecution] = useState<Execution | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined

    const poll = async (): Promise<void> => {
      try {
        const result = await api<{ execution: Execution }>(`/executions/${id}`)
        if (cancelled) return
        setExecution(result.execution)
        if (!TERMINAL_STATUSES.has(result.execution.status)) {
          timer = window.setTimeout(() => void poll(), 1000)
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      }
    }
    void poll()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [id])

  async function cancel(): Promise<void> {
    try {
      await api(`/executions/${id}/cancel`, { method: 'POST' })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const done = execution ? TERMINAL_STATUSES.has(execution.status) : false

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
      <header className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2 text-sm">
        <div className="flex items-center gap-3">
          <span className="font-medium">Execution</span>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            {execution?.status ?? 'loading'}
          </span>
          {execution?.exitCode !== null && execution?.exitCode !== undefined && (
            <span className="text-xs text-slate-400">exit {execution.exitCode}</span>
          )}
          {execution?.durationMs ? (
            <span className="text-xs text-slate-500">{execution.durationMs} ms</span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {!done && (
            <button className="text-amber-400 hover:text-amber-300" onClick={() => void cancel()}>
              Cancel
            </button>
          )}
          <button className="text-slate-400 hover:text-slate-100" onClick={onClose}>
            Close
          </button>
        </div>
      </header>
      {error && <div className="border-b border-rose-900 bg-rose-950/40 px-4 py-2 text-sm text-rose-300">{error}</div>}
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs text-slate-200">
        {execution?.output || (done ? '(no output)' : 'Running…')}
      </pre>
      {execution?.error && (
        <div className="border-t border-slate-800 px-4 py-2 text-xs text-rose-300">{execution.error}</div>
      )}
    </section>
  )
}
