# Deploying Vaultshell from GitHub Actions

This guide turns the folder into a standalone GitHub repository and wires up:

1. **Release** workflow - on a `v*` tag, builds and pushes the API, web, and sandbox
   images to GitHub Container Registry (GHCR), then creates a GitHub Release.
2. **Deploy** workflow - after a successful Release (or manually), connects to your
   server over SSH, pulls the images, and restarts the stack.

```
git tag v0.1.0 ──► Release workflow ──► ghcr.io/<owner>/<repo>-{api,web,sandbox}
                                              │
                                              ▼
                                    Deploy workflow (SSH)
                                              │
                                              ▼
                       VPS: docker compose -f docker-compose.prod.yml up -d
                            Caddy (TLS) ─► web ─► api ─► sandbox containers
```

## 0. Publish this folder as its own repository

The project currently lives inside the `ZTZ-rr.github.io` Pages repository.
Publish only this folder as a separate repo:

```bash
cd vaultshell
git init -b main
git add .
git commit -m "Vaultshell 0.1.0"
gh repo create vaultshell --private --source=. --remote=origin --push
```

If you use another owner/name, update the badges in `README.md` and the links in
`SECURITY.md` / `.github/ISSUE_TEMPLATE/config.yml`.

## 1. Server prerequisites

- Linux VPS (Ubuntu/Debian), **2 vCPU / 4 GB RAM** recommended for sandboxes.
- Docker Engine 24+ with the Compose plugin.
- A DNS `A`/`AAAA` record for your domain pointing at the server.
- Firewall allowing **22, 80, 443**.
- Optional but recommended: **gVisor** for stronger sandbox isolation.

gVisor (see <https://gvisor.dev/docs/user_guide/install/>):

```bash
sudo runsc install
sudo systemctl restart docker
docker info --format '{{json .Runtimes}}'   # should include "runsc"
```

Then set `SANDBOX_RUNTIME=runsc` in the server `.env`.

## 2. One-time server setup

```bash
sudo mkdir -p /opt/vaultshell
sudo chown "$USER:$USER" /opt/vaultshell
```

Log the server in to GHCR (or make the packages public in the package settings).
Use a classic PAT with `read:packages`:

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u YOUR_GITHUB_USER --password-stdin
```

Create the server `.env` before the first deployment. From your workstation:

```bash
scp infra/deploy/.env.production.example user@server:/opt/vaultshell/.env
ssh user@server 'nano /opt/vaultshell/.env'
```

Required values: `DOMAIN`, `IMAGE_PREFIX` (lowercase, e.g.
`ghcr.io/ztz-rr/vaultshell`), `POSTGRES_PASSWORD`, `APP_SECRET`,
`S3_ACCESS_KEY`, `S3_SECRET_KEY`.

Keep `ALLOW_REGISTRATION=true` until you have created your own account, then set
it to `false` and redeploy.

The server user must be able to talk to Docker (`sudo usermod -aG docker $USER`
then re-login), because the deploy script runs `docker compose` there.

## 3. GitHub environment and secrets

In the repository: **Settings → Environments → New environment → `production`**
(add required reviewers if you want an approval gate).

Add these **Actions secrets** (environment or repository scope):

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | server hostname or IP |
| `DEPLOY_USER` | SSH user on the server |
| `DEPLOY_SSH_KEY` | private key contents (ed25519, no passphrase) |
| `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan -H <host>` |
| `DEPLOY_PATH` | `/opt/vaultshell` |

Generate a dedicated key:

```bash
ssh-keygen -t ed25519 -f vaultshell_deploy -N ""
ssh-copy-id -i vaultshell_deploy.pub user@server
ssh-keyscan -H server > known_hosts
```

Paste `vaultshell_deploy` into `DEPLOY_SSH_KEY` and `known_hosts` into
`DEPLOY_KNOWN_HOSTS`. Never commit the key.

## 4. Release and deploy

```bash
git tag v0.1.0
git push origin v0.1.0
```

- **Release** builds and pushes three images, tagged `v0.1.0` and `latest`.
- **Deploy** runs when Release succeeds and deploys `latest`.

To deploy a specific tag: **Actions → Deploy → Run workflow → image_tag**.

## 5. Verify

```bash
# on the server
cd /opt/vaultshell
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api caddy
```

Open `https://<DOMAIN>`, register your account, then set
`ALLOW_REGISTRATION=false` in `.env` and redeploy.

Sandbox smoke tests from the terminal in the UI:

```bash
cat /etc/hostname          # container hostname, not the host's
curl https://example.com  # must fail (no network)
cat /etc/shadow            # unreadable
```

## Rollback

Images are tagged per release. Dispatch the Deploy workflow with the previous
tag (e.g. `v0.1.0`), or on the server:

```bash
cd /opt/vaultshell
VAULTSHELL_TAG=v0.1.0 bash infra/deploy/deploy.sh
```

Database migrations are forward-only and idempotent; keep a backup before
rolling back across schema changes.

## Operations

Logs:

```bash
docker compose -f docker-compose.prod.yml logs -f api
```

Backups (run regularly, store off-box, encrypt):

```bash
# metadata
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U vaultshell vaultshell | gzip > vaultshell-$(date +%F).sql.gz

# object storage: tunnel MinIO's loopback port, then mirror with mc (or rclone)
ssh -L 9000:127.0.0.1:9000 user@server   # keep open in another terminal
mc alias set vault http://127.0.0.1:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY"
mc mirror vault/vaultshell ./backups/vaultshell
```

Caddy renews TLS automatically. Keep `caddy_data` in your backups so certificates
survive a rebuild.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `unauthorized` pulling GHCR images | Server not logged in, or packages are private |
| Caddy cannot get a certificate | DNS wrong, ports 80/443 blocked |
| `403 bad_origin` | `BASE_URL` does not exactly match the browser origin |
| Login succeeds but no session | `COOKIE_SECURE=true` while serving plain HTTP |
| Executions return `sandbox_unavailable` | Docker socket missing/permissions, daemon down, image unavailable |
| Deploy workflow SSH fails | Wrong key, missing known hosts entry, firewall |
