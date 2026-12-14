import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { config } from '../../config.js';
import { getGuild } from '../../db.js';

export const settingsCommand = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Show the current bot settings for this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    const guildData = getGuild(interaction.guildId);
    if (!guildData) {
      await interaction.reply({
        content: 'This server is not set up yet. Run `/setup` first.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const settings = guildData.settings;
    const onOff = (value) => (value ? 'On' : 'Off');
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`Settings for ${interaction.guild.name}`)
      .addFields(
        {
          name: 'Join ping',
          value: `${onOff(settings.joinPingEnabled)}${settings.joinPingChannelId ? ` - <#${settings.joinPingChannelId}>` : ''}`,
        },
        { name: 'Original moderation', value: onOff(settings.modOriginalEnabled) },
        {
          name: 'Automod filter',
          value: `${onOff(settings.modAutomodEnabled)}${settings.automodWords.length > 0 ? ` - ${settings.automodWords.length} word(s)` : ''}`,
        },
        { name: 'Mod role', value: settings.modRoleId ? `<@&${settings.modRoleId}>` : 'Not set' },
        { name: 'Mod log', value: settings.modLogChannelId ? `<#${settings.modLogChannelId}>` : 'Not set' },
        { name: 'Dashboard', value: config.dashboardUrl },
      )
      .setFooter({ text: 'Change these in the dashboard. Use /login to get a code.' });

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
