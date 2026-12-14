import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { config } from '../../config.js';
import { createLoginCode, getGuild, updateGuild } from '../../db.js';
import { createCodeWebhook, sendLoginCode } from '../webhook.js';

export const loginCommand = {
  data: new SlashCommandBuilder()
    .setName('login')
    .setDescription('Get a one-time code for the web dashboard')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildData = getGuild(interaction.guildId);
    if (!guildData?.codeChannelId || !guildData?.codeWebhookUrl) {
      await interaction.editReply('No login channel is configured yet. Run `/setup` with a `code-channel` first.');
      return;
    }

    const channel = await interaction.guild.channels
      .fetch(guildData.codeChannelId)
      .catch(() => null);
    if (!channel?.isTextBased()) {
      await interaction.editReply('The configured login channel no longer exists. Run `/setup` again with a new `code-channel`.');
      return;
    }

    const { code, expiresAt } = createLoginCode(interaction.guildId, interaction.user.id);
    const message = { guild: interaction.guild, code, expiresAt, requestedBy: interaction.user };

    try {
      await sendLoginCode({ ...message, webhookUrl: guildData.codeWebhookUrl });
    } catch (error) {
      console.warn('[bot] Login webhook failed, recreating it:', error.message);
      const webhookUrl = await createCodeWebhook(channel);
      updateGuild(interaction.guildId, { codeWebhookUrl: webhookUrl });
      await sendLoginCode({ ...message, webhookUrl });
    }

    await interaction.editReply(
      `Your login code was posted in <#${channel.id}>.\nOpen ${config.dashboardUrl} and enter it - it expires <t:${Math.floor(expiresAt / 1000)}:R> and can only be used once.`,
    );
  },
};
