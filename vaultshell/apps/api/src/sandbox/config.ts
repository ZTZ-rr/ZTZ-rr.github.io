import type { Config } from '../config'

/**
 * Docker HostConfig for every sandbox container. Kept pure so the
 * hardening invariants can be unit-tested without a Docker daemon.
 *
 * Invariants:
 *  - no network, no capabilities, non-root user
 *  - read-only root filesystem
 *  - writable paths are size-limited tmpfs only (no host bind mounts)
 *  - CPU / memory / PID / output limits
 */
export interface SandboxHostConfig {
  Runtime: string
  NetworkMode: 'none'
  ReadonlyRootfs: boolean
  CapDrop: string[]
  CapAdd: string[]
  SecurityOpt: string[]
  Memory: number
  MemorySwap: number
  NanoCpus: number
  PidsLimit: number
  Tmpfs: Record<string, string>
  User: string
  AutoRemove: boolean
  IpcMode: string
  LogConfig: { Type: string; Config: Record<string, string> }
  Ulimits: Array<{ Name: string; Soft: number; Hard: number }>
}

export const SANDBOX_USER = '1000:1000'

export function buildHostConfig(config: Config): SandboxHostConfig {
  const memoryBytes = config.SANDBOX_MEMORY_MB * 1024 * 1024
  return {
    Runtime: config.SANDBOX_RUNTIME,
    NetworkMode: 'none',
    ReadonlyRootfs: true,
    CapDrop: ['ALL'],
    CapAdd: [],
    SecurityOpt: ['no-new-privileges:true'],
    Memory: memoryBytes,
    // Equal to Memory => swap disabled.
    MemorySwap: memoryBytes,
    NanoCpus: Math.round(config.SANDBOX_CPUS * 1e9),
    PidsLimit: config.SANDBOX_PIDS,
    Tmpfs: {
      '/tmp': 'rw,noexec,nosuid,nodev,size=64m,mode=1777',
      '/home/sandbox': 'rw,nosuid,nodev,size=32m,uid=1000,gid=1000,mode=0755',
      // Writable, executable workspace: user code lives here and nowhere else.
      '/workspace': `rw,nosuid,nodev,size=${config.SANDBOX_WORKSPACE_MB}m,uid=1000,gid=1000,mode=0755`,
    },
    User: SANDBOX_USER,
    AutoRemove: false,
    IpcMode: 'private',
    LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
    Ulimits: [{ Name: 'nofile', Soft: 1024, Hard: 2048 }],
  }
}
