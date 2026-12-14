import { PermissionFlagsBits } from 'discord.js';
import { getGuild } from '../../db.js';
import { sendModLog } from '../modlog.js';

const TIMEOUT_MS = 10 * 60 * 1000;

export async function handleMessage(message) {
  if (!message.inGuild() || message.author.bot || !message.content) return;

  const settings = getGuild(message.guild.id)?.settings;
  if (!settings?.modAutomodEnabled) return;

  const member = message.member
    ?? await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return;
  if (settings.modRoleId && member.roles.cache.has(settings.modRoleId)) return;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return;

  const words = (settings.automodWords ?? []).filter(Boolean);
  if (words.length === 0) return;

  const normalized = message.content.toLowerCase();
  const hit = words.find((word) => normalized.includes(word.toLowerCase()));
  if (!hit) return;

  const deleted = await message.delete().then(() => true).catch(() => false);
  let action = deleted ? 'Message deleted' : 'Could not delete the message';

  if (settings.automodAction === 'timeout' && member.moderatable) {
    const timedOut = await member
      .timeout(TIMEOUT_MS, `Automod: matched "${hit}"`)
      .then(() => true)
      .catch(() => false);
    if (timedOut) action += ' + 10 minute timeout';
  }

  await sendModLog(message.guild, {
    title: 'Automod action',
    color: 0xe74c3c,
    fields: [
      { name: 'Member', value: `${message.author.tag} (<@${message.author.id}>)` },
      { name: 'Channel', value: `<#${message.channelId}>` },
      { name: 'Matched', value: `\`${hit.slice(0, 100)}\`` },
      { name: 'Action', value: action },
      { name: 'Message', value: message.content.slice(0, 500) || '(empty)' },
    ],
  });

  await message.author
    .send(`Your message in **${message.guild.name}** was removed by Automod (matched: \`${hit}\`).`)
    .catch(() => {});
}
