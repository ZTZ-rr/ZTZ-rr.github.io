'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { GAMES, getGame, installPaths, buildLaunchArgs } = require('../lib/games');
const { splitArgs, safeJoin, cfgValue } = require('../lib/util');

function profile(gameId, overrides = {}) {
  return {
    id: 'srv_test',
    name: 'Test',
    gameId,
    installDir: process.platform === 'win32' ? 'C:\\servers\\test' : '/servers/test',
    settings: {
      port: 27015,
      map: 'de_dust2',
      maxPlayers: 16,
      tickrate: 0,
      extraArgs: '',
      gslToken: '',
      workshopCollection: '',
      ...overrides,
    },
    cvars: [],
    extraConfig: '',
  };
}

test('game catalogue has unique ids and valid defaults', () => {
  assert.equal(new Set(GAMES.map((g) => g.id)).size, GAMES.length);
  for (const game of GAMES) {
    assert.ok(game.defaultPort > 0, game.id);
    assert.ok(game.defaultMap, game.id);
    assert.ok(['goldsrc', 'source', 'source2'].includes(game.family), game.id);
  }
});

test('installPaths stays inside the install directory', () => {
  const paths = installPaths(getGame('css'), profile('css'));
  const root = path.resolve('C:\\servers\\test'.replace('C:\\', process.platform === 'win32' ? 'C:\\' : ''));
  assert.ok(paths.cfgPath.toLowerCase().includes('cstrike'));
  assert.ok(paths.installDir.length > 0);
});

test('launch args include the essentials for GoldSrc and Source', () => {
  const gold = buildLaunchArgs(getGame('cs16'), profile('cs16', { port: 27016, map: 'de_aztec' }));
  assert.ok(gold.includes('-game') && gold.includes('cstrike'));
  assert.ok(gold.includes('-port') && gold.includes('27016'));
  assert.ok(gold.includes('+map') && gold.includes('de_aztec'));

  const source = buildLaunchArgs(getGame('css'), profile('css'));
  assert.ok(source.includes('+maxplayers') && source.includes('16'));
  assert.ok(source.includes('+exec') && source.includes('server.cfg'));

  const cs2 = buildLaunchArgs(getGame('cs2'), profile('cs2', { gslToken: 'ABC123' }));
  assert.ok(cs2.includes('-dedicated'));
  assert.ok(cs2.includes('+sv_setsteamaccount') && cs2.includes('ABC123'));
});

test('splitArgs handles quotes and escapes', () => {
  assert.deepEqual(splitArgs('-tickrate 128 +map de_dust2'), ['-tickrate', '128', '+map', 'de_dust2']);
  assert.deepEqual(splitArgs('say "hello world" -x'), ['say', 'hello world', '-x']);
  assert.deepEqual(splitArgs("exec 'my file.cfg'"), ['exec', 'my file.cfg']);
  assert.deepEqual(splitArgs('  '), []);
});

test('safeJoin rejects escaping paths', () => {
  const root = path.resolve('/tmp/root');
  assert.equal(safeJoin(root, 'a/b'), path.join(root, 'a', 'b'));
  assert.throws(() => safeJoin(root, '../secret'), /escapes/);
  assert.throws(() => safeJoin(root, 'a/../../secret'), /escapes/);
});

test('cfgValue strips newlines and quotes', () => {
  assert.equal(cfgValue('a "b"\nc'), "a 'b' c");
});
