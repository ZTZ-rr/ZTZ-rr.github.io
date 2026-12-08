'use strict';

const http = require('http');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { spawn } = require('child_process');

const { ProfileStore } = require('./lib/store');
const { JobManager } = require('./lib/jobs');
const { ServerManager } = require('./lib/serverManager');
const { getGame, listGames, installPaths, cvarsForGame } = require('./lib/games');
const { writeProfileConfig, readRconPasswordFromCfg, buildMapcycle } = require('./lib/configGen');
const { sourceRconCommand, goldSrcRconCommand } = require('./lib/rcon');
const { parseStatus } = require('./lib/players');
const {
  parseSourceModAdmins,
  serializeSourceModAdmins,
  SOURCEMOD_ADMINS_TEMPLATE,
  parseAmxxUsers,
  serializeAmxxUsers,
  AMXX_USERS_TEMPLATE,
  FLAG_PRESETS,
  parseBanFile,
  removeBansFromText,
} = require('./lib/adminFiles');
const { installServer, steamCmdExe, downloadFile, isServerInstalled } = require('./lib/steamcmd');
const { extractZip } = require('./lib/zip');
const { exists, safeJoin, ensureDir, randomId, clampInt } = require('./lib/util');

const ROOT = __dirname;
const DATA_DIR = process.env.CSL_DATA_DIR ? path.resolve(process.env.CSL_DATA_DIR) : path.join(ROOT, 'data');
const SERVERS_DIR = process.env.CSL_SERVERS_DIR ? path.resolve(process.env.CSL_SERVERS_DIR) : path.join(ROOT, 'servers');
const STEAMCMD_DIR = process.env.CSL_STEAMCMD_DIR ? path.resolve(process.env.CSL_STEAMCMD_DIR) : path.join(ROOT, 'steamcmd');
const PUBLIC_DIR = path.join(ROOT, 'public');
const LOGS_DIR = path.join(DATA_DIR, 'logs');
const TMP_DIR = path.join(DATA_DIR, 'tmp');
const VERSION = require('./package.json').version;

const store = new ProfileStore(path.join(DATA_DIR, 'profiles.json'));
const jobs = new JobManager();
const servers = new ServerManager({ logsDir: LOGS_DIR });

const sseClients = new Map(); // profileId -> Set<res>

function broadcast(profileId, event, payload) {
  const clients = sseClients.get(profileId);
  if (!clients) return;
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(data);
    } catch {
      clients.delete(res);
    }
  }
}

servers.on('log', (ev) => broadcast(ev.profileId, 'log', ev));
servers.on('status', (ev) => broadcast(ev.profileId, 'status', ev));

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function sendJson(res, value, status = 200) {
  const body = JSON.stringify(value ?? {});
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(text);
}

function readJsonBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(httpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(httpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function requireProfile(id) {
  const profile = store.get(id);
  if (!profile) throw httpError(404, 'Server profile not found');
  return profile;
}

function requireGame(profile) {
  const game = getGame(profile.gameId);
  if (!game) throw httpError(400, 'Unknown game for this profile');
  return game;
}

async function rconCommand(profile, game, command, passwordOverride) {
  const paths = installPaths(game, profile);
  const password =
    passwordOverride || profile.settings.rconPassword || (await readRconPasswordFromCfg(paths.cfgPath));
  if (!password) throw httpError(400, 'Set an RCON password in Settings first');
  const options = { host: '127.0.0.1', port: profile.settings.port, password, command };
  try {
    return game.family === 'goldsrc' ? await goldSrcRconCommand(options) : await sourceRconCommand(options);
  } catch (err) {
    const hint = /timed out|ECONNREFUSED|closed/i.test(err.message)
      ? ` Could not reach RCON on 127.0.0.1:${profile.settings.port} - is the server running with this RCON password?`
      : '';
    throw httpError(502, `RCON error: ${err.message}${hint}`);
  }
}

async function readTextFile(file) {
  const buffer = await fsp.readFile(file);
  return buffer;
}

async function listDirectory(absDir, root) {
  const entries = await fsp.readdir(absDir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const abs = path.join(absDir, entry.name);
    let stat = null;
    try {
      stat = await fsp.stat(abs);
    } catch {
      /* ignore */
    }
    out.push({
      name: entry.name,
      path: path.relative(root, abs).replace(/\\/g, '/'),
      type: entry.isDirectory() ? 'dir' : 'file',
      size: stat ? stat.size : 0,
      mtime: stat ? stat.mtime.toISOString() : null,
    });
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
  return out;
}

function openFolder(target) {
  if (process.platform === 'win32') {
    spawn('explorer.exe', [target], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
  }
}

function firstLanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) return item.address;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const routes = [];
function route(method, pattern, handler) {
  routes.push({ method, pattern, handler });
}

route('GET', /^\/api\/state$/, async () => {
  const profiles = [];
  for (const profile of store.list()) {
    const game = getGame(profile.gameId);
    const paths = game ? installPaths(game, profile) : null;
    profiles.push({
      ...profile,
      status: servers.status(profile.id),
      installed: paths ? await isServerInstalled(paths) : false,
    });
  }
  return {
    version: VERSION,
    platform: process.platform,
    games: listGames(),
    profiles,
    steamcmdInstalled: await exists(steamCmdExe(STEAMCMD_DIR)),
    paths: { dataDir: DATA_DIR, serversDir: SERVERS_DIR, steamcmdDir: STEAMCMD_DIR },
    lanAddress: firstLanAddress(),
  };
});

route('GET', /^\/api\/games$/, async () => ({ games: listGames() }));

route('GET', /^\/api\/games\/([^/]+)\/cvars$/, async (ctx, gameId) => {
  const game = getGame(gameId);
  if (!game) throw httpError(404, 'Unknown game');
  return { cvars: cvarsForGame(game) };
});

route('POST', /^\/api\/profiles$/, async ({ body }) => {
  const profile = await store.create({
    name: body.name,
    gameId: body.gameId,
    installRoot: SERVERS_DIR,
  });
  const game = requireGame(profile);
  await writeProfileConfig(profile, game);
  return { profile };
});

route('GET', /^\/api\/profiles\/([^/]+)$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  return {
    profile,
    game: listGames().find((g) => g.id === game.id),
    status: servers.status(id),
    installed: await isServerInstalled(paths),
    paths: {
      installDir: paths.installDir,
      gameDir: paths.gameDir,
      cfgPath: paths.cfgPath,
      mapsDir: paths.mapsDir,
      adminDir: paths.admin.baseDir,
      consoleLog: paths.consoleLog,
    },
    flagPresets: FLAG_PRESETS[paths.admin.type] || FLAG_PRESETS.sourcemod,
  };
});

route('PUT', /^\/api\/profiles\/([^/]+)$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const updated = await store.update(id, body);
  const game = requireGame(updated);
  await writeProfileConfig(updated, game);
  return { profile: updated };
});

route('DELETE', /^\/api\/profiles\/([^/]+)$/, async (ctx, id) => {
  requireProfile(id);
  if (servers.isRunning(id)) await servers.stop(id);
  await store.remove(id);
  return { removed: true };
});

async function startInstall(profile, mode) {
  const game = requireGame(profile);
  const job = jobs.create(`SteamCMD ${mode} - ${profile.name}`);
  jobs.log(job, `Game: ${game.name} (app ${profile.settings.customAppId || game.appId})`);
  jobs.log(job, `Install directory: ${profile.installDir}`);
  installServer({
    profile,
    game,
    steamcmdDir: STEAMCMD_DIR,
    onLog: (line) => jobs.log(job, line),
    signal: job.controller.signal,
  })
    .then(async () => {
      jobs.log(job, 'SteamCMD finished. Writing server.cfg...');
      await writeProfileConfig(profile, game);
      jobs.log(job, 'Server files are ready. Click Start when you want to launch it.');
      jobs.finish(job, 'done');
    })
    .catch((err) => {
      jobs.log(job, `Error: ${err.message}`);
      jobs.finish(job, 'error', err);
    });
  return { jobId: job.id };
}

route('POST', /^\/api\/profiles\/([^/]+)\/install$/, async (ctx, id) => startInstall(requireProfile(id), 'install'));
route('POST', /^\/api\/profiles\/([^/]+)\/update$/, async (ctx, id) => startInstall(requireProfile(id), 'update'));

route('GET', /^\/api\/jobs\/([^/]+)$/, async ({ query }, id) => {
  const job = jobs.get(id, Number(query.get('after')) || 0);
  if (!job) throw httpError(404, 'Job not found');
  return job;
});

route('POST', /^\/api\/jobs\/([^/]+)\/cancel$/, async (ctx, id) => {
  const ok = jobs.cancel(id);
  if (!ok) throw httpError(400, 'Job is not running');
  return { cancelled: true };
});

route('POST', /^\/api\/profiles\/([^/]+)\/start$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const status = await servers.start(profile, game);
  return { status };
});

route('POST', /^\/api\/profiles\/([^/]+)\/stop$/, async (ctx, id) => {
  requireProfile(id);
  await servers.stop(id);
  return { status: servers.status(id) };
});

route('POST', /^\/api\/profiles\/([^/]+)\/restart$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  await servers.stop(id);
  return { status: await servers.start(profile, game) };
});

route('POST', /^\/api\/profiles\/([^/]+)\/kill$/, async (ctx, id) => {
  requireProfile(id);
  await servers.kill(id);
  return { status: servers.status(id) };
});

route('GET', /^\/api\/profiles\/([^/]+)\/status$/, async (ctx, id) => {
  requireProfile(id);
  return servers.status(id);
});

route('GET', /^\/api\/profiles\/([^/]+)\/logs$/, async ({ query }, id) => {
  requireProfile(id);
  return servers.logs(id, Number(query.get('since')) || 0);
});

route('GET', /^\/api\/profiles\/([^/]+)\/events$/, async ({ req, res, query }, id) => {
  requireProfile(id);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  if (!sseClients.has(id)) sseClients.set(id, new Set());
  sseClients.get(id).add(res);
  const since = Number(query.get('since')) || 0;
  const logs = servers.logs(id, since);
  for (const entry of logs.lines) res.write(`event: log\ndata: ${JSON.stringify({ profileId: id, ...entry })}\n\n`);
  res.write(`event: status\ndata: ${JSON.stringify({ profileId: id, ...servers.status(id) })}\n\n`);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* ignore */
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.get(id)?.delete(res);
  });
});

route('POST', /^\/api\/profiles\/([^/]+)\/console$/, async ({ body }, id) => {
  requireProfile(id);
  const command = String(body.command || '').trim();
  if (!command) throw httpError(400, 'Command is required');
  servers.sendConsole(id, command);
  return { sent: true };
});

route('POST', /^\/api\/profiles\/([^/]+)\/rcon$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const command = String(body.command || '').trim();
  if (!command) throw httpError(400, 'Command is required');
  const output = await rconCommand(profile, game, command, body.password ? String(body.password) : '');
  return { output };
});

route('GET', /^\/api\/profiles\/([^/]+)\/players$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const raw = await rconCommand(profile, game, 'status');
  return { players: parseStatus(raw), raw };
});

route('POST', /^\/api\/profiles\/([^/]+)\/players\/(\d+)\/kick$/, async ({ body }, id, userId) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const reason = String(body.reason || 'Kicked by admin').replace(/["\r\n]/g, ' ').slice(0, 120);
  const uid = Number(userId);
  const first = await rconCommand(profile, game, `kickid ${uid} "${reason}"`);
  return { output: first };
});

route('POST', /^\/api\/profiles\/([^/]+)\/players\/(\d+)\/ban$/, async ({ body }, id, userId) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const minutes = clampInt(body.minutes, 0, 525600, 0);
  const reason = String(body.reason || 'Banned by admin').replace(/["\r\n]/g, ' ').slice(0, 120);
  const uid = Number(userId);

  const raw = await rconCommand(profile, game, 'status');
  const player = parseStatus(raw).find((p) => p.userId === uid);
  if (!player) throw httpError(404, 'Player is no longer on the server');

  const hasSourceMod = await exists(paths.admin.baseDir);
  const hasAmxx = paths.admin.type === 'amxx' && hasSourceMod;
  const steamId = player.steamId;
  const validSteamId = steamId && !/^(BOT|STEAM_ID_LAN|STEAM_ID_PENDING|HL2MP)$/i.test(steamId) && !player.isBot;
  const outputs = [];

  const exec = async (command) => {
    const output = await rconCommand(profile, game, command);
    outputs.push({ command, output });
  };

  if (validSteamId && hasSourceMod) {
    await exec(`sm_ban "#${uid}" ${minutes} "${reason}"`);
  } else if (validSteamId && hasAmxx) {
    await exec(`amx_ban ${minutes} "${steamId}" "${reason}"`);
  } else if (validSteamId) {
    if (game.family === 'goldsrc') {
      await exec(`banid ${minutes} #${uid} kick`);
    } else {
      await exec(`banid ${minutes} ${steamId} kick`);
    }
    await exec('writeid');
  } else {
    await exec(`kickid ${uid} "${reason}"`);
  }
  return { outputs };
});

route('GET', /^\/api\/profiles\/([^/]+)\/admins$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const isAmxx = paths.admin.type === 'amxx';
  const file = isAmxx ? paths.admin.usersIni : paths.admin.adminsCfg;
  let text = '';
  let fileExists = false;
  try {
    text = await fsp.readFile(file, 'utf8');
    fileExists = true;
  } catch {
    text = isAmxx ? AMXX_USERS_TEMPLATE : SOURCEMOD_ADMINS_TEMPLATE;
  }
  return {
    type: paths.admin.type,
    file,
    exists: fileExists,
    entries: isAmxx ? parseAmxxUsers(text) : parseSourceModAdmins(text),
    flagPresets: FLAG_PRESETS[paths.admin.type] || FLAG_PRESETS.sourcemod,
  };
});

function validateAdminEntries(entries) {
  if (!Array.isArray(entries)) throw httpError(400, 'entries must be an array');
  if (entries.length > 200) throw httpError(400, 'Too many admin entries');
  return entries.map((e) => ({
    name: String(e.name || '').slice(0, 64),
    auth: String(e.auth || '').slice(0, 16),
    identity: String(e.identity || '').slice(0, 128),
    password: String(e.password || '').slice(0, 64),
    group: String(e.group || '').slice(0, 64),
    flags: String(e.flags || '').slice(0, 64),
    immunity: String(e.immunity ?? '').slice(0, 8),
    access: String(e.access || '').slice(0, 64),
    account: String(e.account || '').slice(0, 16),
    extra: e.extra && typeof e.extra === 'object' ? e.extra : {},
  }));
}

route('PUT', /^\/api\/profiles\/([^/]+)\/admins$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const isAmxx = paths.admin.type === 'amxx';
  const file = isAmxx ? paths.admin.usersIni : paths.admin.adminsCfg;
  const entries = validateAdminEntries(body.entries || []);
  await ensureDir(path.dirname(file));

  let existing = '';
  try {
    existing = await fsp.readFile(file, 'utf8');
    await fsp.writeFile(`${file}.bak`, existing);
  } catch {
    existing = isAmxx ? AMXX_USERS_TEMPLATE : SOURCEMOD_ADMINS_TEMPLATE;
  }
  const previous = isAmxx ? parseAmxxUsers(existing) : parseSourceModAdmins(existing);
  const merged = entries.map((entry) => {
    const old = previous.find((item) => item.identity && item.identity === entry.identity);
    if (!old) return entry;
    return {
      ...entry,
      auth: entry.auth || old.auth,
      group: entry.group || old.group,
      password: entry.password || old.password,
      extra: old.extra || {},
    };
  });
  const output = isAmxx ? serializeAmxxUsers(existing, merged) : serializeSourceModAdmins(existing, merged);
  await fsp.writeFile(file, output);
  return { saved: true, file, entries: isAmxx ? parseAmxxUsers(output) : parseSourceModAdmins(output) };
});

route('POST', /^\/api\/profiles\/([^/]+)\/admins\/reload$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const command = paths.admin.type === 'amxx' ? 'amx_reloadadmins' : 'sm_reloadadmins';
  const output = await rconCommand(profile, game, command);
  return { output };
});

route('GET', /^\/api\/profiles\/([^/]+)\/bans$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const files = [];
  for (const file of paths.banFiles) {
    let text = '';
    try {
      text = await fsp.readFile(file, 'utf8');
    } catch {
      continue;
    }
    files.push({
      file,
      name: path.basename(file),
      entries: parseBanFile(text),
    });
  }
  return { files };
});

route('POST', /^\/api\/profiles\/([^/]+)\/bans\/remove$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const identity = String(body.identity || '').trim();
  if (!identity) throw httpError(400, 'identity is required');
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(identity);

  if (servers.isRunning(id)) {
    try {
      await rconCommand(profile, game, `${isIp ? 'removeip' : 'removeid'} ${identity}`);
      await rconCommand(profile, game, isIp ? 'writeip' : 'writeid');
      await new Promise((resolve) => setTimeout(resolve, 600));
    } catch {
      // Fall back to editing the files below.
    }
  }
  for (const file of paths.banFiles) {
    try {
      const text = await fsp.readFile(file, 'utf8');
      await fsp.writeFile(file, removeBansFromText(text, [identity]));
    } catch {
      /* file may not exist */
    }
  }
  return { removed: true };
});

route('GET', /^\/api\/profiles\/([^/]+)\/files$/, async ({ query }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const rel = query.get('dir') || paths.gameDirRel;
  const abs = safeJoin(paths.installDir, rel);
  const stat = await fsp.stat(abs);
  if (!stat.isDirectory()) throw httpError(400, 'Not a directory');
  return { dir: path.relative(paths.installDir, abs).replace(/\\/g, '/'), entries: await listDirectory(abs, paths.installDir) };
});

route('GET', /^\/api\/profiles\/([^/]+)\/file$/, async ({ query }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const rel = query.get('path');
  if (!rel) throw httpError(400, 'path is required');
  const abs = safeJoin(paths.installDir, rel);
  const stat = await fsp.stat(abs);
  if (!stat.isFile()) throw httpError(400, 'Not a file');
  if (stat.size > 1024 * 1024) throw httpError(413, 'File is too large to edit (1 MB limit)');
  const buffer = await readTextFile(abs);
  const binary = buffer.subarray(0, 8000).includes(0);
  return {
    path: path.relative(paths.installDir, abs).replace(/\\/g, '/'),
    size: stat.size,
    binary,
    content: binary ? '' : buffer.toString('utf8'),
  };
});

route('PUT', /^\/api\/profiles\/([^/]+)\/file$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const rel = body.path;
  if (!rel) throw httpError(400, 'path is required');
  const content = String(body.content ?? '');
  if (content.length > 2 * 1024 * 1024) throw httpError(413, 'Content too large');
  const abs = safeJoin(paths.installDir, rel);
  await ensureDir(path.dirname(abs));
  await fsp.writeFile(abs, content);
  return { saved: true, path: path.relative(paths.installDir, abs).replace(/\\/g, '/') };
});

route('POST', /^\/api\/profiles\/([^/]+)\/open-folder$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const abs = safeJoin(paths.installDir, body.path || paths.gameDirRel);
  const stat = await fsp.stat(abs);
  openFolder(stat.isDirectory() ? abs : path.dirname(abs));
  return { opened: true };
});

route('GET', /^\/api\/profiles\/([^/]+)\/maps$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  let files = [];
  try {
    files = await fsp.readdir(paths.mapsDir);
  } catch {
    /* not installed yet */
  }
  const maps = files
    .filter((f) => /\.bsp(\.bz2)?$/i.test(f))
    .map((f) => f.replace(/\.bsp(\.bz2)?$/i, ''))
    .sort();
  let cycle = [];
  try {
    cycle = (await fsp.readFile(paths.mapcycle, 'utf8'))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//'));
  } catch {
    /* optional */
  }
  return { maps, cycle, mapsDir: paths.mapsDir, mapcycle: paths.mapcycle };
});

route('PUT', /^\/api\/profiles\/([^/]+)\/maps\/cycle$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const maps = Array.isArray(body.maps) ? body.maps.map((m) => String(m).slice(0, 64)) : [];
  await ensureDir(path.dirname(paths.mapcycle));
  await fsp.writeFile(paths.mapcycle, buildMapcycle(maps));
  return { saved: true, maps };
});

route('POST', /^\/api\/profiles\/([^/]+)\/maps\/add$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const source = String(body.sourcePath || '');
  if (!source) throw httpError(400, 'sourcePath is required');
  const base = path.basename(source);
  if (!/^[A-Za-z0-9_.-]+\.bsp(\.bz2)?$/i.test(base)) throw httpError(400, 'Map must be a .bsp or .bsp.bz2 file');
  const stat = await fsp.stat(source);
  if (!stat.isFile()) throw httpError(400, 'Map path is not a file');
  await ensureDir(paths.mapsDir);
  await fsp.copyFile(source, path.join(paths.mapsDir, base));
  return { added: base };
});

route('DELETE', /^\/api\/profiles\/([^/]+)\/maps\/([^/]+)$/, async (ctx, id, name) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const safeName = String(name).replace(/[^A-Za-z0-9_.-]/g, '');
  const candidates = [`${safeName}.bsp`, `${safeName}.bsp.bz2`];
  let removed = false;
  for (const candidate of candidates) {
    try {
      await fsp.unlink(path.join(paths.mapsDir, candidate));
      removed = true;
    } catch {
      /* not present */
    }
  }
  if (!removed) throw httpError(404, 'Map not found');
  return { removed: true };
});

route('GET', /^\/api\/profiles\/([^/]+)\/addons$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  let entries = [];
  try {
    entries = await listDirectory(paths.addonsDir, paths.installDir);
  } catch {
    /* no addons yet */
  }
  return {
    addonsDir: paths.addonsDir,
    entries: entries.filter((e) => e.type === 'dir'),
    adminType: paths.admin.type,
    adminInstalled: await exists(paths.admin.baseDir),
  };
});

route('POST', /^\/api\/profiles\/([^/]+)\/addons\/install$/, async ({ body }, id) => {
  const profile = requireProfile(id);
  const game = requireGame(profile);
  const paths = installPaths(game, profile);
  const source = String(body.source || '').trim();
  if (!source) throw httpError(400, 'Provide a local zip path or a URL');
  let archive = source;
  let downloaded = false;
  if (/^https?:\/\//i.test(source)) {
    await ensureDir(TMP_DIR);
    const name = path.basename(new URL(source).pathname) || `addon-${randomId()}.zip`;
    archive = path.join(TMP_DIR, `${randomId()}-${name.replace(/[^A-Za-z0-9_.-]/g, '_')}`);
    await downloadFile(source, archive);
    downloaded = true;
  } else {
    archive = path.resolve(source);
  }
  if (!/\.zip$/i.test(archive)) {
    if (downloaded) await fsp.rm(archive, { force: true });
    throw httpError(400, 'Only .zip addon archives are supported');
  }
  if (!(await exists(archive))) throw httpError(400, 'Archive not found');
  const target = safeJoin(paths.installDir, body.targetDir || paths.gameDirRel);
  await ensureDir(target);
  const result = await extractZip(archive, target);
  if (downloaded) await fsp.rm(archive, { force: true });
  return { installed: true, target, files: result.files };
});

route('GET', /^\/api\/profiles\/([^/]+)\/connect$/, async (ctx, id) => {
  const profile = requireProfile(id);
  const port = profile.settings.port;
  const lan = firstLanAddress();
  return {
    local: `127.0.0.1:${port}`,
    lan: lan ? `${lan}:${port}` : null,
    steamConnect: `connect 127.0.0.1:${port}`,
    ports: [
      { port, protocol: 'UDP', purpose: 'Game traffic (required)' },
      { port, protocol: 'TCP', purpose: 'RCON / Source admin console' },
      { port: port + 1, protocol: 'UDP', purpose: 'HLTV / source TV (optional)' },
    ],
  };
});

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
  try {
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    let file = safeJoin(PUBLIC_DIR, rel);
    let stat = await fsp.stat(file);
    if (stat.isDirectory()) {
      file = path.join(file, 'index.html');
      stat = await fsp.stat(file);
    }
    if (!stat.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch {
    sendText(res, 404, 'Not found');
  }
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, 'Bad request');
  }

  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);

  try {
    const match = routes.find((r) => {
      if (r.method !== req.method && !(r.method === 'GET' && req.method === 'HEAD')) return false;
      return r.pattern.test(pathname);
    });
    if (!match) throw httpError(404, 'API endpoint not found');
    const params = pathname.match(match.pattern).slice(1);
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJsonBody(req) : {};
    const result = await match.handler({ req, res, url, query: url.searchParams, body }, ...params);
    if (res.writableEnded || res.headersSent) return; // handler wrote the response itself (SSE, files)
    sendJson(res, result !== undefined ? result : {});
  } catch (err) {
    if (res.writableEnded) return;
    const status = err.statusCode || 500;
    if (!err.statusCode) console.error(err);
    sendJson(res, { error: err.message || 'Internal error' }, status);
  }
}

async function main() {
  await ensureDir(DATA_DIR);
  await ensureDir(LOGS_DIR);
  await ensureDir(TMP_DIR);
  await store.load();

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error(err);
      if (!res.writableEnded) sendText(res, 500, 'Internal error');
    });
  });

  const basePort = Number(process.env.PORT) || 27100;
  let port = basePort;
  for (; port < basePort + 20; port++) {
    const ok = await new Promise((resolve) => {
      const onError = (err) => {
        server.off('listening', onListening);
        if (err.code === 'EADDRINUSE') resolve(false);
        else resolve(false);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(true);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
    if (ok) break;
  }
  if (port >= basePort + 20) {
    console.error('Could not find a free port for the launcher UI.');
    process.exit(1);
  }

  const url = `http://127.0.0.1:${port}`;
  console.log(`\n  CS Server Launcher v${VERSION}`);
  console.log(`  Open ${url} in your browser\n`);
  if (!process.argv.includes('--no-open')) {
    try {
      if (process.platform === 'win32') {
        spawn('cmd.exe', ['/c', 'start', '', url], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
      }
    } catch {
      /* the printed URL is enough */
    }
  }

  const shutdown = async () => {
    console.log('\nStopping servers...');
    await servers.shutdownAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
