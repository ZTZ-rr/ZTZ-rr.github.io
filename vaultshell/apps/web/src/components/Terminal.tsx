import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

export function TerminalPanel({ onClose }: { onClose(): void }) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Xterm({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      theme: { background: '#0b0f14', foreground: '#e2e8f0', cursor: '#22d3ee' },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)
    try {
      fit.fit()
    } catch {
      // container not laid out yet
    }

    const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
    const socket = new WebSocket(`${protocol}://${location.host}/api/terminal`)

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as {
          type?: string
          data?: string
          error?: string
        }
        if (message.type === 'output' && message.data) term.write(message.data)
        else if (message.type === 'error') {
          term.writeln(`\r\n[error] ${message.error ?? 'unknown'}`)
        }
      } catch {
        // ignore malformed frames
      }
    }
    socket.onclose = () => term.writeln('\r\n[connection closed]')

    term.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'input', data }))
      }
    })

    const sendResize = (): void => {
      try {
        fit.fit()
      } catch {
        return
      }
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
      }
    }
    const observer = new ResizeObserver(sendResize)
    observer.observe(container)
    socket.onopen = sendResize
    term.focus()

    return () => {
      observer.disconnect()
      socket.close()
      term.dispose()
    }
  }, [])

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-sm">
        <span className="font-medium">Sandbox terminal</span>
        <button className="text-slate-400 hover:text-slate-100" onClick={onClose}>
          Close
        </button>
      </header>
      <div ref={containerRef} className="h-80 w-full p-2" />
    </section>
  )
}
