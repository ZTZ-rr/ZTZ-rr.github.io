import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { buildHostConfig, SANDBOX_USER } from '../src/sandbox/config'

describe('sandbox host config', () => {
  const config = loadConfig({
    SANDBOX_MEMORY_MB: '256',
    SANDBOX_PIDS: '64',
    SANDBOX_CPUS: '0.5',
    SANDBOX_WORKSPACE_MB: '128',
  })
  const host = buildHostConfig(config)

  it('disables networking', () => {
    expect(host.NetworkMode).toBe('none')
  })

  it('drops all capabilities and blocks privilege escalation', () => {
    expect(host.CapDrop).toEqual(['ALL'])
    expect(host.CapAdd).toEqual([])
    expect(host.SecurityOpt).toContain('no-new-privileges:true')
  })

  it('runs non-root on a read-only root filesystem', () => {
    expect(host.User).toBe(SANDBOX_USER)
    expect(host.User).not.toMatch(/^0(:|$)/)
    expect(host.ReadonlyRootfs).toBe(true)
  })

  it('enforces memory, CPU and PID limits', () => {
    expect(host.Memory).toBe(256 * 1024 * 1024)
    expect(host.MemorySwap).toBe(host.Memory)
    expect(host.NanoCpus).toBe(500_000_000)
    expect(host.PidsLimit).toBe(64)
  })

  it('only exposes writable tmpfs mounts, never host binds', () => {
    expect('Binds' in host).toBe(false)
    expect(Object.keys(host.Tmpfs).sort()).toEqual(['/home/sandbox', '/tmp', '/workspace'])
    expect(host.Tmpfs['/workspace']).toContain('size=128m')
    expect(host.Tmpfs['/workspace']).not.toContain('noexec')
    expect(host.Tmpfs['/tmp']).toContain('noexec')
  })

  it('caps log output and open files', () => {
    expect(host.LogConfig.Config['max-size']).toBe('1m')
    expect(host.Ulimits[0]).toMatchObject({ Name: 'nofile' })
  })
})
