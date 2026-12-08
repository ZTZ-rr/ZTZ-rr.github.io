'use strict';

const path = require('path');
const { splitArgs } = require('./util');

/**
 * Game catalogue. Everything here is data so users can add their own games.
 * SteamCMD app ids and paths occasionally change - the Settings tab lets you
 * override the executable, game folder and config path per server profile.
 */
const GAMES = [
  {
    id: 'cs16',
    name: 'Counter-Strike 1.6',
    shortName: 'CS 1.6',
    family: 'goldsrc',
    engine: 'GoldSrc / HLDS',
    appId: '90',
    appSetConfig: ['90', 'mod', 'cstrike'],
    anonymous: true,
    exe: { win32: 'hlds.exe', linux: 'hlds_run' },
    gameDir: 'cstrike',
    cfgPath: 'cstrike/server.cfg',
    rcon: 'goldsrc',
    defaultPort: 27015,
    defaultMap: 'de_dust2',
    defaultMaxPlayers: 16,
    mapsDir: 'cstrike/maps',
    mapcycle: 'cstrike/mapcycle.txt',
    adminType: 'amxx',
    notes: 'Classic GoldSrc server. Uses HLDS app 90 with the cstrike mod. Add AMX Mod X for admin menus.'
  },
  {
    id: 'css',
    name: 'Counter-Strike: Source',
    shortName: 'CS:S',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '232330',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'cstrike',
    cfgPath: 'cstrike/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'de_dust2',
    defaultMaxPlayers: 24,
    mapsDir: 'cstrike/maps',
    mapcycle: 'cstrike/mapcycle.txt',
    adminType: 'sourcemod',
    notes: 'Source engine classic. SourceMod + MetaMod give you admin menus, bans and plugins.'
  },
  {
    id: 'csgo',
    name: 'Counter-Strike: Global Offensive (legacy)',
    shortName: 'CS:GO',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '740',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'csgo',
    cfgPath: 'csgo/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'de_dust2',
    defaultMaxPlayers: 20,
    mapsDir: 'csgo/maps',
    mapcycle: 'csgo/mapcycle.txt',
    adminType: 'sourcemod',
    legacy: true,
    notes: 'Legacy app 740. Valve replaced it with CS2; files may no longer be available from SteamCMD.'
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    shortName: 'CS2',
    family: 'source2',
    engine: 'Source 2',
    appId: '730',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'game/bin/win64/cs2.exe', linux: 'game/cs2.sh' },
    gameDir: 'game/csgo',
    cfgPath: 'game/csgo/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'de_dust2',
    defaultMaxPlayers: 10,
    mapsDir: 'game/csgo/maps',
    mapcycle: 'game/csgo/mapcycle.txt',
    adminType: 'sourcemod',
    workshop: true,
    notes: 'Public servers need a free Steam Game Server Login Token (GSLT) from steamcommunity.com/dev/managegameservers.'
  },
  {
    id: 'tf2',
    name: 'Team Fortress 2',
    shortName: 'TF2',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '232250',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'tf',
    cfgPath: 'tf/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'ctf_2fort',
    defaultMaxPlayers: 24,
    mapsDir: 'tf/maps',
    mapcycle: 'tf/mapcycle.txt',
    adminType: 'sourcemod',
    notes: 'Free dedicated server. SourceMod is the standard admin/plugin framework.'
  },
  {
    id: 'hl2dm',
    name: 'Half-Life 2: Deathmatch',
    shortName: 'HL2:DM',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '232370',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'hl2mp',
    cfgPath: 'hl2mp/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'dm_overwatch',
    defaultMaxPlayers: 16,
    mapsDir: 'hl2mp/maps',
    mapcycle: 'hl2mp/mapcycle.txt',
    adminType: 'sourcemod',
    notes: ''
  },
  {
    id: 'dods',
    name: 'Day of Defeat: Source',
    shortName: 'DoD:S',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '232290',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'dod',
    cfgPath: 'dod/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'dod_avalanche',
    defaultMaxPlayers: 32,
    mapsDir: 'dod/maps',
    mapcycle: 'dod/mapcycle.txt',
    adminType: 'sourcemod',
    notes: ''
  },
  {
    id: 'l4d2',
    name: 'Left 4 Dead 2',
    shortName: 'L4D2',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '222860',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'left4dead2',
    cfgPath: 'left4dead2/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'c1m1_hotel',
    defaultMaxPlayers: 8,
    mapsDir: 'left4dead2/maps',
    mapcycle: 'left4dead2/mapcycle.txt',
    adminType: 'sourcemod',
    notes: 'Co-op versus campaigns. SourceMod is commonly used for admin commands.'
  },
  {
    id: 'gmod',
    name: "Garry's Mod",
    shortName: 'GMod',
    family: 'source',
    engine: 'Source (SRCDS)',
    appId: '4020',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'garrysmod',
    cfgPath: 'garrysmod/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'gm_flatgrass',
    defaultMaxPlayers: 16,
    mapsDir: 'garrysmod/maps',
    mapcycle: 'garrysmod/mapcycle.txt',
    adminType: 'sourcemod',
    notes: 'Server files may require a Steam account that owns Garry\'s Mod in some regions.'
  },
  {
    id: 'custom',
    name: 'Custom Source / Source 2 server',
    shortName: 'Custom',
    family: 'source',
    engine: 'Source (custom)',
    appId: '',
    appSetConfig: null,
    anonymous: true,
    exe: { win32: 'srcds.exe', linux: 'srcds_run' },
    gameDir: 'cstrike',
    cfgPath: 'cstrike/cfg/server.cfg',
    rcon: 'source',
    defaultPort: 27015,
    defaultMap: 'de_dust2',
    defaultMaxPlayers: 16,
    mapsDir: 'cstrike/maps',
    mapcycle: 'cstrike/mapcycle.txt',
    adminType: 'sourcemod',
    custom: true,
    notes: 'Use this for any other Source game or mod. Set the SteamCMD app id, executable, game folder and config in the Settings tab.'
  }
];

const GAME_BY_ID = new Map(GAMES.map((g) => [g.id, g]));

function getGame(id) {
  return GAME_BY_ID.get(id) || null;
}

function listGames() {
  return GAMES.map((g) => ({
    id: g.id,
    name: g.name,
    shortName: g.shortName,
    family: g.family,
    engine: g.engine,
    appId: g.appId,
    defaultPort: g.defaultPort,
    defaultMap: g.defaultMap,
    defaultMaxPlayers: g.defaultMaxPlayers,
    rcon: g.rcon,
    adminType: g.adminType,
    notes: g.notes,
    legacy: Boolean(g.legacy),
    workshop: Boolean(g.workshop),
    custom: Boolean(g.custom),
    exe: g.exe,
  }));
}

/** Merge per-profile overrides into the catalogue entry. */
function resolveGame(game, profile) {
  const s = (profile && profile.settings) || {};
  const gameDir = (s.gameDirOverride || game.gameDir).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const cfgPath = (s.cfgPathOverride || (game.custom ? `${gameDir}/cfg/server.cfg` : game.cfgPath))
    .replace(/\\/g, '/');
  const exe = s.exePath || game.exe;
  return {
    ...game,
    gameDir,
    cfgPath,
    exe,
    appId: String(s.customAppId || game.appId || ''),
    effectiveRcon: game.rcon,
  };
}

function installPaths(game, profile) {
  const root = path.resolve(profile.installDir);
  const r = resolveGame(game, profile);
  const join = (rel) => path.join(root, ...String(rel).split('/').filter(Boolean));
  const adminBase = join(`${r.gameDir}/addons/${r.adminType === 'amxx' ? 'amxmodx' : 'sourcemod'}`);
  return {
    installDir: root,
    gameDir: join(r.gameDir),
    gameDirRel: r.gameDir,
    cfgPath: join(r.cfgPath),
    cfgRel: r.cfgPath,
    mapsDir: join(r.mapsDir || `${r.gameDir}/maps`),
    mapcycle: join(r.mapcycle || `${r.gameDir}/mapcycle.txt`),
    addonsDir: join(`${r.gameDir}/addons`),
    consoleLog: join(r.family === 'goldsrc' ? `${r.gameDir}/qconsole.log` : `${r.gameDir}/console.log`),
    admin: {
      type: r.adminType,
      baseDir: adminBase,
      adminsCfg: path.join(adminBase, 'configs', 'admins.cfg'),
      usersIni: path.join(adminBase, 'configs', 'users.ini'),
      pluginsDir: path.join(adminBase, 'plugins'),
      configsDir: path.join(adminBase, 'configs'),
      cfgDir: path.join(adminBase, 'cfg'),
    },
    banFiles: (r.family === 'goldsrc'
      ? [`${r.gameDir}/banned.cfg`, `${r.gameDir}/listip.cfg`]
      : [`${r.gameDir}/cfg/banned_user.cfg`, `${r.gameDir}/cfg/banned_ip.cfg`]
    ).map(join),
    downloadsDir: join(r.gameDir),
    exePath: path.isAbsolute(r.exe[process.platform === 'win32' ? 'win32' : 'linux'] || '')
      ? r.exe[process.platform === 'win32' ? 'win32' : 'linux']
      : join(r.exe[process.platform === 'win32' ? 'win32' : 'linux'] || 'srcds.exe'),
  };
}

function buildLaunchArgs(game, profile) {
  const s = profile.settings || {};
  const r = resolveGame(game, profile);
  const port = String(s.port || game.defaultPort);
  const map = s.map || game.defaultMap;
  const max = String(s.maxPlayers || game.defaultMaxPlayers);
  const extra = splitArgs(s.extraArgs || '');
  const token = (s.gslToken || '').trim();
  const workshop = (s.workshopCollection || '').trim();
  const tickrate = Number(s.tickrate) > 0 ? String(s.tickrate) : '';

  if (game.family === 'goldsrc') {
    return [
      '-console', '-game', r.gameDir,
      '-port', port,
      '+maxplayers', max,
      '+map', map,
      '+ip', '0.0.0.0',
      '-condebug',
      ...extra,
    ];
  }

  if (game.id === 'cs2') {
    return [
      '-dedicated', '-console',
      '-port', port,
      '+maxplayers', max,
      '+map', map,
      ...(token ? ['+sv_setsteamaccount', token] : []),
      ...(workshop ? ['+host_workshop_collection', workshop] : []),
      '+exec', 'server.cfg',
      ...extra,
    ];
  }

  return [
    '-console', '-game', r.gameDir,
    '-port', port,
    '+maxplayers', max,
    '+map', map,
    '+ip', '0.0.0.0',
    ...(tickrate ? ['-tickrate', tickrate] : []),
    ...(token ? ['+sv_setsteamaccount', token] : []),
    ...(workshop ? ['+host_workshop_collection', workshop] : []),
    '-condebug',
    '+exec', 'server.cfg',
    ...extra,
  ];
}

const CVAR_COMMON = [
  { key: 'hostname', value: 'My Server', group: 'Server', description: 'Server name shown in the browser.' },
  { key: 'rcon_password', value: '', group: 'Admin', description: 'Remote console password. Required for the Admin tab.' },
  { key: 'sv_password', value: '', group: 'Server', description: 'Join password. Empty = no password.' },
  { key: 'sv_lan', value: '0', group: 'Network', description: '1 = LAN only (not listed publicly). 0 = internet.' },
  { key: 'sv_region', value: '0', group: 'Network', description: 'Region shown in the server browser (0 = East Coast US).' },
  { key: 'sv_tags', value: '', group: 'Network', description: 'Comma separated tags shown in the browser.' },
  { key: 'sv_downloadurl', value: '', group: 'Network', description: 'FastDL URL for custom maps/content.' },
  { key: 'sv_voiceenable', value: '1', group: 'Server', description: 'Enable voice chat.' },
  { key: 'sv_gravity', value: '800', group: 'Gameplay', description: 'World gravity.' },
  { key: 'mp_timelimit', value: '0', group: 'Gameplay', description: 'Minutes per map (0 = no limit).' },
  { key: 'mp_friendlyfire', value: '0', group: 'Gameplay', description: 'Friendly fire damage.' },
  { key: 'mp_autoteambalance', value: '1', group: 'Gameplay', description: 'Automatically balance teams.' },
  { key: 'mp_limitteams', value: '2', group: 'Gameplay', description: 'Maximum team size difference.' },
  { key: 'bot_quota', value: '0', group: 'Bots', description: 'Number of bots.' },
  { key: 'bot_difficulty', value: '1', group: 'Bots', description: '0 easy, 1 normal, 2 hard, 3 expert.' },
];

const CVAR_GOLDSRC = [
  { key: 'mp_roundtime', value: '5', group: 'Gameplay', description: 'Round length in minutes.' },
  { key: 'mp_freezetime', value: '6', group: 'Gameplay', description: 'Buy time at round start (seconds).' },
  { key: 'mp_c4timer', value: '45', group: 'Gameplay', description: 'Bomb timer (seconds).' },
  { key: 'mp_hostagepenalty', value: '4', group: 'Gameplay', description: 'Kills a hostage costs this many kills.' },
  { key: 'allow_spectators', value: '1', group: 'Server', description: 'Allow spectators.' },
  { key: 'pausable', value: '1', group: 'Server', description: 'Allow players to pause the match.' },
  { key: 'sv_aim', value: '0', group: 'Gameplay', description: 'Auto-aim assist.' },
  { key: 'sv_maxspeed', value: '320', group: 'Gameplay', description: 'Maximum player speed.' },
  { key: 'mp_consistency', value: '1', group: 'Server', description: 'Check client files match the server.' },
];

const CVAR_SOURCE = [
  { key: 'mp_roundtime', value: '3', group: 'Gameplay', description: 'Round length in minutes.' },
  { key: 'mp_freezetime', value: '6', group: 'Gameplay', description: 'Buy time at round start (seconds).' },
  { key: 'mp_maxrounds', value: '0', group: 'Gameplay', description: 'Rounds before map change (0 = unlimited).' },
  { key: 'mp_winlimit', value: '0', group: 'Gameplay', description: 'Team wins before map change (0 = unlimited).' },
  { key: 'mp_hostagepenalty', value: '4', group: 'Gameplay', description: 'Kills a hostage costs this many kills.' },
  { key: 'sv_cheats', value: '0', group: 'Gameplay', description: 'Enable cheats such as noclip. Keep off for public servers.' },
  { key: 'sv_pure', value: '1', group: 'Server', description: '0 allows any client files, 1/2 restrict them.' },
  { key: 'sv_consistency', value: '1', group: 'Server', description: 'Check client files match the server.' },
  { key: 'sv_hibernate_when_empty', value: '0', group: 'Network', description: 'Sleep the server when nobody is connected.' },
  { key: 'sv_maxrate', value: '0', group: 'Network', description: 'Maximum client bandwidth.' },
  { key: 'sv_minrate', value: '0', group: 'Network', description: 'Minimum client bandwidth.' },
];

const CVAR_CS = [
  { key: 'mp_fadetoblack', value: '0', group: 'Gameplay', description: 'Black screen after death.' },
  { key: 'mp_forcecamera', value: '1', group: 'Gameplay', description: 'Spectator camera restrictions.' },
  { key: 'mp_autokick', value: '1', group: 'Gameplay', description: 'Kick idle or team-killing players.' },
  { key: 'mp_tkpunish', value: '0', group: 'Gameplay', description: 'Punish team killers.' },
  { key: 'mp_spawnprotectiontime', value: '5', group: 'Gameplay', description: 'Seconds of spawn protection.' },
];

const CVAR_CS2 = [
  { key: 'game_type', value: '0', group: 'Game mode', description: '0 classic, 1 gun game, 2 training, 3 custom, 4 coop, 6 bots.' },
  { key: 'game_mode', value: '0', group: 'Game mode', description: 'Mode within the game type (0 casual, 1 competitive, 2 wingman, ...).' },
  { key: 'mp_roundtime_defuse', value: '1.92', group: 'Gameplay', description: 'Defuse round time in minutes.' },
  { key: 'mp_maxrounds', value: '24', group: 'Gameplay', description: 'Rounds before map change.' },
  { key: 'mp_freezetime', value: '6', group: 'Gameplay', description: 'Buy time at round start (seconds).' },
  { key: 'sv_deadtalk', value: '1', group: 'Gameplay', description: 'Dead players can talk.' },
  { key: 'sv_infinite_ammo', value: '0', group: 'Gameplay', description: 'Infinite ammo.' },
  { key: 'mp_weapons_allow_zeus', value: '1', group: 'Gameplay', description: 'Allow Zeus.' },
  { key: 'sv_hibernate_when_empty', value: '0', group: 'Network', description: 'Sleep the server when nobody is connected.' },
];

function cvarsForGame(game) {
  const out = [...CVAR_COMMON];
  if (game.family === 'goldsrc') out.push(...CVAR_GOLDSRC, ...CVAR_CS);
  if (game.family === 'source') out.push(...CVAR_SOURCE, ...CVAR_CS);
  if (game.family === 'source2' || game.id === 'cs2') out.push(...CVAR_SOURCE, ...CVAR_CS, ...CVAR_CS2);
  const seen = new Set();
  return out.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
}

module.exports = {
  GAMES,
  getGame,
  listGames,
  resolveGame,
  installPaths,
  buildLaunchArgs,
  cvarsForGame,
};
