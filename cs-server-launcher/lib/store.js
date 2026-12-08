'use strict';

const path = require('path');
const { readJson, writeJson, randomId, slugify, clampInt, parseBool } = require('./util');
const { getGame } = require('./games');

function defaultSettings(game) {
  return {
    hostname: `${game.shortName} Server`,
    rconPassword: '',
    port: game.defaultPort,
    maxPlayers: game.defaultMaxPlayers,
    map: game.defaultMap,
    svLan: true,
    serverPassword: '',
    tickrate: game.family === 'goldsrc' ? 0 : 66,
    gslToken: '',
    region: 0,
    steamLogin: 'anonymous',
    extraArgs: '',
    workshopCollection: '',
    motd: '',
    autoUpdate: true,
    customAppId: game.custom ? '' : '',
    exePath: '',
    gameDirOverride: '',
    cfgPathOverride: '',
  };
}

function sanitizeSettings(input, game, previous) {
  const base = { ...defaultSettings(game), ...(previous || {}), ...(input || {}) };
  const str = (v, max = 200) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, max);
  const map = str(base.map, 64);
  const out = {
    hostname: str(base.hostname, 128) || `${game.shortName} Server`,
    rconPassword: str(base.rconPassword, 128),
    port: clampInt(base.port, 1, 65535, game.defaultPort),
    maxPlayers: clampInt(base.maxPlayers, 1, 64, game.defaultMaxPlayers),
    map: /^[A-Za-z0-9_-]+$/.test(map) ? map : game.defaultMap,
    svLan: parseBool(base.svLan, true),
    serverPassword: str(base.serverPassword, 128),
    tickrate: clampInt(base.tickrate, 0, 128, 0),
    gslToken: /^[A-Za-z0-9]*$/.test(base.gslToken) ? str(base.gslToken, 128) : '',
    region: clampInt(base.region, -1, 255, 0),
    steamLogin: str(base.steamLogin, 64) || 'anonymous',
    extraArgs: str(base.extraArgs, 1000),
    workshopCollection: /^\d*$/.test(base.workshopCollection) ? str(base.workshopCollection, 32) : '',
    motd: String(base.motd ?? '').slice(0, 8192),
    autoUpdate: parseBool(base.autoUpdate, true),
    customAppId: /^\d*$/.test(base.customAppId) ? str(base.customAppId, 16) : '',
    exePath: str(base.exePath, 500),
    gameDirOverride: str(base.gameDirOverride, 200).replace(/\.\./g, '').replace(/^[\\/]+/, ''),
    cfgPathOverride: str(base.cfgPathOverride, 300).replace(/\.\./g, '').replace(/^[\\/]+/, ''),
  };
  return out;
}

function sanitizeCvars(cvars) {
  if (!Array.isArray(cvars)) return [];
  return cvars
    .map((c) => ({
      key: String(c?.key ?? '').trim().replace(/[\s;"\r\n]/g, '').slice(0, 64),
      value: String(c?.value ?? '').replace(/[\r\n]+/g, ' ').slice(0, 500),
    }))
    .filter((c) => c.key)
    .slice(0, 300);
}

class ProfileStore {
  constructor(file) {
    this.file = file;
    this.profiles = [];
    this.loaded = false;
  }

  async load() {
    const data = await readJson(this.file, { version: 1, profiles: [] });
    this.profiles = Array.isArray(data?.profiles) ? data.profiles : [];
    this.loaded = true;
    return this.profiles;
  }

  async save() {
    await writeJson(this.file, { version: 1, profiles: this.profiles });
  }

  list() {
    return this.profiles;
  }

  get(id) {
    return this.profiles.find((p) => p.id === id) || null;
  }

  async create({ name, gameId, installRoot }) {
    const game = getGame(gameId);
    if (!game) throw new Error('Unknown game');
    const cleanName = String(name || `${game.shortName} server`).trim().slice(0, 64) || `${game.shortName} server`;
    const id = randomId('srv_');
    const profile = {
      id,
      name: cleanName,
      gameId: game.id,
      installDir: path.resolve(installRoot, `${slugify(cleanName)}-${id.slice(-4)}`),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      settings: defaultSettings(game),
      cvars: [],
      extraConfig: '',
    };
    this.profiles.push(profile);
    await this.save();
    return profile;
  }

  async update(id, patch) {
    const profile = this.get(id);
    if (!profile) throw new Error('Server profile not found');
    const game = getGame(profile.gameId);
    if (!game) throw new Error('Unknown game for this profile');

    if (patch.name !== undefined) {
      const name = String(patch.name).trim().slice(0, 64);
      if (name) profile.name = name;
    }
    if (patch.settings) {
      profile.settings = sanitizeSettings(patch.settings, game, profile.settings);
    }
    if (patch.cvars !== undefined) profile.cvars = sanitizeCvars(patch.cvars);
    if (patch.extraConfig !== undefined) profile.extraConfig = String(patch.extraConfig).slice(0, 100000);
    profile.updatedAt = new Date().toISOString();
    await this.save();
    return profile;
  }

  async remove(id) {
    const idx = this.profiles.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const [removed] = this.profiles.splice(idx, 1);
    await this.save();
    return removed;
  }
}

module.exports = { ProfileStore, defaultSettings, sanitizeSettings, sanitizeCvars };
