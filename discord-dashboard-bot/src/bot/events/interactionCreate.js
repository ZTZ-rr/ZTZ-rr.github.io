import { MessageFlags } from 'discord.js';
import { commandMap } from '../commands/index.js';

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return;

  const command = commandMap.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(`[bot] /${interaction.commandName} failed:`, error);
    const payload = {
      content: 'Something went wrong while running that command. Check the bot logs.',
      flags: MessageFlags.Ephemeral,
    };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
}
