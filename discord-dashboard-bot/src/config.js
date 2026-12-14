import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';

const isProd = process.env.NODE_ENV === 'production';

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  if (isProd) {
    throw new Error('SESSION_SECRET must be set when NODE_ENV=production');
  }
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[config] SESSION_SECRET is not set - using a temporary secret (logins reset on restart).');
}

const port = Number(process.env.PORT ?? 3000);

export const config = {
  token: process.env.DISCORD_TOKEN ?? '',
  clientId: process.env.DISCORD_CLIENT_ID ?? '',
  devGuildId: process.env.DEV_GUILD_ID ?? '',
  ownerIds: (process.env.OWNER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
  sessionSecret,
  dashboardUrl: (process.env.DASHBOARD_URL ?? `http://localhost:${port}`).replace(/\/+$/, ''),
  port,
  dataDir: path.resolve(process.env.DATA_DIR ?? 'data'),
  isProd,
  codeTtlMs: 10 * 60 * 1000,
  sessionTtlMs: 12 * 60 * 60 * 1000,
  loginMaxAttempts: 10,
  loginWindowMs: 10 * 60 * 1000,
};
