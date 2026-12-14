import { getGuild } from '../../db.js';

export async function handleMemberAdd(member) {
  if (member.user.bot) return;

  const settings = getGuild(member.guild.id)?.settings;
  if (!settings?.joinPingEnabled || !settings.joinPingChannelId) return;

  const channel = member.guild.channels.cache.get(settings.joinPingChannelId)
    ?? await member.guild.channels.fetch(settings.joinPingChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const content = renderJoinMessage(settings.joinPingMessage, member).slice(0, 2000);
  await channel
    .send({ content, allowedMentions: { users: [member.id] } })
    .catch((error) => console.error('[bot] Join ping failed:', error.message));
}

export function renderJoinMessage(template, member) {
  const fallback = 'Welcome {user} to **{server}**! You are member #{memberCount}.';
  return (template || fallback)
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{username}', member.user.username)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{memberCount}', String(member.guild.memberCount));
}
