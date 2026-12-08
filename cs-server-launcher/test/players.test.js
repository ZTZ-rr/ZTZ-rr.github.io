'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { parseStatus } = require('../lib/players');

test('parses Source status output', () => {
  const players = parseStatus(`
hostname: test
# 1 "Alpha" STEAM_0:1:111 00:12 60 0 active
# 2 "Beta" STEAM_0:1:222 01:00 120 0 active
`);
  assert.equal(players.length, 2);
  assert.deepEqual(players[0], {
    userId: 1, name: 'Alpha', steamId: 'STEAM_0:1:111', ping: 60, state: 'active', isBot: false,
  });
});

test('parses CS2 status output with the extra column', () => {
  const players = parseStatus('#  2    1 "Gamma" STEAM_0:0:333 00:00 10 0 active\n');
  assert.equal(players.length, 1);
  assert.equal(players[0].userId, 2);
  assert.equal(players[0].name, 'Gamma');
  assert.equal(players[0].ping, 10);
});

test('parses GoldSrc status output and flags bots', () => {
  const players = parseStatus('#  1 "Bot Kyle" BOT 0 00:12 34 0 active\n');
  assert.equal(players.length, 1);
  assert.equal(players[0].isBot, true);
  assert.equal(players[0].ping, 34);
});

test('ignores unrelated lines', () => {
  assert.deepEqual(parseStatus('players: 0\n#end\n'), []);
});
