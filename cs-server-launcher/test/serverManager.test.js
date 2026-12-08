'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const { ServerManager } = require('../lib/serverManager');
const { getGame, installPaths } = require('../lib/games');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.pid = 4242;
    this.exitCode = null;
    this.written = [];
    this.stdin = {
      write: (value) => {
        this.written.push(value);
        if (value.trim() === 'quit') setTimeout(() => this.exit(0), 20);
      },
      on: () => {},
    };
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
  }

  exit(code) {
    if (this.exitCode !== null) return;
    this.exitCode = code;
    this.emit('exit', code, null);
  }

  kill() {
    this.exit(1);
  }
}

test('ServerManager starts, captures logs, tails condebug and stops', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-mgr-'));
  const profile = {
    id: 'srv_x',
    name: 'Fake server',
    gameId: 'css',
    installDir: path.join(dir, 'server'),
    settings: { port: 0, map: 'de_dust2', maxPlayers: 16, tickrate: 0, extraArgs: '', gslToken: '', workshopCollection: '' },
    cvars: [],
    extraConfig: '',
  };
  const game = getGame('css');
  const paths = installPaths(game, profile);
  await fsp.mkdir(path.dirname(paths.exePath), { recursive: true });
  await fsp.writeFile(paths.exePath, 'fake executable');
  await fsp.mkdir(path.dirname(paths.consoleLog), { recursive: true });
  await fsp.writeFile(paths.consoleLog, 'line from an old run\n');

  const fake = new FakeChild();
  const manager = new ServerManager({
    logsDir: path.join(dir, 'logs'),
    spawnImpl: () => {
      setImmediate(() => fake.emit('spawn'));
      return fake;
    },
  });
  try {
    const status = await manager.start(profile, game);
    assert.equal(status.status, 'running');
    assert.equal(manager.isRunning(profile.id), true);

    fake.stdout.write('hello from stdout\n');
    await fsp.appendFile(paths.consoleLog, 'hello from condebug\n');
    await sleep(1300);

    const logs = manager.logs(profile.id, 0);
    assert.ok(logs.lines.some((entry) => entry.line.includes('hello from stdout')));
    assert.ok(logs.lines.some((entry) => entry.line.includes('hello from condebug')));
    assert.ok(!logs.lines.some((entry) => entry.line.includes('old run')));

    await manager.stop(profile.id);
    await sleep(150);
    assert.equal(manager.status(profile.id).status, 'stopped');
    assert.ok(fake.written.some((value) => value.trim() === 'quit'));
  } finally {
    await manager.shutdownAll();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
