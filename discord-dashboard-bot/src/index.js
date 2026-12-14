import { config } from './config.js';
import { initDb } from './db.js';
import { startBot } from './bot/index.js';
import { createDashboard } from './dashboard/server.js';

initDb();

const client = await startBot();
const app = createDashboard(client);
const server = app.listen(config.port, () => {
  console.log(`[dashboard] Listening on ${config.dashboardUrl}`);
  if (!client) console.log('[dashboard] Bot is offline - set DISCORD_TOKEN to connect it.');
});

server.on('error', (error) => {
  console.error('[dashboard] Server error:', error);
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[app] ${signal} received - shutting down`);
  server.close();
  if (client) await client.destroy().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
