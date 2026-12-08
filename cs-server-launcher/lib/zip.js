'use strict';

const fsp = require('fs').promises;
const path = require('path');
const zlib = require('zlib');

/**
 * Minimal, dependency-free zip extractor.
 * Validates entry names before writing anything, so a malicious archive
 * cannot escape the target directory (zip-slip).
 */

function readZipEntries(buffer) {
  const min = Math.max(0, buffer.length - 65557);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip file (end of central directory not found)');
  const count = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  let offset = centralOffset;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Corrupt zip central directory');
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function safeEntryName(name) {
  const normalized = String(name || '').replace(/\\/g, '/');
  if (!normalized) return null;
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Unsafe zip entry (absolute path): ${name}`);
  }
  const parts = normalized.split('/').filter((part) => part && part !== '.');
  if (parts.some((part) => part === '..')) {
    throw new Error(`Unsafe zip entry (path traversal): ${name}`);
  }
  if (!parts.length) return null;
  return { isDir: normalized.endsWith('/'), rel: parts.join('/') };
}

async function extractZip(zipPath, targetDir) {
  const buffer = await fsp.readFile(zipPath);
  const entries = readZipEntries(buffer);
  // Validate everything before writing a single file.
  const planned = entries.map((entry) => ({ ...entry, safe: safeEntryName(entry.name) })).filter((entry) => entry.safe);
  let files = 0;
  for (const entry of planned) {
    const destination = path.join(targetDir, ...entry.safe.rel.split('/'));
    if (entry.safe.isDir) {
      await fsp.mkdir(destination, { recursive: true });
      continue;
    }
    const local = entry.localOffset;
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) {
      throw new Error(`Corrupt zip entry: ${entry.name}`);
    }
    const nameLength = buffer.readUInt16LE(local + 26);
    const extraLength = buffer.readUInt16LE(local + 28);
    const dataStart = local + 30 + nameLength + extraLength;
    const raw = buffer.subarray(dataStart, dataStart + entry.compressedSize);
    let data;
    if (entry.method === 0) data = raw;
    else if (entry.method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error(`Unsupported zip compression method ${entry.method} for ${entry.name}`);
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, data);
    files++;
  }
  return { files };
}

module.exports = { extractZip, readZipEntries, safeEntryName };
