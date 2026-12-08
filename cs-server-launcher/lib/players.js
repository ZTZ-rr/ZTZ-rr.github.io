'use strict';

/**
 * Parse the output of the console "status" command.
 * Works for GoldSrc (HLDS), Source and Source 2 (CS2) formats.
 *
 *   #  1 "Player" STEAM_0:0:123 00:12 60 0 active
 *   #  2    1 "Player" STEAM_0:0:123 00:12 60 0 active   (CS2)
 *   #  1 "Player" STEAM_0:0:123 0 00:12 34 0 active      (HLDS)
 */
function parseStatus(text) {
  const players = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = line.match(/^\s*#\s*(\d+)\s+(?:\d+\s+)?"([^"]*)"\s+(\S+)\s*(.*)$/);
    if (!match) continue;
    const [, userId, name, steamId, rest] = match;
    const tail = rest.match(/(\d+)\s+(\d+)\s+(\S+)\s*$/);
    players.push({
      userId: Number(userId),
      name,
      steamId,
      ping: tail ? Number(tail[1]) : null,
      state: tail ? tail[3] : 'active',
      isBot: /(^|\s)bot(\s|$)/i.test(name) || steamId === 'BOT' || steamId === 'STEAM_ID_LAN',
    });
  }
  return players;
}

module.exports = { parseStatus };
