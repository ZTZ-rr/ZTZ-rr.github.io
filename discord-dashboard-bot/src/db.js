import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DB_FILE = path.join(config.dataDir, 'db.json');

const state = {
  guilds: {},
  loginCodes: [],
};

export function defaultSettings() {
  return {
    joinPingEnabled: false,
    joinPingChannelId: null,
    joinPingMessage: 'Welcome {user} to **{server}**! You are member #{memberCount}.',
    modOriginalEnabled: false,
    modAutomodEnabled: false,
    modRoleId: null,
    modLogChannelId: null,
    automodWords: [],
    automodAction: 'delete',
  };
}

export function defaultGuild(id) {
  return {
    id,
    name: null,
    icon: null,
    codeChannelId: null,
    codeWebhookUrl: null,
    settings: defaultSettings(),
    createdAt: Date.now(),
  };
}

export function initDb() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      state.guilds = parsed.guilds ?? {};
      state.loginCodes = Array.isArray(parsed.loginCodes) ? parsed.loginCodes : [];
    } catch (error) {
      console.error(`[db] Could not read ${DB_FILE}, starting with an empty database:`, error.message);
    }
  }
  pruneCodes();
  persist();
  console.log(`[db] Using ${DB_FILE}`);
}

function persist() {
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export function getGuild(id) {
  return state.guilds[id] ?? null;
}

export function listGuilds() {
  return Object.values(state.guilds)
    .map(({ id, name, icon }) => ({ id, name, icon }))
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
}

export function ensureGuild(id, info = {}) {
  if (!state.guilds[id]) state.guilds[id] = defaultGuild(id);
  const guild = state.guilds[id];
  if (info.name !== undefined) guild.name = info.name;
  if (info.icon !== undefined) guild.icon = info.icon ?? null;
  guild.settings = { ...defaultSettings(), ...guild.settings };
  persist();
  return guild;
}

export function syncGuilds(guilds) {
  if (guilds.length === 0) return;
  for (const info of guilds) {
    if (!state.guilds[info.id]) state.guilds[info.id] = defaultGuild(info.id);
    const guild = state.guilds[info.id];
    guild.name = info.name;
    guild.icon = info.icon ?? null;
    guild.settings = { ...defaultSettings(), ...guild.settings };
  }
  persist();
}

export function updateGuild(id, patch) {
  if (!state.guilds[id]) state.guilds[id] = defaultGuild(id);
  Object.assign(state.guilds[id], patch);
  persist();
  return state.guilds[id];
}

export function updateSettings(id, patch) {
  if (!state.guilds[id]) state.guilds[id] = defaultGuild(id);
  const guild = state.guilds[id];
  guild.settings = { ...defaultSettings(), ...guild.settings, ...patch };
  persist();
  return guild.settings;
}

export function normalizeCode(input) {
  return String(input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function formatCode(code) {
  const normalized = normalizeCode(code);
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

function hashCode(code) {
  return crypto.createHmac('sha256', config.sessionSecret).update(normalizeCode(code)).digest('hex');
}

function generateCode() {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

export function createLoginCode(guildId, userId) {
  pruneCodes();
  const code = generateCode();
  const record = {
    hash: hashCode(code),
    guildId,
    userId,
    expiresAt: Date.now() + config.codeTtlMs,
  };
  state.loginCodes.push(record);
  persist();
  return { code: formatCode(code), expiresAt: record.expiresAt };
}

export function consumeLoginCode(input) {
  const normalized = normalizeCode(input);
  if (normalized.length !== 8) return null;
  pruneCodes();
  const hash = hashCode(normalized);
  const index = state.loginCodes.findIndex(
    (record) => record.hash === hash && record.expiresAt > Date.now(),
  );
  if (index === -1) return null;
  const [record] = state.loginCodes.splice(index, 1);
  persist();
  return record;
}

function pruneCodes() {
  const now = Date.now();
  state.loginCodes = state.loginCodes.filter((record) => record.expiresAt > now);
}
