# Discord Dashboard Bot

A multi-server Discord bot with a small web dashboard. There is no password login: a server admin runs `/login`, the bot posts a random one-time code in a channel **through a webhook**, and that code opens the dashboard.

Built with `discord.js`, `express` and `ejs`. No database server and no native modules - settings live in a JSON file that you can back up or replace.

## Features

- **One-time code login** - 8-character code, stored only as an HMAC hash, 10-minute expiry, single use.
- **Multi-server** - every server has its own settings, login webhook and codes. Each code only opens its own server's dashboard.
- **Join ping** - mention new members with a customizable message.
- **Original moderation** - `/warn`, `/timeout`, `/kick` and `/ban` for your configured mod role.
- **Automod** - word filter that deletes messages and can time out the author.
- **Mod logs** - moderation and automod actions are logged to a channel.
- **Owner view** - optional Discord user IDs can switch between every server's dashboard.
- **Deploy ready** - Dockerfile, Render blueprint and a GitHub Actions workflow included.

## How the login works

1. An admin runs `/login` in Discord.
2. The bot generates a random code, stores only its HMAC hash with a 10-minute expiry, and posts the code in the configured channel through a webhook.
3. You type the code on the dashboard login page.
4. The dashboard sets a signed, HttpOnly session cookie (12 hours). Codes are consumed on first use.

No Discord OAuth is involved - the code posted in the server *is* the login.

## Requirements

- Node.js 20 or newer
- A Discord bot application
- Somewhere to run a Node.js process: Railway, Render, Fly.io, a VPS or Docker. **GitHub Pages cannot host this** - it is a server, not a static page. GitHub is only the code repository.

## 1. Create the Discord application

1. Open <https://discord.com/developers/applications> and click **New Application**.
2. Go to **Bot**, add a bot if needed, and click **Reset Token**. Copy the token - this is `DISCORD_TOKEN`.
3. On the bot page, enable both privileged intents:
   - **Server Members Intent** (join pings)
   - **Message Content Intent** (automod)
4. Go to **General Information** and copy the **Application ID** - this is `DISCORD_CLIENT_ID`.

Invite the bot (replace `YOUR_CLIENT_ID`):

```
https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=1100048591878&scope=bot%20applications.commands
```

That permission number includes: View Channels, Send Messages, Manage Messages, Embed Links, Read Message History, Manage Webhooks, Moderate Members, Kick Members and Ban Members.

## 2. Configure the environment

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token |
| `DISCORD_CLIENT_ID` | yes | Application ID |
| `SESSION_SECRET` | yes in production | Long random string used to sign cookies and hash login codes |
| `DASHBOARD_URL` | recommended | Public URL of the dashboard, used in Discord messages |
| `PORT` | no | HTTP port (default `3000`) |
| `DEV_GUILD_ID` | no | Register slash commands in one server instantly while developing |
| `DATA_DIR` | no | Where `db.json` is stored (default `./data`) |
| `OWNER_IDS` | no | Comma-separated user IDs that can open every server's dashboard |
| `NODE_ENV` | no | Set to `production` when deployed (Secure cookies + proxy headers) |

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3. Install and register commands

```bash
npm install
npm run deploy-commands
```

Tip: set `DEV_GUILD_ID` to a test server ID to register commands instantly. Global commands can take up to an hour to appear in Discord.

## 4. Run

```bash
npm start
```

Open <http://localhost:3000>. The dashboard starts even without a bot token, but login codes require the bot.

## 5. Set up in Discord

An admin runs:

```
/setup code-channel:#bot-logs join-channel:#welcome mod-log:#mod-log mod-role:@Moderator
/login
```

The bot needs **Manage Webhooks** in the login channel. Then open the dashboard, enter the code, and toggle the features you want.

## Commands

| Command | Who | What it does |
| --- | --- | --- |
| `/setup` | Manage Server | Sets the login channel, join channel, mod log channel and mod role |
| `/login` | Manage Server | Posts a one-time dashboard code via webhook |
| `/settings` | Manage Server | Shows the current configuration |
| `/warn` | Mod role / Moderate Members | Warns a member (DM + log) |
| `/timeout` | Mod role / Moderate Members | Times a member out for up to 28 days |
| `/kick` | Mod role / Moderate Members | Kicks a member |
| `/ban` | Mod role / Moderate Members | Bans a member |

If your mod role does not have Discord's **Moderate Members** permission, grant the commands to the role under **Server Settings -> Integrations** or the commands stay hidden for that role.

## Dashboard settings

**Join ping**

- Toggle the ping, choose the channel and edit the message.
- Placeholders: `{user}` (mention), `{username}`, `{server}`, `{memberCount}`.

**Moderation**

- **Original moderation** - lets your mod role use the bot's `/warn`, `/timeout`, `/kick` and `/ban` commands.
- **Automod word filter** - deletes messages containing banned words. Case-insensitive "contains" match, one word per line. Optionally times the author out for 10 minutes.
- **Mod role / mod log channel** - who may use the commands and where actions are logged.

## Project structure

```
discord-dashboard-bot/
├── src/
│   ├── index.js              # starts the bot and the dashboard
│   ├── config.js             # environment configuration
│   ├── db.js                 # JSON storage + login codes
│   ├── bot/
│   │   ├── index.js          # discord.js client
│   │   ├── deploy-commands.js
│   │   ├── webhook.js        # login-code webhook
│   │   ├── modlog.js
│   │   ├── commands/         # /setup /login /settings /warn /timeout /kick /ban
│   │   └── events/           # interactions, joins, automod
│   └── dashboard/
│       ├── server.js         # express app, auth, settings routes
│       ├── views/            # EJS pages
│       └── public/style.css
├── scripts/                  # syntax check + smoke test
├── Dockerfile
├── docker-compose.yml
├── render.yaml
└── .github/workflows/ci.yml
```

## Multi-server notes

Everything is keyed by Discord server ID. A login code is bound to the server where it was generated, so an admin from server A can never open server B. If you set `OWNER_IDS`, those users get a server switcher on the dashboard.

## Deploy online

### Railway (recommended)

1. Push the project to GitHub.
2. On [Railway](https://railway.app), **New Project -> Deploy from GitHub repo**.
3. Add the environment variables (`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `SESSION_SECRET`, `DASHBOARD_URL`, `NODE_ENV=production`).
4. Add a **Volume** mounted at `/app/data` so settings survive redeploys.
5. Deploy, then set `DASHBOARD_URL` to the generated public URL and redeploy.
6. Register the commands once from your machine: `npm run deploy-commands`.

### Render

`render.yaml` is included. Create a **Blueprint** from the repo, fill in the secret values, and deploy. A persistent disk is included as a comment - without it, settings reset on every deploy. The free plan also sleeps, which disconnects the bot, so use a paid instance for a 24/7 bot.

### Docker / VPS

```bash
cp .env.example .env   # fill it in
docker compose up -d --build
docker compose run --rm bot npm run deploy-commands
```

On a plain VPS you can also use `npm start` behind a reverse proxy (Caddy/nginx) with HTTPS and a process manager such as `pm2`.

> Why not GitHub Pages? Pages serves static files only. The bot needs a long-running Node.js process, a WebSocket connection to Discord and a web server. Host it on Railway/Render/Fly/VPS instead.

## Push to GitHub

If you want this as its own repository:

```bash
cd discord-dashboard-bot
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/discord-dashboard-bot.git
git push -u origin main
```

If you keep it inside another repository, just commit the folder - `.gitignore` already excludes `node_modules`, `.env` and `data/`.

## Data and backups

- Settings, webhook URLs and pending login codes live in `data/db.json`.
- Back it up by copying the file. In production, put `data/` on a persistent volume.
- The JSON store is made for a single bot instance. If you outgrow it, swap the functions in `src/db.js` for SQLite or Postgres - the rest of the app only uses those functions.

## Security notes

- Login codes are stored as HMAC hashes, expire after 10 minutes and are deleted after use.
- Login attempts are rate-limited per IP (10 attempts / 10 minutes).
- Sessions are HMAC-signed cookies, `HttpOnly`, `SameSite=Lax` (and `Secure` when `NODE_ENV=production`).
- Webhook URLs are stored server-side and never sent to the browser.
- Always run behind HTTPS in production and keep `.env` out of git.

## Troubleshooting

**"Used disallowed intents" on startup** - enable Server Members and Message Content in the Developer Portal.

**`/setup` says it could not create a webhook** - give the bot Manage Webhooks in that channel.

**The code is invalid** - codes expire after 10 minutes and are single use. Run `/login` again.

**The dashboard has no channel list** - the bot is offline or not in that server. Check `/healthz` and the bot logs.

**Settings reset after a deploy** - the host is not keeping `data/` persistent. Add a volume/disk.

**Commands don't show up** - global commands can take up to an hour. Use `DEV_GUILD_ID` for instant registration in a test server.

## Development checks

```bash
npm run check   # syntax-check all JS files
npm run smoke   # boots the dashboard with a temp database and tests login + settings
```

## License

MIT - see [LICENSE](LICENSE).
