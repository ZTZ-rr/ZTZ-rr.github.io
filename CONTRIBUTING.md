# Contributing

Thanks for helping improve Vaultshell.

## Development setup

```bash
npm install
cp .env.example .env    # edit DATABASE_URL if needed
npm run db:migrate
npm run dev
```

Node 20+ and PostgreSQL are required. Docker is only needed for sandbox features.

## Before opening a pull request

```bash
npm run typecheck
npm test
npm run build
```

- Add tests for new security-relevant behavior (authorization, path handling,
  sandbox configuration, token handling).
- Keep changes scoped; one logical change per PR.
- Follow the existing style (TypeScript strict mode, no `any` unless justified).
- Update documentation when behavior or configuration changes.

## Security issues

Do **not** open a public issue. See [SECURITY.md](SECURITY.md).

## Commit messages

Short imperative subject, optional body explaining the why. Example:

```
Enforce ownership on folder moves

A folder could previously be moved into another user's tree by guessing
its parent id. Validate the parent against the caller before updating.
```

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
