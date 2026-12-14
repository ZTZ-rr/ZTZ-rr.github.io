import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(tmpdir(), 'ddb-smoke-'));
process.env.DATA_DIR = dataDir;
process.env.SESSION_SECRET = 'smoke-test-secret';
process.env.DASHBOARD_URL = 'http://127.0.0.1';

const { initDb, ensureGuild, createLoginCode, getGuild } = await import('../src/db.js');
const { createDashboard } = await import('../src/dashboard/server.js');

initDb();
const guildId = '123456789012345678';
ensureGuild(guildId, { name: 'Smoke Test Server' });
const { code } = createLoginCode(guildId, '987654321098765432');

const app = createDashboard(null);
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

let failures = 0;
function check(name, condition) {
  if (condition) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.error(`not ok - ${name}`);
  }
}

try {
  let res = await fetch(`${base}/healthz`);
  check('health endpoint responds', res.status === 200);

  res = await fetch(`${base}/`);
  check('login page renders', res.status === 200 && (await res.text()).includes('Server Dashboard'));

  res = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ code: 'WRONG-CODE' }),
    redirect: 'manual',
  });
  check('wrong code is rejected', res.status === 401);

  res = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ code }),
    redirect: 'manual',
  });
  const rawCookie = res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie') ?? '';
  const cookie = rawCookie.split(';')[0];
  check('valid code logs in', res.status === 302 && cookie.includes('dash_session='));

  res = await fetch(`${base}/dashboard`, { headers: { cookie }, redirect: 'manual' });
  const html = await res.text();
  check('dashboard renders the guild', res.status === 200 && html.includes('Smoke Test Server'));

  res = await fetch(`${base}/settings`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      guildId,
      joinPingEnabled: 'on',
      joinPingChannelId: '111111111111111111',
      joinPingMessage: 'Hi {user}',
      modOriginalEnabled: 'on',
      modAutomodEnabled: 'on',
      modRoleId: '222222222222222222',
      modLogChannelId: '333333333333333333',
      automodWords: 'badword\nBadWord, second',
      automodAction: 'timeout',
    }),
    redirect: 'manual',
  });
  check('settings form saves', res.status === 302);

  const settings = getGuild(guildId).settings;
  check(
    'settings persisted and words de-duplicated',
    settings.joinPingEnabled === true
      && settings.modOriginalEnabled === true
      && settings.automodAction === 'timeout'
      && settings.automodWords.length === 2,
  );

  res = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ code }),
    redirect: 'manual',
  });
  check('login code is single-use', res.status === 401);

  res = await fetch(`${base}/dashboard`, { redirect: 'manual' });
  check('dashboard requires a login', res.status === 302);
} finally {
  server.close();
  server.closeAllConnections?.();
  rmSync(dataDir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed.`);
  process.exit(1);
}
console.log('\nAll smoke checks passed.');
