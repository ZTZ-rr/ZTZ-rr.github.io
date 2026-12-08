'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { extractZip } = require('../lib/zip');

/** Tiny zip writer for tests (store + deflate, no CRC needed by the extractor). */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data);
    const method = entry.deflate ? 8 : 0;
    const data = entry.deflate ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

test('extractZip extracts stored and deflated entries', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-zip-'));
  try {
    const zip = path.join(dir, 'addon.zip');
    await fsp.writeFile(zip, buildZip([
      { name: 'addons/sourcemod/configs/admins.cfg', data: 'Admins\n{\n}\n' },
      { name: 'addons/sourcemod/plugins/test.smx', data: Buffer.from([1, 2, 3, 4]), deflate: true },
      { name: 'readme.txt', data: 'hello', deflate: true },
    ]));
    const target = path.join(dir, 'out');
    const result = await extractZip(zip, target);
    assert.equal(result.files, 3);
    assert.equal(await fsp.readFile(path.join(target, 'addons/sourcemod/configs/admins.cfg'), 'utf8'), 'Admins\n{\n}\n');
    assert.deepEqual([...await fsp.readFile(path.join(target, 'addons/sourcemod/plugins/test.smx'))], [1, 2, 3, 4]);
    assert.equal(await fsp.readFile(path.join(target, 'readme.txt'), 'utf8'), 'hello');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('extractZip refuses path traversal entries', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-zip-'));
  try {
    const zip = path.join(dir, 'evil.zip');
    await fsp.writeFile(zip, buildZip([
      { name: 'ok.txt', data: 'fine' },
      { name: '../escaped.txt', data: 'nope' },
    ]));
    const target = path.join(dir, 'out');
    await assert.rejects(() => extractZip(zip, target), /path traversal/i);
    await assert.rejects(() => fsp.access(path.join(dir, 'escaped.txt')));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('extractZip refuses absolute entries', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'csl-zip-'));
  try {
    const zip = path.join(dir, 'evil.zip');
    await fsp.writeFile(zip, buildZip([{ name: 'C:/windows/evil.txt', data: 'nope' }]));
    await assert.rejects(() => extractZip(zip, path.join(dir, 'out')), /absolute path/i);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
