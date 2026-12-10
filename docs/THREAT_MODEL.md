# Vaultshell threat model

## Scope

Vaultshell stores user files in the cloud and executes user-supplied code in a sandbox.
The system is multi-tenant: every authenticated user is untrusted relative to every
other user, and all uploaded content and commands are untrusted.

## Assets

| Asset | Impact if compromised |
| --- | --- |
| User files and file versions | Confidentiality / integrity loss |
| Share links and their passwords | Unauthorized downloads |
| Credentials, password hashes, TOTP secrets | Account takeover |
| Session tokens / CSRF tokens | Account takeover, CSRF |
| Sandbox host and Docker daemon | Full host compromise |
| Execution output and audit logs | Data leakage |
| `APP_SECRET` | Forged share-unlock tokens |

## Actors

- **Anonymous attacker** – no account, may hold share links.
- **Malicious user** – valid account, uploads hostile files / runs hostile commands.
- **Cross-tenant attacker** – tries to read or execute another user's files.
- **Network attacker** – intercepts or replays traffic.
- **Compromised dependency** – supply-chain attacker.

## Trust boundaries

1. Browser ↔ API (cookies, CSRF token, JSON/multipart, WebSocket).
2. API ↔ Postgres / object storage / Redis.
3. API ↔ Docker daemon.
4. Sandbox container ↔ host (the critical boundary).
5. Public share visitor ↔ API.

## Threats and mitigations

### Web / auth layer

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Credential stuffing / brute force | Argon2id, IP + email rate limits, generic error messages, constant-ish timing on unknown users | Distributed botnets |
| Session theft | 32-byte random tokens, only SHA-256 hashes stored, `HttpOnly` + `SameSite=Lax` (+ `Secure` in prod), server-side revocation | XSS on the web origin would still steal sessions |
| CSRF | Double-submit CSRF token, origin allow-list on all unsafe methods, `SameSite=Lax` | A sibling subdomain able to set cookies |
| SQL injection | Parameterized queries throughout | — |
| XSS | React escaping, no `dangerouslySetInnerHTML`, strict CSP, user content never rendered as HTML | Browser/extension bugs |
| IDOR / cross-tenant access | Every file/folder/share/execution query includes `owner_id = current user`; 404 responses | Bugs in future routes; covered by review |
| Share link guessing | 32-byte base64url tokens, only hashes stored, revocation, expiry, optional password | Leaked links are bearer credentials |
| Share password brute force | Argon2id + per-IP rate limit; short-lived HMAC unlock token | No per-share lockout |
| Header/content injection | Attachment-only downloads, sanitized filenames, RFC 5987 encoding, `nosniff` | — |
| Login CSRF / cross-origin writes | Origin check hook | Non-browser clients without Origin still need the CSRF token for cookie auth |
| Secret leakage in logs | No tokens/passwords logged; structured errors | Operator error |

### Upload / storage

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Malicious file content | Server-side magic-byte sniffing, always downloaded as `application/octet-stream` + attachment, optional ClamAV (fails closed) | No scanner configured by default |
| Path traversal | UUID-based storage keys, `sanitizeFilename`, `safeJoin` confines local storage to its root | — |
| Quota exhaustion | Per-user quota enforced across files **and** old versions | Quota races under concurrent uploads |
| Storage key guessing | Owner-namespaced UUID paths + authorization on every request; S3 URLs are short-lived | S3 bucket misconfiguration |
| Deleted-data retention | Trash/purge is explicit; backups retain data until rotated | Backup retention |

### Sandbox

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Container escape | gVisor recommended, non-root, all capabilities dropped, `no-new-privileges`, seccomp (Docker default), read-only rootfs | `runc` shares the host kernel; a kernel/Docker bug could escape |
| Host filesystem access | No host bind mounts at all; workspace/tmp/home are size-limited tmpfs inside the container | Docker daemon bugs |
| Network exfiltration | `NetworkMode: none`, private IPC | — |
| Fork bomb / DoS | PID limit, memory + swap limit, CPU quota, wall-clock timeout, circuit breaker per user | Node process load from many sessions |
| Disk exhaustion | tmpfs size caps (workspace, tmp, home), 1 MB log rotation | Docker's own image/layer storage |
| Persistent compromise | Ephemeral container per execution/session, labelled and force-removed; stale containers cleaned at startup | Crash between create and cleanup (label sweep handles restart) |
| Output flooding | Output cap per execution, xterm write cap | DB log size bounded by cap |
| Docker socket abuse | The sandbox never sees the socket; only the API does | **API compromise = host compromise** in the compose topology |
| Malicious socket client | Docker API not exposed to sandbox network (no network) | — |

### Supply chain / operations

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Vulnerable dependencies | Lockfile, CI, `npm audit` recommended | Zero-days |
| Misconfiguration | `.env.example`, production checklist, Secure cookie default in prod, `APP_SECRET` required in prod | Operator error |
| Log/data exposure | Audit log contains metadata, not file contents or secrets | Log aggregation access |
| TOTP secret theft | DB access is required; secrets are not returned by the API | Stored unencrypted at rest |

## Out of scope

- Physical access to the host.
- A compromised Docker daemon or host kernel (game over for the sandbox boundary).
- Browser 0-days and malicious browser extensions.
- Denial of service at the network layer (use a CDN/WAF).
- Team/organization sharing and billing.

## Security invariants checked by tests

- Sandbox host config always has: `NetworkMode: none`, `CapDrop: [ALL]`,
  `no-new-privileges`, non-root user, read-only rootfs, memory/CPU/PID limits, and only
  tmpfs writable mounts (no host binds).
- Filenames cannot contain separators/control characters and dot-only names are rejected.
- Local storage paths cannot escape their root.
- Session tokens are hashed before storage and compared in constant time.
- Share unlock tokens are HMAC-bound to a share id and expiry.
