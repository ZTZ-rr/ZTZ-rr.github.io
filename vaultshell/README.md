# Vaultshell

[![CI](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-ci.yml/badge.svg)](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-ci.yml)
[![Release](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-release.yml/badge.svg)](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-release.yml)
[![Deploy](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-deploy.yml/badge.svg)](https://github.com/ZTZ-rr/ZTZ-rr.github.io/actions/workflows/vaultshell-deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Cloud file storage with a sandboxed command prompt. Users sign in, keep files in the
cloud, and run files or shell commands inside an isolated container from the browser.

> This project lives in `vaultshell/` inside the `ZTZ-rr.github.io` repository. Its
> GitHub Actions workflows are active at the repository root
> (`vaultshell-*.yml`). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for server
> deployment, or for publishing the folder as its own repository.

## Features

- **Accounts**: email + password (Argon2id), optional TOTP two-factor auth, server-side
  session revocation, per-user quotas.
- **Files**: upload (button or drag & drop), folders, rename/move, text preview + editor,
  version history, trash/restore/purge, downloads.
- **Shares**: revocable links with optional password and expiry.
- **Sandbox**: run an uploaded file or an arbitrary command, watch output, cancel;
  an interactive terminal (xterm.js over WebSocket) with a real bash session.
- **Hardening**: CSRF double-submit + origin checks, rate limits, audit log, upload
  sniffing and optional ClamAV, non-root/read-only/no-network/no-capabilities sandbox
  with cgroup limits and timeouts.

## Architecture

```
Browser (React + xterm.js)
        │  HTTP / WebSocket
        ▼
   Nginx (web)  ── serves SPA, proxies /api
        │
        ▼
 Fastify API (Node) ── Postgres (metadata, sessions, executions)
        │          ── S3/MinIO or local FS (file blobs)
        │          ── Redis (optional distributed rate limits)
        │
        └── Docker daemon ──► ephemeral sandbox containers
                              (gVisor/runc, no network, non-root,
                               read-only rootfs, tmpfs workspace,
                               CPU/mem/PID/time limits)
```

Project layout:

```
vaultshell/
├─ apps/api/          Fastify + TypeScript backend
│  ├─ src/routes/     auth, folders, files, shares, executions
│  ├─ src/sandbox/    Docker sandbox manager + host config
│  ├─ src/lib/        storage, sessions, rate limits, scanning…
│  ├─ db/schema.sql   database schema
│  └─ test/           Vitest security tests
├─ apps/web/          React + Vite + Tailwind frontend
├─ infra/             Dockerfiles, nginx, Caddy, sandbox image, deploy script
├─ docs/              THREAT_MODEL.md, DEPLOYMENT.md
├─ .github/           CI, release, deploy workflows, templates, Dependabot
├─ docker-compose.yml      local stack
├─ docker-compose.prod.yml production stack (GHCR images + Caddy TLS)
└─ CHANGELOG.md
```

## Quick start (Docker)

Requires Docker with the Compose plugin.

```bash
cd vaultshell
docker compose up --build
```

Then open <http://localhost:8080> and register an account.

This starts Postgres, MinIO, Redis, the API, the web frontend, and builds the sandbox
image. Executions need the Docker daemon reachable from the API container (the compose
file mounts `/var/run/docker.sock`) and are disabled automatically if it is not.

For production-grade isolation install **gVisor** on the host and set
`SANDBOX_RUNTIME=runsc`.

## Local development

Requires Node 20+ and a PostgreSQL database. Docker is only needed for executions.

```bash
cd vaultshell
npm install
cp .env.example .env          # edit DATABASE_URL if needed
npm run db:migrate
npm run dev                  # API on :8787, web on :5173
```

The Vite dev server proxies `/api` (including WebSocket upgrades) to the API.

Optional local infrastructure:

```bash
docker compose up postgres minio minio-init redis sandbox-image
```

Notes:

- Without Docker, everything works except executions/terminal (they return a clear
  `sandbox_unavailable` error).
- Without MinIO/S3, the default local storage driver writes blobs under `./data/storage`.

## Deploy from GitHub Actions

The repo ships three workflows:

- **CI** - typecheck, tests, and builds on every push/PR.
- **Release** - on a `v*` tag, publishes API/web/sandbox images to GHCR and creates
  a GitHub Release.
- **Deploy** - after a successful Release (or manually with an image tag), SSHes to
  your server and restarts the production stack.

`docker-compose.prod.yml` runs the published images behind Caddy with automatic TLS.

Full walkthrough: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Configuration

All settings are environment variables; see [`.env.example`](.env.example). Important ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | local Postgres | metadata store |
| `BASE_URL` | `http://localhost:5173` | web origin; used for share links and origin checks |
| `APP_SECRET` | dev placeholder | signs share-unlock tokens. **Required** in production |
| `COOKIE_SECURE` | `true` in prod | session cookie Secure flag |
| `STORAGE_DRIVER` | `local` | `local` or `s3` |
| `REDIS_URL` | unset | distributed rate limiting across API instances |
| `SANDBOX_RUNTIME` | `runc` | set to `runsc` when gVisor is installed |
| `SANDBOX_MEMORY_MB` / `SANDBOX_CPUS` / `SANDBOX_PIDS` | 512 / 1 / 128 | sandbox limits |
| `SANDBOX_TIMEOUT_SECONDS` | 60 | max command runtime |
| `EXECUTION_CONCURRENCY` | 2 | concurrent executions per user / globally |
| `ALLOW_REGISTRATION` | `true` | set to `false` to close signups on a private instance |
| `CLAMAV_HOST` | unset | enables malware scanning of uploads |

## Testing

```bash
npm run typecheck
npm test        # 36 unit tests, including sandbox hardening invariants
npm run build
```

The test suite covers path traversal, filename sanitization, session/CSRF token
handling, share unlock tokens, rate limiting, password policy/Argon2id, and the sandbox
container configuration (no network, all capabilities dropped, non-root, read-only
rootfs, resource limits, tmpfs-only writable paths).

Docker-backed sandbox behavior can be checked manually:

```bash
# start the stack, open Terminal, then try:
cat /etc/hostname          # container hostname, not the host's
curl https://example.com  # must fail: no network
:(){ :|:& };:             # fork bomb must be stopped by limits
cat /etc/shadow            # should be unreadable
```

## Production checklist

- [ ] Put the web app behind TLS and set `BASE_URL` to the HTTPS origin.
- [ ] Set a long random `APP_SECRET`; use a secret manager.
- [ ] Install gVisor and set `SANDBOX_RUNTIME=runsc`.
- [ ] Prefer a dedicated sandbox-runner host over mounting the Docker socket into
      the API container (see the threat model).
- [ ] Use S3/MinIO for storage and enable versioning/backups.
- [ ] Run with Redis for rate limits if you scale past one API instance.
- [ ] Point `CLAMAV_HOST` at a clamd instance.
- [ ] Back up Postgres and object storage.
- [ ] After creating your account, set `ALLOW_REGISTRATION=false`.
- [ ] Review `docs/THREAT_MODEL.md` and the residual risks.

## Known limitations

- Uploads are buffered in memory (bounded by `MAX_UPLOAD_MB`); a streaming pipeline is
  future work.
- TOTP secrets are stored unencrypted in Postgres; encrypt them at rest in production.
- The Docker socket gives the API host-level power. A separate runner service with a
  restricted socket proxy is the recommended production topology.
- The workspace for an execution is a tmpfs with a size cap; very large files may not
  fit alongside the sandbox workspace limit.
- No team accounts, billing, or mobile apps (deliberately out of scope).

## License

MIT.
