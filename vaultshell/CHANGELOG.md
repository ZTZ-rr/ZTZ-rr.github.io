# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-10

### Added

- Email/password accounts with Argon2id, server-side sessions, CSRF
  protection, rate limiting, audit logging, and optional TOTP 2FA.
- Cloud file storage with folders, text preview/editor, version history,
  trash/restore/purge, quotas, and local or S3/MinIO backends.
- Revocable share links with optional passwords and expiry.
- Sandboxed command execution and an interactive terminal over WebSocket.
  Sandboxes are ephemeral, non-root, read-only, network-less, capability-free
  containers with CPU/memory/PID/disk/output/time limits (gVisor-ready).
- React web client with file browser, run dialog, terminal, share page, and
  account security settings.
- Docker Compose stack (Postgres, MinIO, Redis, API, web), hardened nginx
  config, sandbox image, and a threat model.
- GitHub Actions CI, GHCR release workflow, and SSH deployment workflow.
