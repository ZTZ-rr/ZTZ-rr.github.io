import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { config } from '../../config.js';
import { ensureGuild, getGuild, updateSettings } from '../../db.js';
import { ensureCodeWebhook } from '../webhook.js';

export const setupCommand = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Configure the dashboard and bot features for this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((option) =>
      option
        .setName('code-channel')
        .setDescription('Channel where dashboard login codes are posted (via webhook)')
        .addChannelTypes(ChannelType.GuildText))
    .addChannelOption((option) =>
      option
        .setName('join-channel')
        .setDescription('Channel for join pings')
        .addChannelTypes(ChannelType.GuildText))
    .addChannelOption((option) =>
      option
        .setName('mod-log')
        .setDescription('Channel for moderation logs')
        .addChannelTypes(ChannelType.GuildText))
    .addRoleOption((option) =>
      option.setName('mod-role').setDescription('Role allowed to use moderation commands')),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    ensureGuild(interaction.guildId, {
      name: interaction.guild.name,
      icon: interaction.guild.iconURL({ size: 128 }),
    });

    const codeChannel = interaction.options.getChannel('code-channel');
    const joinChannel = interaction.options.getChannel('join-channel');
    const modLog = interaction.options.getChannel('mod-log');
    const modRole = interaction.options.getRole('mod-role');

    const patch = {};
    if (joinChannel) {
      patch.joinPingChannelId = joinChannel.id;
      patch.joinPingEnabled = true;
    }
    if (modLog) patch.modLogChannelId = modLog.id;
    if (modRole) patch.modRoleId = modRole.id;
    if (Object.keys(patch).length > 0) updateSettings(interaction.guildId, patch);

    if (codeChannel) {
      try {
        await ensureCodeWebhook(codeChannel, getGuild(interaction.guildId));
      } catch (error) {
        console.error('[bot] Could not create the login webhook:', error);
        await interaction.editReply(
          `I could not create a webhook in <#${codeChannel.id}>. Make sure I have the **Manage Webhooks** permission there and try again.`,
        );
        return;
      }
    }

    const guild = getGuild(interaction.guildId);
    const settings = guild.settings;
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('Server setup')
      .addFields(
        { name: 'Dashboard', value: config.dashboardUrl },
        {
          name: 'Login codes',
          value: guild.codeChannelId
            ? `<#${guild.codeChannelId}> (via webhook)`
            : 'Not set - run `/setup code-channel:#channel`',
        },
        {
          name: 'Join ping',
          value: settings.joinPingEnabled && settings.joinPingChannelId
            ? `On in <#${settings.joinPingChannelId}>`
            : 'Off',
        },
        { name: 'Original moderation', value: settings.modOriginalEnabled ? 'Enabled' : 'Disabled (toggle it in the dashboard)' },
        { name: 'Automod filter', value: settings.modAutomodEnabled ? 'Enabled' : 'Disabled (toggle it in the dashboard)' },
        { name: 'Mod role', value: settings.modRoleId ? `<@&${settings.modRoleId}>` : 'Not set' },
        { name: 'Mod log', value: settings.modLogChannelId ? `<#${settings.modLogChannelId}>` : 'Not set' },
      )
      .setFooter({ text: 'Run /login to get a dashboard code.' });

    await interaction.editReply({ embeds: [embed] });
  },
};
