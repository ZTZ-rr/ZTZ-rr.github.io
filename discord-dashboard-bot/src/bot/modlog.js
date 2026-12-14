import { EmbedBuilder } from 'discord.js';
import { getGuild } from '../db.js';

export async function sendModLog(guild, { title, color = 0x5865f2, fields = [], description = null }) {
  const channelId = getGuild(guild.id)?.settings.modLogChannelId;
  if (!channelId) return;

  const channel = guild.channels.cache.get(channelId)
    ?? await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const embed = new EmbedBuilder().setColor(color).setTitle(title).setTimestamp();
  if (description) embed.setDescription(description);
  if (fields.length > 0) embed.addFields(...fields);

  await channel
    .send({ embeds: [embed] })
    .catch((error) => console.error('[bot] Could not send mod log:', error.message));
}
