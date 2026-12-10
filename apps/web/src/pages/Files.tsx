import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, errorMessage, formatBytes, type FileItem, type Folder } from '../api'
import { useAuth } from '../auth'
import { Modal } from '../components/Modal'
import { RunOutput } from '../components/RunOutput'
import { TerminalPanel } from '../components/Terminal'

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

function defaultCommand(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot === -1 ? '' : name.slice(dot).toLowerCase()
  const quoted = shellQuote(name)
  if (ext === '.py') return `python3 ${quoted}`
  if (['.js', '.mjs', '.cjs'].includes(ext)) return `node ${quoted}`
  if (['.sh', '.bash'].includes(ext)) return `bash ${quoted}`
  return `file ${quoted}`
}

function fileBadge(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot === -1 || dot === name.length - 1) return '···'
  return name.slice(dot + 1, dot + 5).toLowerCase()
}

export default function FilesPage() {
  const { user, logout, refresh } = useAuth()

  const [folders, setFolders] = useState<Folder[]>([])
  const [files, setFiles] = useState<FileItem[]>([])
  const [folderId, setFolderId] = useState<string | null>(null)
  const [trash, setTrash] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const [terminalOpen, setTerminalOpen] = useState(false)
  const [executionId, setExecutionId] = useState<string | null>(null)

  const [editor, setEditor] = useState<{ id: string; name: string; content: string } | null>(null)
  const [savingEditor, setSavingEditor] = useState(false)

  const [runFile, setRunFile] = useState<FileItem | null>(null)
  const [runCommand, setRunCommand] = useState('')

  const [shareFile, setShareFile] = useState<FileItem | null>(null)
  const [sharePassword, setSharePassword] = useState('')
  const [shareHours, setShareHours] = useState('24')
  const [shareUrl, setShareUrl] = useState<string | null>(null)

  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')

  const [securityOpen, setSecurityOpen] = useState(false)
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [securityMessage, setSecurityMessage] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      const params = new URLSearchParams()
      if (trash) params.set('trash', '1')
      else if (folderId) params.set('folderId', folderId)
      const query = params.toString()
      const [filesResult, foldersResult] = await Promise.all([
        api<{ files: FileItem[] }>(`/files${query ? `?${query}` : ''}`),
        api<{ folders: Folder[] }>('/folders'),
      ])
      setFiles(filesResult.files)
      setFolders(foldersResult.folders)
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [folderId, trash])

  useEffect(() => {
    void load()
  }, [load])

  const breadcrumbs = useMemo(() => {
    const crumbs: Folder[] = []
    const seen = new Set<string>()
    let current = folderId ? folders.find((folder) => folder.id === folderId) : undefined
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      crumbs.unshift(current)
      const parentId = current.parentId
      current = parentId ? folders.find((folder) => folder.id === parentId) : undefined
    }
    return crumbs
  }, [folderId, folders])

  const childFolders = folders.filter((folder) => folder.parentId === folderId)

  async function uploadFiles(list: FileList | File[]): Promise<void> {
    setUploading(true)
    setError(null)
    try {
      for (const file of Array.from(list)) {
        const form = new FormData()
        // Fields must precede the file part: @fastify/multipart exposes only
        // fields parsed before the file stream.
        if (folderId) form.append('folderId', folderId)
        form.append('file', file)
        await api('/files', { method: 'POST', body: form })
      }
      await load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  async function createFolder(): Promise<void> {
    const name = newFolderName.trim()
    if (!name) return
    try {
      await api('/folders', {
        method: 'POST',
        body: JSON.stringify({ name, parentId: folderId }),
      })
      setNewFolderOpen(false)
      setNewFolderName('')
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function trashFile(file: FileItem): Promise<void> {
    if (!window.confirm(`Move "${file.name}" to trash?`)) return
    try {
      await api(`/files/${file.id}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function restoreFile(file: FileItem): Promise<void> {
    try {
      await api(`/files/${file.id}/restore`, { method: 'POST' })
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function purgeFile(file: FileItem): Promise<void> {
    if (!window.confirm(`Permanently delete "${file.name}"? This cannot be undone.`)) return
    try {
      await api(`/files/${file.id}/purge`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function openEditor(file: FileItem): Promise<void> {
    try {
      const preview = await api<{ content: string; name: string }>(`/files/${file.id}/preview`)
      setEditor({ id: file.id, name: preview.name, content: preview.content })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function saveEditor(): Promise<void> {
    if (!editor) return
    setSavingEditor(true)
    try {
      await api(`/files/${editor.id}/content`, {
        method: 'PUT',
        body: JSON.stringify({ content: editor.content }),
      })
      setEditor(null)
      await load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSavingEditor(false)
    }
  }

  function openRun(file: FileItem): void {
    setRunFile(file)
    setRunCommand(defaultCommand(file.name))
  }

  async function submitRun(): Promise<void> {
    if (!runFile) return
    try {
      const result = await api<{ execution: { id: string } }>('/executions', {
        method: 'POST',
        body: JSON.stringify({ command: runCommand, fileIds: [runFile.id] }),
      })
      setRunFile(null)
      setExecutionId(result.execution.id)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  function openShare(file: FileItem): void {
    setShareFile(file)
    setSharePassword('')
    setShareHours('24')
    setShareUrl(null)
  }

  async function createShare(): Promise<void> {
    if (!shareFile) return
    try {
      const expiresInHours = shareHours.trim() ? Number(shareHours) : undefined
      const result = await api<{ share: { url: string } }>(`/files/${shareFile.id}/shares`, {
        method: 'POST',
        body: JSON.stringify({
          expiresInHours,
          password: sharePassword.trim() || undefined,
        }),
      })
      setShareUrl(result.share.url)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function openSecurity(): Promise<void> {
    setSecurityOpen(true)
    setSecurityMessage(null)
    setTotpCode('')
    setTotpSetup(null)
    if (!user?.totpEnabled) {
      try {
        const setup = await api<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', {
          method: 'POST',
        })
        setTotpSetup(setup)
      } catch (err) {
        setError(errorMessage(err))
      }
    }
  }

  async function enableTotp(): Promise<void> {
    try {
      await api('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      })
      setSecurityMessage('Two-factor authentication enabled.')
      setTotpSetup(null)
      setTotpCode('')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function disableTotp(): Promise<void> {
    try {
      await api('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      })
      setSecurityMessage('Two-factor authentication disabled.')
      setTotpCode('')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const actionButton =
    'rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white'
  const sidebarButton = (active: boolean): string =>
    `w-full rounded-lg px-3 py-2 text-left text-sm transition ${
      active ? 'bg-slate-800 text-white' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
    }`

  const renderFolderTree = (parentId: string | null, depth: number): ReactNode[] =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .flatMap((folder) => [
        <button
          key={folder.id}
          className={sidebarButton(folder.id === folderId && !trash)}
          style={{ paddingLeft: `${12 + depth * 14}px` }}
          onClick={() => {
            setFolderId(folder.id)
            setTrash(false)
          }}
        >
          <span className="mr-1.5 text-slate-500">▸</span>
          {folder.name}
        </button>,
        ...renderFolderTree(folder.id, depth + 1),
      ])

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="text-lg font-bold tracking-tight">
            Vault<span className="text-cyan-400">shell</span>
          </span>
          <span className="hidden text-xs text-slate-500 sm:inline">files + sandboxed shell</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-slate-400 sm:inline">{user?.email}</span>
          <button className={actionButton} onClick={() => setTerminalOpen((open) => !open)}>
            Terminal
          </button>
          <button className={actionButton} onClick={() => void openSecurity()}>
            Security
          </button>
          <button className={actionButton} onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl gap-6 p-4">
        <aside className="hidden w-60 shrink-0 space-y-1 md:block">
          <button
            className={sidebarButton(folderId === null && !trash)}
            onClick={() => {
              setFolderId(null)
              setTrash(false)
            }}
          >
            All files
          </button>
          <button
            className={sidebarButton(trash)}
            onClick={() => setTrash(true)}
          >
            Trash
          </button>
          <div className="pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Folders
          </div>
          {renderFolderTree(null, 0)}
          {folders.length === 0 && <p className="px-3 text-sm text-slate-600">No folders yet.</p>}
        </aside>

        <section
          className="min-w-0 flex-1 space-y-4"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            if (event.dataTransfer.files.length > 0) void uploadFiles(event.dataTransfer.files)
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto flex flex-wrap items-center gap-1 text-sm text-slate-400">
              <button
                className="hover:text-white"
                onClick={() => {
                  setFolderId(null)
                  setTrash(false)
                }}
              >
                Files
              </button>
              {breadcrumbs.map((crumb) => (
                <span key={crumb.id} className="flex items-center gap-1">
                  <span className="text-slate-600">/</span>
                  <button className="hover:text-white" onClick={() => setFolderId(crumb.id)}>
                    {crumb.name}
                  </button>
                </span>
              ))}
              {trash && (
                <span className="flex items-center gap-1">
                  <span className="text-slate-600">/</span>
                  <span className="text-amber-400">Trash</span>
                </span>
              )}
            </div>

            {!trash && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    if (event.target.files) void uploadFiles(event.target.files)
                    event.target.value = ''
                  }}
                />
                <button
                  className="rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                  disabled={uploading}
                  onClick={() => fileInput.current?.click()}
                >
                  {uploading ? 'Uploading…' : 'Upload'}
                </button>
                <button className={actionButton} onClick={() => setNewFolderOpen(true)}>
                  New folder
                </button>
              </>
            )}
            {trash && (
              <button
                className={actionButton}
                onClick={() => {
                  setTrash(false)
                  setFolderId(null)
                }}
              >
                Leave trash
              </button>
            )}
            {terminalOpen && (
              <button className={actionButton} onClick={() => setTerminalOpen(false)}>
                Hide terminal
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-center justify-between rounded-lg border border-rose-900 bg-rose-950/50 px-3 py-2 text-sm text-rose-300">
              <span>{error}</span>
              <button onClick={() => setError(null)} aria-label="Dismiss">
                ✕
              </button>
            </div>
          )}

          {terminalOpen && (
            <TerminalPanel
              onClose={() => {
                setTerminalOpen(false)
                void load()
              }}
            />
          )}

          {executionId && <RunOutput id={executionId} onClose={() => setExecutionId(null)} />}

          {!trash && childFolders.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {childFolders.map((folder) => (
                <button
                  key={folder.id}
                  className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-sm hover:border-slate-600"
                  onClick={() => setFolderId(folder.id)}
                >
                  <span className="mr-1.5 text-amber-400">▸</span>
                  {folder.name}
                </button>
              ))}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-800 text-left text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Size</th>
                  <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Created</th>
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {files.length === 0 && (
                  <tr>
                    <td className="px-3 py-12 text-center text-slate-500" colSpan={4}>
                      {trash ? 'Trash is empty.' : 'No files here yet. Upload one or drop files onto this area.'}
                    </td>
                  </tr>
                )}
                {files.map((file) => (
                  <tr
                    key={file.id}
                    className="border-b border-slate-800/60 last:border-0 hover:bg-slate-900/60"
                  >
                    <td className="max-w-0 px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                          {fileBadge(file.name)}
                        </span>
                        <button
                          className="truncate text-left hover:text-cyan-300"
                          title={file.name}
                          onClick={() => void openEditor(file)}
                        >
                          {file.name}
                        </button>
                      </div>
                    </td>
                    <td className="hidden px-3 py-2 text-right text-slate-400 sm:table-cell">
                      {formatBytes(file.size)}
                    </td>
                    <td className="hidden px-3 py-2 text-right text-slate-500 md:table-cell">
                      {new Date(file.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-1">
                        {trash ? (
                          <>
                            <button className={actionButton} onClick={() => void restoreFile(file)}>
                              Restore
                            </button>
                            <button
                              className="rounded-md border border-rose-900 px-2 py-1 text-xs text-rose-300 hover:border-rose-700 hover:text-rose-200"
                              onClick={() => void purgeFile(file)}
                            >
                              Delete forever
                            </button>
                          </>
                        ) : (
                          <>
                            <a
                              className={actionButton}
                              href={`/api/files/${file.id}/content`}
                              download
                            >
                              Download
                            </a>
                            <button className={actionButton} onClick={() => void openEditor(file)}>
                              Edit
                            </button>
                            <button className={actionButton} onClick={() => openRun(file)}>
                              Run
                            </button>
                            <button className={actionButton} onClick={() => openShare(file)}>
                              Share
                            </button>
                            <button
                              className="rounded-md border border-rose-900 px-2 py-1 text-xs text-rose-300 hover:border-rose-700 hover:text-rose-200"
                              onClick={() => void trashFile(file)}
                            >
                              Trash
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-600">
            Files are private to your account. Shares are revocable. Commands run in an isolated
            container with no network access.
          </p>
        </section>
      </main>

      {newFolderOpen && (
        <Modal title="New folder" onClose={() => setNewFolderOpen(false)}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void createFolder()
            }}
          >
            <input
              autoFocus
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-500"
              placeholder="Folder name"
              value={newFolderName}
              maxLength={120}
              onChange={(event) => setNewFolderName(event.target.value)}
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Create folder
            </button>
          </form>
        </Modal>
      )}

      {editor && (
        <Modal title={`Edit ${editor.name}`} onClose={() => setEditor(null)}>
          <textarea
            className="h-72 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs outline-none focus:border-cyan-500"
            value={editor.content}
            onChange={(event) => setEditor({ ...editor, content: event.target.value })}
            spellCheck={false}
          />
          <div className="mt-3 flex justify-end gap-2">
            <button className={actionButton} onClick={() => setEditor(null)}>
              Cancel
            </button>
            <button
              className="rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              disabled={savingEditor}
              onClick={() => void saveEditor()}
            >
              {savingEditor ? 'Saving…' : 'Save new version'}
            </button>
          </div>
        </Modal>
      )}

      {runFile && (
        <Modal title={`Run ${runFile.name}`} onClose={() => setRunFile(null)}>
          <div className="space-y-4">
            <p className="text-sm text-slate-400">
              The file is staged in <code className="text-slate-200">/workspace</code> inside an
              isolated sandbox with no network access.
            </p>
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Command</span>
              <input
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm outline-none focus:border-cyan-500"
                value={runCommand}
                onChange={(event) => setRunCommand(event.target.value)}
                maxLength={4000}
              />
            </label>
            <button
              className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
              onClick={() => void submitRun()}
            >
              Run in sandbox
            </button>
          </div>
        </Modal>
      )}

      {shareFile && (
        <Modal title={`Share ${shareFile.name}`} onClose={() => setShareFile(null)}>
          {shareUrl ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-400">Anyone with this link can download the file.</p>
              <input
                readOnly
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                value={shareUrl}
                onFocus={(event) => event.target.select()}
              />
              <button
                className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
                onClick={() => void navigator.clipboard.writeText(shareUrl)}
              >
                Copy link
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="block text-sm">
                <span className="mb-1 block text-slate-400">Password (optional)</span>
                <input
                  type="password"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
                  value={sharePassword}
                  onChange={(event) => setSharePassword(event.target.value)}
                  maxLength={128}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-slate-400">Expires in hours (blank = never)</span>
                <input
                  type="number"
                  min={1}
                  max={720}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 outline-none focus:border-cyan-500"
                  value={shareHours}
                  onChange={(event) => setShareHours(event.target.value)}
                />
              </label>
              <button
                className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
                onClick={() => void createShare()}
              >
                Create share link
              </button>
            </div>
          )}
        </Modal>
      )}

      {securityOpen && (
        <Modal title="Account security" onClose={() => setSecurityOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-slate-400">
              Two-factor authentication is{' '}
              <span className={user?.totpEnabled ? 'text-emerald-400' : 'text-slate-300'}>
                {user?.totpEnabled ? 'enabled' : 'disabled'}
              </span>
              .
            </p>

            {securityMessage && (
              <div className="rounded-lg border border-emerald-900 bg-emerald-950/40 px-3 py-2 text-emerald-300">
                {securityMessage}
              </div>
            )}

            {!user?.totpEnabled && totpSetup && (
              <div className="space-y-2">
                <p className="text-slate-400">
                  Add this secret to your authenticator app, then enter the 6-digit code.
                </p>
                <code className="block break-all rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-cyan-300">
                  {totpSetup.secret}
                </code>
                <p className="break-all text-xs text-slate-500">{totpSetup.otpauthUrl}</p>
              </div>
            )}

            {(user?.totpEnabled || totpSetup) && (
              <div className="flex gap-2">
                <input
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 tracking-widest outline-none focus:border-cyan-500"
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, ''))}
                />
                <button
                  className="rounded-lg bg-cyan-500 px-3 py-2 font-semibold text-slate-950 hover:bg-cyan-400"
                  onClick={() => void (user?.totpEnabled ? disableTotp() : enableTotp())}
                >
                  {user?.totpEnabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
