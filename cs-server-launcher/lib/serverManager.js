'use strict';

const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const dgram = require('dgram');
const net = require('net');
const { exists, ensureDir, sleep } = require('./util');
const { buildLaunchArgs, installPaths } = require('./games');

const MAX_LOG_LINES = 4000;

function isUdpPortFree(port) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', () => {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      resolve(false);
    });
    socket.bind({ port, address: '0.0.0.0', exclusive: true }, () => {
      socket.close(() => resolve(true));
    });
  });
}

function isTcpPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen({ port, host: '0.0.0.0', exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

async function checkPorts(port, family) {
  const busy = [];
  if (!(await isUdpPortFree(port))) busy.push(`UDP ${port}`);
  if (family !== 'goldsrc' && !(await isTcpPortFree(port))) busy.push(`TCP ${port}`);
  return busy;
}

function pipeLines(stream, onLine) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);
      onLine(line);
    }
    if (buffer.length > 64 * 1024) {
      onLine(buffer);
      buffer = '';
    }
  });
  stream.on('end', () => {
    if (buffer) onLine(buffer);
    buffer = '';
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

class ServerManager extends EventEmitter {
  constructor({ logsDir, spawnImpl = spawn }) {
    super();
    this.logsDir = logsDir;
    this.spawnImpl = spawnImpl;
    this.instances = new Map();
  }

  get(id) {
    return this.instances.get(id) || null;
  }

  isRunning(id) {
    const instance = this.get(id);
    return Boolean(instance && instance.child && instance.status === 'running');
  }

  status(id) {
    const instance = this.get(id);
    if (!instance) {
      return { running: false, status: 'stopped', lastSeq: 0 };
    }
    return {
      running: instance.status === 'running',
      status: instance.status,
      instanceId: instance.instanceId,
      pid: instance.pid,
      port: instance.port,
      startedAt: instance.startedAt,
      stoppedAt: instance.stoppedAt || null,
      exitCode: instance.exitCode,
      profileName: instance.profileName,
      lastSeq: instance.lastSeq,
    };
  }

  logs(id, since = 0) {
    const instance = this.get(id);
    if (!instance) return { lines: [], lastSeq: 0, instanceId: null };
    return {
      lines: instance.logs.filter((entry) => entry.seq > since),
      lastSeq: instance.lastSeq,
      instanceId: instance.instanceId,
    };
  }

  _push(instance, text, source = 'server') {
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/\r$/, '');
      if (!line.trim()) continue;
      if (instance.recent.has(line) && Date.now() - instance.recent.get(line) < 3000) continue;
      instance.recent.set(line, Date.now());
      if (instance.recent.size > 500) {
        const cutoff = Date.now() - 5000;
        for (const [key, ts] of instance.recent) if (ts < cutoff) instance.recent.delete(key);
      }
      const entry = { seq: ++instance.lastSeq, instanceId: instance.instanceId, line, source, ts: Date.now() };
      instance.logs.push(entry);
      if (instance.logs.length > MAX_LOG_LINES) instance.logs.splice(0, instance.logs.length - MAX_LOG_LINES);
      if (instance.logStream) instance.logStream.write(`[${new Date(entry.ts).toISOString()}] ${line}\n`);
      this.emit('log', { profileId: instance.profileId, ...entry });
    }
  }

  _emitStatus(instance) {
    this.emit('status', { profileId: instance.profileId, ...this.status(instance.profileId) });
  }

  async _tailLogFile(instance) {
    if (instance.tailBusy || (!instance.handledExit && instance.status !== 'running')) return;
    instance.tailBusy = true;
    try {
      let stat;
      try {
        stat = await fsp.stat(instance.tailFile);
      } catch {
        return;
      }
      if (!stat.isFile()) return;
      if (stat.size < instance.tailOffset) {
        instance.tailOffset = 0;
        instance.tailPartial = '';
      }
      if (stat.size === instance.tailOffset) return;
      const start = instance.tailOffset;
      const length = Math.min(stat.size - start, 512 * 1024);
      const handle = await fsp.open(instance.tailFile, 'r');
      try {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, start);
        instance.tailOffset = start + bytesRead;
        const text = instance.tailPartial + buffer.toString('utf8', 0, bytesRead);
        const parts = text.split(/\r?\n/);
        instance.tailPartial = parts.pop() || '';
        for (const line of parts) this._push(instance, line, 'condebug');
      } finally {
        await handle.close();
      }
    } catch {
      /* log tailing is best effort */
    } finally {
      instance.tailBusy = false;
    }
  }

  async start(profile, game) {
    if (this.isRunning(profile.id)) throw Object.assign(new Error('This server is already running'), { statusCode: 409 });
    const paths = installPaths(game, profile);
    if (!(await exists(paths.exePath))) {
      throw Object.assign(
        new Error(`Server files are not installed yet (missing ${paths.exePath}). Click Install / Update first.`),
        { statusCode: 400 }
      );
    }
    const port = Number(profile.settings.port);
    for (const instance of this.instances.values()) {
      if (instance.status === 'running' && instance.port === port) {
        throw Object.assign(new Error(`Port ${port} is already used by "${instance.profileName}" in this launcher`), { statusCode: 409 });
      }
    }
    const busy = await checkPorts(port, game.family);
    if (busy.length) {
      throw Object.assign(
        new Error(`Port ${port} is already in use (${busy.join(', ')}). Stop the other program or pick another port.`),
        { statusCode: 409 }
      );
    }

    const args = buildLaunchArgs(game, profile);
    await ensureDir(this.logsDir);
    const child = this.spawnImpl(paths.exePath, args, {
      cwd: paths.installDir,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const instance = {
      profileId: profile.id,
      profileName: profile.name,
      instanceId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      port,
      child,
      pid: child.pid,
      status: 'starting',
      startedAt: Date.now(),
      stoppedAt: null,
      exitCode: null,
      logs: [],
      lastSeq: 0,
      recent: new Map(),
      logStream: null,
      tailTimer: null,
      tailFile: paths.consoleLog,
      tailOffset: 0,
      tailPartial: '',
      tailBusy: false,
      stopping: false,
      handledExit: false,
    };
    this.instances.set(profile.id, instance);

    instance.logStream = fs.createWriteStream(path.join(this.logsDir, `${profile.id}.log`), { flags: 'a' });

    pipeLines(child.stdout, (line) => this._push(instance, line, 'stdout'));
    pipeLines(child.stderr, (line) => this._push(instance, line, 'stderr'));
    child.stdin.on('error', () => {});
    child.on('exit', (code, signal) => this._handleExit(instance, code, signal));

    await new Promise((resolve, reject) => {
      const onSpawn = () => {
        child.off('error', onError);
        resolve();
      };
      const onError = (err) => {
        child.off('spawn', onSpawn);
        reject(err);
      };
      child.once('spawn', onSpawn);
      child.once('error', onError);
    }).catch((err) => {
      instance.status = 'stopped';
      instance.handledExit = true;
      if (instance.logStream) {
        instance.logStream.end();
        instance.logStream = null;
      }
      this.instances.delete(profile.id);
      throw new Error(`Could not start ${paths.exePath}: ${err.message}`);
    });

    instance.status = 'running';
    this._push(instance, `Started "${profile.name}" (${game.shortName}) on port ${port}, pid ${child.pid}`, 'launcher');
    this._push(instance, `> ${paths.exePath} ${args.join(' ')}`, 'launcher');

    // Follow the -condebug log file too. Start at the end so old runs are ignored.
    try {
      const stat = await fsp.stat(paths.consoleLog);
      instance.tailOffset = stat.size;
    } catch {
      instance.tailOffset = 0;
    }
    instance.tailTimer = setInterval(() => this._tailLogFile(instance), 1000);
    if (instance.tailTimer.unref) instance.tailTimer.unref();

    this._emitStatus(instance);
    return this.status(profile.id);
  }

  _handleExit(instance, code, signal) {
    if (instance.handledExit) return;
    if (this.instances.get(instance.profileId) !== instance) return;
    instance.handledExit = true;
    instance.status = 'stopped';
    instance.exitCode = code;
    instance.stoppedAt = Date.now();
    if (instance.tailTimer) clearInterval(instance.tailTimer);
    instance.tailTimer = null;
    // Grab any final lines from the log file before closing up.
    this._tailLogFile(instance)
      .catch(() => {})
      .finally(() => {
        this._push(instance, `Server stopped (exit code ${code}${signal ? `, signal ${signal}` : ''})`, 'launcher');
        if (instance.logStream) instance.logStream.end();
        instance.logStream = null;
        this._emitStatus(instance);
      });
  }

  sendConsole(id, command) {
    const instance = this.get(id);
    if (!instance || !instance.child || instance.status !== 'running') {
      throw Object.assign(new Error('Server is not running'), { statusCode: 409 });
    }
    instance.child.stdin.write(String(command).replace(/[\r\n]+/g, ' ') + '\n');
    this._push(instance, `] ${command}`, 'input');
    return true;
  }

  async stop(id, timeoutMs = 10000) {
    const instance = this.get(id);
    if (!instance || !instance.child) return false;
    instance.stopping = true;
    try {
      instance.child.stdin.write('quit\n');
    } catch {
      /* already gone */
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && instance.status === 'running') await sleep(200);
    if (instance.status === 'running') await this.kill(id);
    return true;
  }

  async kill(id) {
    const instance = this.get(id);
    if (!instance || !instance.child) return false;
    killTree(instance.child);
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && instance.status !== 'stopped') await sleep(150);
    return true;
  }

  async shutdownAll() {
    const ids = [...this.instances.keys()];
    await Promise.allSettled(ids.map((id) => this.kill(id)));
  }
}

module.exports = { ServerManager, checkPorts, isUdpPortFree, isTcpPortFree };
