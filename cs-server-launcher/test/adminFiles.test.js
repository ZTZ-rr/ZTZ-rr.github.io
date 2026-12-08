'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  parseSourceModAdmins,
  serializeSourceModAdmins,
  parseAmxxUsers,
  serializeAmxxUsers,
  parseBanFile,
  removeBansFromText,
} = require('../lib/adminFiles');

const SM = `// header comment
Admins
{
	"Bob"
	{
		"auth"		"steam"
		"identity"	"STEAM_0:1:1"
		"flags"		"z"
	}

	"Alice"
	{
		"auth"		"steam"
		"identity"	"STEAM_0:1:2"
		"flags"		"bcdef"
		"immunity"	"10"
	}
}

// trailing section
Groups
{
	"Full Admins"
	{
		"flags" "z"
	}
}
`;

test('parseSourceModAdmins reads entries', () => {
  const entries = parseSourceModAdmins(SM);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, 'Bob');
  assert.equal(entries[0].identity, 'STEAM_0:1:1');
  assert.equal(entries[1].immunity, '10');
});

test('serializeSourceModAdmins preserves other sections and comments', () => {
  const entries = parseSourceModAdmins(SM);
  entries[0].flags = 'bcd';
  const output = serializeSourceModAdmins(SM, entries);
  assert.match(output, /header comment/);
  assert.match(output, /trailing section/);
  assert.match(output, /Groups/);
  const reparsed = parseSourceModAdmins(output);
  assert.equal(reparsed[0].flags, 'bcd');
  assert.equal(reparsed[1].name, 'Alice');
});

test('serializeSourceModAdmins creates an Admins block when missing', () => {
  const output = serializeSourceModAdmins('// only comments\n', [{ name: 'X', auth: 'steam', identity: 'STEAM_0:0:1', flags: 'z' }]);
  const entries = parseSourceModAdmins(output);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].identity, 'STEAM_0:0:1');
});

const AMXX = `; users.ini header
; more docs
"STEAM_0:1:1" "" "abcdefghijklmnopqrstu" "ce"
"STEAM_0:1:2" "" "bcdef" "ce"
`;

test('parse and serialize AMX Mod X users.ini', () => {
  const entries = parseAmxxUsers(AMXX);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].identity, 'STEAM_0:1:1');
  entries[1].access = 'z';
  const output = serializeAmxxUsers(AMXX, entries);
  assert.match(output, /users\.ini header/);
  const reparsed = parseAmxxUsers(output);
  assert.equal(reparsed[1].access, 'z');
  assert.equal(reparsed.length, 2);
});

test('parseBanFile and removeBansFromText', () => {
  const text = '// bans\nbanid 0 STEAM_0:1:1\nbanid 30 STEAM_0:1:2 kick\nbanip 5 1.2.3.4\n';
  const entries = parseBanFile(text);
  assert.equal(entries.length, 3);
  assert.equal(entries[1].minutes, 30);
  assert.equal(entries[2].kind, 'ip');
  const cleaned = removeBansFromText(text, ['STEAM_0:1:2']);
  assert.doesNotMatch(cleaned, /STEAM_0:1:2/);
  assert.match(cleaned, /STEAM_0:1:1/);
});
