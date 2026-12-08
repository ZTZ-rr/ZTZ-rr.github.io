'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const dgram = require('dgram');

const {
  encodePacket,
  decodePackets,
  SourceRcon,
  goldSrcRconCommand,
} = require('../lib/rcon');

test('Source RCON packet encode/decode round trip', () => {
  const buf = Buffer.concat([
    encodePacket(7, 2, 'status'),
    encodePacket(8, 0, 'hello'),
  ]);
  const { packets, rest } = decodePackets(buf);
  assert.equal(rest.length, 0);
  assert.deepEqual(packets.map((p) => ({ id: p.id, type: p.type, body: p.body })), [
    { id: 7, type: 2, body: 'status' },
    { id: 8, type: 0, body: 'hello' },
  ]);
});

test('decodePackets keeps incomplete trailing data', () => {
  const full = encodePacket(1, 0, 'abc');
  const { packets, rest } = decodePackets(full.subarray(0, full.length - 2));
  assert.equal(packets.length, 0);
  assert.equal(rest.length, full.length - 2);
});

function startMockSourceServer(password) {
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { packets, rest } = decodePackets(buffer);
      buffer = rest;
      for (const packet of packets) {
        if (packet.type === 3) {
          socket.write(encodePacket(packet.id, 0, ''));
          socket.write(encodePacket(packet.body === password ? packet.id : -1, 2, ''));
        } else if (packet.type === 2) {
          socket.write(encodePacket(packet.id, 0, 'part1 '));
          socket.write(encodePacket(packet.id, 0, 'part2'));
          socket.write(encodePacket(packet.id, 0, ''));
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

test('SourceRcon authenticates and joins multi-packet responses', async () => {
  const { server, port } = await startMockSourceServer('secret');
  try {
    const conn = new SourceRcon({ port, password: 'secret', timeout: 1000, idleTimeout: 150 });
    await conn.connect();
    const output = await conn.execute('status');
    assert.equal(output, 'part1 part2');
    conn.close();
  } finally {
    server.close();
  }
});

test('SourceRcon rejects a wrong password', async () => {
  const { server, port } = await startMockSourceServer('secret');
  try {
    const conn = new SourceRcon({ port, password: 'nope', timeout: 1000 });
    await assert.rejects(() => conn.connect(), /authentication failed/i);
  } finally {
    server.close();
  }
});

function startMockGoldSrcServer() {
  const socket = dgram.createSocket('udp4');
  socket.on('message', (msg, rinfo) => {
    const text = msg.toString('binary');
    const send = (value) => socket.send(Buffer.from(value, 'binary'), rinfo.port, rinfo.address);
    if (text.includes('challenge rcon')) {
      send('\xff\xff\xff\xffchallenge rcon 12345\n\0');
    } else if (text.includes('rcon 12345')) {
      send('\xff\xff\xff\xfflHello from GoldSrc\n\0');
    }
  });
  return new Promise((resolve) => {
    socket.bind(0, '127.0.0.1', () => resolve({ socket, port: socket.address().port }));
  });
}

test('GoldSrc RCON challenge handshake and command', async () => {
  const { socket, port } = await startMockGoldSrcServer();
  try {
    const output = await goldSrcRconCommand({ port, password: 'pw', command: 'status', timeout: 2000 });
    assert.match(output, /Hello from GoldSrc/);
  } finally {
    socket.close();
  }
});

test('GoldSrc RCON requires a password', async () => {
  await assert.rejects(() => goldSrcRconCommand({ port: 1, password: '', command: 'status' }), /password/i);
});
