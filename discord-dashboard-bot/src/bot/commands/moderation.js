import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { getGuild } from '../../db.js';
import { sendModLog } from '../modlog.js';

const REASON_MAX = 512;

function access(interaction) {
  const guildData = getGuild(interaction.guildId);
  if (!guildData?.settings.modOriginalEnabled) {
    return {
      ok: false,
      message: 'Original moderation is disabled here. Turn it on in the dashboard first.',
    };
  }
  const { modRoleId } = guildData.settings;
  const hasRole = modRoleId ? interaction.member.roles.cache.has(modRoleId) : false;
  const hasPermission = interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers) ?? false;
  if (!hasRole && !hasPermission) {
    return {
      ok: false,
      message: 'You need the configured mod role or Discord moderation permissions to do that.',
    };
  }
  return { ok: true };
}

function reasonOf(interaction) {
  return (interaction.options.getString('reason') ?? 'No reason provided').slice(0, REASON_MAX);
}

async function targetOf(interaction) {
  const user = interaction.options.getUser('user', true);
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  return { user, member };
}

function logFields(interaction, user, reason, extra = []) {
  return [
    { name: 'Member', value: `${user.tag} (<@${user.id}>)`, inline: true },
    { name: 'Moderator', value: interaction.user.tag, inline: true },
    ...extra,
    { name: 'Reason', value: reason },
  ];
}

function baseData(name, description) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((option) =>
      option.setName('user').setDescription('The member to target').setRequired(true))
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why').setMaxLength(REASON_MAX));
}

async function deny(interaction, message) {
  if (interaction.deferred) return interaction.editReply(message);
  return interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
}

const warn = {
  data: baseData('warn', 'Warn a member and log it'),
  async execute(interaction) {
    const guard = access(interaction);
    if (!guard.ok) return deny(interaction, guard.message);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { user } = await targetOf(interaction);
    const reason = reasonOf(interaction);

    await user
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xfaa61a)
            .setTitle(`Warning from ${interaction.guild.name}`)
            .setDescription(reason)
            .setTimestamp(),
        ],
      })
      .catch(() => {});

    await sendModLog(interaction.guild, {
      title: 'Member warned',
      color: 0xfaa61a,
      fields: logFields(interaction, user, reason),
    });
    await interaction.editReply(`Warned **${user.tag}**.`);
  },
};

const timeoutMember = {
  data: baseData('timeout', 'Timeout a member')
    .addIntegerOption((option) =>
      option
        .setName('minutes')
        .setDescription('Duration in minutes (max 28 days)')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(40_320)),
  async execute(interaction) {
    const guard = access(interaction);
    if (!guard.ok) return deny(interaction, guard.message);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { user, member } = await targetOf(interaction);
    if (!member) return interaction.editReply('That user is not a member of this server.');
    if (member.id === interaction.user.id) return interaction.editReply('You cannot target yourself.');
    if (!member.moderatable) {
      return interaction.editReply('I cannot moderate that member. Check my role position and the Moderate Members permission.');
    }

    const minutes = interaction.options.getInteger('minutes', true);
    const reason = reasonOf(interaction);
    await member.timeout(minutes * 60_000, `${reason} (by ${interaction.user.tag})`);

    await sendModLog(interaction.guild, {
      title: 'Member timed out',
      color: 0xe67e22,
      fields: logFields(interaction, user, reason, [
        { name: 'Duration', value: `${minutes} minute(s)`, inline: true },
      ]),
    });
    await interaction.editReply(`Timed out **${user.tag}** for ${minutes} minute(s).`);
  },
};

const kick = {
  data: baseData('kick', 'Kick a member'),
  async execute(interaction) {
    const guard = access(interaction);
    if (!guard.ok) return deny(interaction, guard.message);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { user, member } = await targetOf(interaction);
    if (!member) return interaction.editReply('That user is not a member of this server.');
    if (member.id === interaction.user.id) return interaction.editReply('You cannot target yourself.');
    if (!member.kickable) {
      return interaction.editReply('I cannot kick that member. Check my role position and the Kick Members permission.');
    }

    const reason = reasonOf(interaction);
    await member.kick(`${reason} (by ${interaction.user.tag})`);

    await sendModLog(interaction.guild, {
      title: 'Member kicked',
      color: 0xe74c3c,
      fields: logFields(interaction, user, reason),
    });
    await interaction.editReply(`Kicked **${user.tag}**.`);
  },
};

const ban = {
  data: baseData('ban', 'Ban a member'),
  async execute(interaction) {
    const guard = access(interaction);
    if (!guard.ok) return deny(interaction, guard.message);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { user, member } = await targetOf(interaction);
    if (member?.id === interaction.user.id) return interaction.editReply('You cannot target yourself.');

    const reason = reasonOf(interaction);
    const auditReason = `${reason} (by ${interaction.user.tag})`;

    if (member) {
      if (!member.bannable) {
        return interaction.editReply('I cannot ban that member. Check my role position and the Ban Members permission.');
      }
      await member.ban({ reason: auditReason });
    } else {
      await interaction.guild.bans.create(user.id, { reason: auditReason });
    }

    await sendModLog(interaction.guild, {
      title: 'Member banned',
      color: 0x992d22,
      fields: logFields(interaction, user, reason),
    });
    await interaction.editReply(`Banned **${user.tag}**.`);
  },
};

export const moderationCommands = [warn, timeoutMember, kick, ban];
