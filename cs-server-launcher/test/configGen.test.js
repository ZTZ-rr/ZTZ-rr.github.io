'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const { buildServerCfg, buildMapcycle, readRconPasswordFromCfg } = require('../lib/configGen');
const { getGame } = require('../lib/games');

function profile(overrides = {}) {
  return {
    id: 'srv_test',
    name: 'Test server',
    gameId: 'css',
    installDir: 'C:/servers/test',
    settings: {
      hostname: 'My "Server"\nquit',
      rconPassword: 'secret',
      serverPassword: '',
      svLan: false,
      region: 0,
      motd: '',
      ...overrides,
    },
    cvars: [{ key: 'mp_timelimit', value: '30' }],
    extraConfig: 'sv_cheats 0',
  };
}

test('buildServerCfg includes basic settings and escapes dangerous values', () => {
  const cfg = buildServerCfg(profile(), getGame('css'));
  assert.match(cfg, /hostname "My 'Server' quit"/);
  assert.doesNotMatch(cfg, /\nquit/);
  assert.match(cfg, /rcon_password "secret"/);
  assert.match(cfg, /sv_lan 0/);
  assert.match(cfg, /mp_timelimit "30"/);
  assert.match(cfg, /sv_cheats 0/);
});

test('buildServerCfg sets sv_lan for LAN mode and password', () => {
  const cfg = buildServerCfg(profile({ svLan: true, serverPassword: 'friends' }), getGame('cs16'));
  assert.match(cfg, /sv_lan 1/);
  assert.match(cfg, /sv_password "friends"/);
  assert.match(cfg, /sv_allowdownload/);
});

test('buildMapcycle dedupes and ignores empty entries', () => {
  assert.equal(buildMapcycle(['de_dust2', ' de_inferno ', '', 'de_dust2']), 'de_dust2\nde_inferno\n');
});

test('readRconPasswordFromCfg reads a quoted rcon_password', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-cfg-'));
  const file = path.join(dir, 'server.cfg');
  await fsp.writeFile(file, 'hostname "x"\nrcon_password "hunter2"\nsv_lan 0\n');
  assert.equal(await readRconPasswordFromCfg(file), 'hunter2');
  await fsp.rm(dir, { recursive: true, force: true });
});
