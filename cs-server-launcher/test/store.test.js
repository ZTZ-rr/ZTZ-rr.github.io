'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const { ProfileStore } = require('../lib/store');

async function tempStore() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-store-'));
  const store = new ProfileStore(path.join(dir, 'profiles.json'));
  await store.load();
  return { dir, store };
}

test('create, update and delete a profile', async () => {
  const { dir, store } = await tempStore();
  try {
    const profile = await store.create({ name: 'My Dust2', gameId: 'css', installRoot: path.join(dir, 'servers') });
    assert.match(profile.id, /^srv_/);
    assert.ok(profile.installDir.startsWith(path.join(dir, 'servers')));
    assert.equal(profile.settings.port, 27015);

    const updated = await store.update(profile.id, {
      name: 'Renamed',
      settings: { port: '99999', maxPlayers: '999', map: 'de_mirage', svLan: false },
    });
    assert.equal(updated.name, 'Renamed');
    assert.equal(updated.settings.port, 65535);
    assert.equal(updated.settings.maxPlayers, 64);
    assert.equal(updated.settings.map, 'de_mirage');
    assert.equal(updated.settings.svLan, false);

    await store.remove(profile.id);
    assert.equal(store.get(profile.id), null);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('rejects an unknown game', async () => {
  const { dir, store } = await tempStore();
  try {
    await assert.rejects(() => store.create({ name: 'x', gameId: 'nope', installRoot: dir }), /unknown game/i);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('sanitizes cvars and map names', async () => {
  const { dir, store } = await tempStore();
  try {
    const profile = await store.create({ name: 'x', gameId: 'cs2', installRoot: dir });
    const updated = await store.update(profile.id, {
      settings: { map: 'de_dust2; quit' },
      cvars: [{ key: 'mp_free;zetime', value: '5\nquit' }, { key: '', value: 'nope' }],
    });
    assert.equal(updated.settings.map, 'de_dust2');
    assert.deepEqual(updated.cvars, [{ key: 'mp_freezetime', value: '5 quit' }]);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
