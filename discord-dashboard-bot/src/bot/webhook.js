import { EmbedBuilder } from 'discord.js';
import { config } from '../config.js';
import { updateGuild } from '../db.js';

export async function createCodeWebhook(channel) {
  const webhook = await channel.createWebhook({
    name: 'Dashboard Login Codes',
    reason: 'Posts one-time login codes for the web dashboard',
  });
  return webhook.url;
}

export async function ensureCodeWebhook(channel, guild) {
  if (guild.codeChannelId === channel.id && guild.codeWebhookUrl) return guild.codeWebhookUrl;
  const url = await createCodeWebhook(channel);
  updateGuild(guild.id, { codeChannelId: channel.id, codeWebhookUrl: url });
  return url;
}

export async function sendLoginCode({ guild, webhookUrl, code, expiresAt, requestedBy }) {
  const payload = {
    username: 'Dashboard Login',
    content: `-# One-time dashboard code for **${guild.name}** - expires <t:${Math.floor(expiresAt / 1000)}:R>`,
    embeds: [
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('Dashboard login code')
        .setDescription(`\`\`\`\n${code}\n\`\`\`\nOpen ${config.dashboardUrl} and enter this code.`)
        .setFooter({ text: `Requested by ${requestedBy.username} - single use` })
        .toJSON(),
    ],
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Discord webhook responded with ${response.status}`);
  }
}
