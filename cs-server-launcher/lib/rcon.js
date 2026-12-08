'use strict';

const net = require('net');
const dgram = require('dgram');

const SERVERDATA_AUTH = 3;
const SERVERDATA_AUTH_RESPONSE = 2;
const SERVERDATA_EXECCOMMAND = 2;
const SERVERDATA_RESPONSE_VALUE = 0;

function encodePacket(id, type, body) {
  const bodyBuf = Buffer.from(String(body ?? ''), 'utf8');
  const size = 4 + 4 + bodyBuf.length + 2;
  const buf = Buffer.alloc(4 + size);
  buf.writeInt32LE(size, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  return buf;
}

function decodePackets(buffer) {
  const packets = [];
  let offset = 0;
  while (buffer.length - offset >= 4) {
    const size = buffer.readInt32LE(offset);
    if (size < 10 || size > 1024 * 1024) break;
    if (buffer.length - offset - 4 < size) break;
    const id = buffer.readInt32LE(offset + 4);
    const type = buffer.readInt32LE(offset + 8);
    const body = buffer.toString('utf8', offset + 12, offset + 4 + size - 2);
    packets.push({ id, type, body });
    offset += 4 + size;
  }
  return { packets, rest: buffer.subarray(offset) };
}

class SourceRcon {
  constructor({ host = '127.0.0.1', port, password, timeout = 5000, idleTimeout = 500 }) {
    this.host = host;
    this.port = port;
    this.password = password;
    this.timeout = timeout;
    this.idleTimeout = idleTimeout;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.closed = false;
    this._wake = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const socket = net.createConnection({ host: this.host, port: this.port });
      this.socket = socket;
      socket.setNoDelay(true);
      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (this._wake) this._wake();
      });
      socket.on('close', () => {
        this.closed = true;
        if (this._wake) this._wake();
      });
      socket.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
      socket.once('connect', () => {
        this._auth()
          .then(() => {
            if (!settled) {
              settled = true;
              resolve(this);
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              socket.destroy();
              reject(err);
            }
          });
      });
    });
  }

  _readPacket(timeoutMs = this.timeout) {
    return new Promise((resolve, reject) => {
      let done = false;
      let timer = null;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (this._wake === wake) this._wake = null;
        fn(value);
      };
      const tryParse = () => {
        if (this.buffer.length < 4) return false;
        const size = this.buffer.readInt32LE(0);
        if (size < 10 || size > 1024 * 1024 || this.buffer.length < 4 + size) return false;
        const packetBuf = this.buffer.subarray(0, 4 + size);
        this.buffer = this.buffer.subarray(4 + size);
        finish(resolve, {
          id: packetBuf.readInt32LE(4),
          type: packetBuf.readInt32LE(8),
          body: packetBuf.toString('utf8', 12, 4 + size - 2),
        });
        return true;
      };
      const wake = () => tryParse();
      timer = setTimeout(() => finish(reject, new Error('RCON response timed out')), timeoutMs);
      this._wake = wake;
      if (tryParse()) return;
      if (this.closed) finish(reject, new Error('RCON connection closed'));
    });
  }

  async _auth() {
    const id = this.nextId++;
    this.socket.write(encodePacket(id, SERVERDATA_AUTH, this.password));
    let packet = await this._readPacket();
    // Valve servers may send an empty SERVERDATA_RESPONSE_VALUE first.
    if (packet.type === SERVERDATA_RESPONSE_VALUE) packet = await this._readPacket();
    if (packet.type !== SERVERDATA_AUTH_RESPONSE) {
      throw new Error('Unexpected RCON authentication response');
    }
    if (packet.id === -1) {
      throw new Error('RCON authentication failed - check the rcon_password');
    }
  }

  async execute(command) {
    if (!this.socket || this.closed) throw new Error('RCON is not connected');
    const id = this.nextId++;
    this.socket.write(encodePacket(id, SERVERDATA_EXECCOMMAND, command));
    const parts = [];
    for (;;) {
      let packet;
      try {
        packet = await this._readPacket(parts.length ? this.idleTimeout : this.timeout);
      } catch (err) {
        if (parts.length) break;
        throw err;
      }
      if (packet.id !== id || packet.type !== SERVERDATA_RESPONSE_VALUE) continue;
      if (packet.body === '') {
        if (parts.length === 0) return '';
        break;
      }
      parts.push(packet.body);
    }
    return parts.join('');
  }

  close() {
    this.closed = true;
    if (this.socket) this.socket.destroy();
    this.socket = null;
  }
}

async function sourceRconCommand({ host = '127.0.0.1', port, password, command, timeout = 5000 }) {
  const conn = new SourceRcon({ host, port, password, timeout });
  await conn.connect();
  try {
    return await conn.execute(command);
  } finally {
    conn.close();
  }
}

function escapeRconArg(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * GoldSrc / HLDS RCON: UDP with a challenge handshake.
 *   challenge rcon  ->  challenge rcon <n>
 *   rcon <n> "<password>" <command>
 */
function goldSrcRconCommand({ host = '127.0.0.1', port, password, command, timeout = 5000 }) {
  if (!password) return Promise.reject(new Error('RCON password is required'));
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    let challenge = null;
    let sent = false;
    let output = '';
    let finished = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        /* already closed */
      }
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(output);
    };
    const fail = (err) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(err);
    };
    const arm = (ms) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (sent) finish();
        else fail(new Error('GoldSrc RCON timed out - is the server running?'));
      }, ms);
    };
    const send = (text) => {
      const payload = Buffer.concat([
        Buffer.from([0xff, 0xff, 0xff, 0xff]),
        Buffer.from(text, 'binary'),
        Buffer.from([0]),
      ]);
      socket.send(payload, port, host, (err) => {
        if (err) fail(err);
      });
    };

    socket.on('error', fail);
    socket.on('message', (msg) => {
      let text = msg.toString('binary');
      if (!text.startsWith('\xff\xff\xff\xff')) return;
      text = text.slice(4);
      if (!challenge) {
        const match = text.match(/challenge rcon\s*(\d+)/i);
        if (!match) {
          fail(new Error(`Unexpected GoldSrc challenge response: ${text.slice(0, 80)}`));
          return;
        }
        challenge = match[1];
        send(`rcon ${challenge} "${escapeRconArg(password)}" ${command}`);
        sent = true;
        arm(timeout);
        return;
      }
      if (text.startsWith('l')) text = text.slice(1);
      output += text;
      arm(350);
    });

    arm(timeout);
    send('challenge rcon\n');
  });
}

module.exports = {
  SERVERDATA_AUTH,
  SERVERDATA_AUTH_RESPONSE,
  SERVERDATA_EXECCOMMAND,
  SERVERDATA_RESPONSE_VALUE,
  encodePacket,
  decodePackets,
  SourceRcon,
  sourceRconCommand,
  goldSrcRconCommand,
};
