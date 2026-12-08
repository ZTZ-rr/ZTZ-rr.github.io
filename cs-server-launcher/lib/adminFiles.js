'use strict';

/**
 * Readers/writers for the admin files used by SourceMod (admins.cfg) and
 * AMX Mod X (users.ini), plus engine ban files.
 */

function tokenizeKV(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i++;
      let value = '';
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length) {
          value += text[i + 1];
          i += 2;
        } else {
          value += text[i++];
        }
      }
      i++;
      tokens.push({ value, quoted: true, start, end: i });
      continue;
    }
    if (ch === '{' || ch === '}') {
      tokens.push({ value: ch, quoted: false, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const start = i;
    while (i < text.length && !/[\s{}"]/.test(text[i])) i++;
    tokens.push({ value: text.slice(start, i), quoted: false, start, end: i });
  }
  return tokens;
}

function findBlock(tokens, blockName) {
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i].value.toLowerCase() !== blockName.toLowerCase() || tokens[i + 1].value !== '{') continue;
    let depth = 0;
    for (let j = i + 1; j < tokens.length; j++) {
      if (tokens[j].value === '{') depth++;
      if (tokens[j].value === '}') {
        depth--;
        if (depth === 0) return { open: i + 1, close: j, start: tokens[i].start, end: tokens[j].end };
      }
    }
  }
  return null;
}

function parseSourceModAdmins(text) {
  const tokens = tokenizeKV(text);
  const block = findBlock(tokens, 'Admins');
  if (!block) return [];
  const entries = [];
  let i = block.open + 1;
  while (i < block.close) {
    const nameToken = tokens[i];
    if (!nameToken || nameToken.value === '}') break;
    if (tokens[i + 1]?.value !== '{') {
      i++;
      continue;
    }
    const entry = { name: nameToken.value, auth: '', identity: '', password: '', group: '', flags: '', immunity: '', extra: {} };
    let j = i + 2;
    while (j < tokens.length && tokens[j].value !== '}') {
      const key = tokens[j].value;
      const value = tokens[j + 1]?.value ?? '';
      if (['auth', 'identity', 'password', 'group', 'flags', 'immunity'].includes(key)) entry[key] = value;
      else entry.extra[key] = value;
      j += 2;
    }
    entries.push(entry);
    i = j + 1;
  }
  return entries;
}

function sanitizeKV(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
}

function serializeAdminEntry(entry) {
  const lines = [`\t"${sanitizeKV(entry.name) || 'admin'}"`, '\t{'];
  const props = [
    ['auth', entry.auth || (String(entry.identity).startsWith('STEAM') ? 'steam' : 'name')],
    ['identity', entry.identity],
    ['password', entry.password],
    ['group', entry.group],
    ['flags', entry.flags],
    ['immunity', entry.immunity],
  ];
  for (const [key, value] of props) {
    if (value !== undefined && value !== null && String(value) !== '') lines.push(`\t\t"${key}"\t\t"${sanitizeKV(value)}"`);
  }
  for (const [key, value] of Object.entries(entry.extra || {})) {
    if (['auth', 'identity', 'password', 'group', 'flags', 'immunity'].includes(key)) continue;
    lines.push(`\t\t"${sanitizeKV(key)}"\t\t"${sanitizeKV(value)}"`);
  }
  lines.push('\t}');
  return lines.join('\n');
}

function serializeSourceModAdmins(text, entries) {
  const tokens = tokenizeKV(text);
  const block = findBlock(tokens, 'Admins');
  const body = ['Admins', '{', ...entries.map(serializeAdminEntry), '}'].join('\n');
  if (!block) {
    const base = String(text || '').trimEnd();
    return `${base}${base ? '\n\n' : ''}${body}\n`;
  }
  return text.slice(0, block.start) + body + text.slice(block.end);
}

const SOURCEMOD_ADMINS_TEMPLATE = `// Admins file - managed by CS Server Launcher
// auth can be steam, name or ip; identity is the SteamID / name / IP.
Admins
{
}
`;

function parseQuotedFields(line) {
  const fields = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let match;
  while ((match = re.exec(line))) fields.push(match[1].replace(/\\(.)/g, '$1'));
  if (fields.length === 0) return line.trim().split(/\s+/).filter(Boolean);
  return fields;
}

function parseAmxxUsers(text) {
  const entries = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('//')) continue;
    const fields = parseQuotedFields(trimmed);
    if (fields.length < 4) continue;
    entries.push({ identity: fields[0], password: fields[1], access: fields[2], account: fields[3] });
  }
  return entries;
}

function serializeAmxxUsers(text, entries) {
  const comments = String(text || '')
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      return !t || t.startsWith(';') || t.startsWith('//');
    });
  const lines = entries.map(
    (e) =>
      `"${sanitizeKV(e.identity)}" "${sanitizeKV(e.password)}" "${sanitizeKV(e.access)}" "${sanitizeKV(e.account)}"`
  );
  return [...comments, ...lines].join('\n') + '\n';
}

const AMXX_USERS_TEMPLATE = `; Admin accounts - managed by CS Server Launcher
; Format: <name|ip|steamid> <password> <access flags> <account flags>
; Account flags: c = steamid, d = ip, e = no password check
; Access flags: a immunity, b reservation, c kick, d ban, e slay, f map, g cvar, h cfg,
; i chat, j vote, k password, l rcon, m plugins, n status, o settings, p help, q who, u menu
`;

const FLAG_PRESETS = {
  sourcemod: [
    { id: 'root', label: 'Full admin (root)', flags: 'z' },
    { id: 'moderator', label: 'Moderator (kick/ban/map)', flags: 'bcdfgjk' },
    { id: 'custom', label: 'Custom flags', flags: '' },
  ],
  amxx: [
    { id: 'root', label: 'Full admin', flags: 'abcdefghijklmnopqrstu' },
    { id: 'moderator', label: 'Moderator (kick/ban/map)', flags: 'cdefju' },
    { id: 'custom', label: 'Custom flags', flags: '' },
  ],
};

function parseBanFile(text) {
  const entries = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, index) => {
    const match = line.match(/^\s*ban(id|ip)\s+(\d+)\s+(\S+)/i);
    if (!match) return;
    entries.push({
      line: index + 1,
      kind: match[1].toLowerCase() === 'ip' ? 'ip' : 'steamid',
      minutes: Number(match[2]),
      identity: match[3],
      raw: line.trim(),
    });
  });
  return entries;
}

function removeBansFromText(text, identities) {
  const set = new Set(identities.map((i) => String(i).trim().toLowerCase()));
  return String(text)
    .split(/\r?\n/)
    .filter((line) => {
      const match = line.match(/^\s*ban(id|ip)\s+\d+\s+(\S+)/i);
      if (!match) return true;
      return !set.has(match[2].toLowerCase());
    })
    .join('\n');
}

module.exports = {
  tokenizeKV,
  parseSourceModAdmins,
  serializeSourceModAdmins,
  SOURCEMOD_ADMINS_TEMPLATE,
  parseAmxxUsers,
  serializeAmxxUsers,
  AMXX_USERS_TEMPLATE,
  FLAG_PRESETS,
  parseBanFile,
  removeBansFromText,
};
