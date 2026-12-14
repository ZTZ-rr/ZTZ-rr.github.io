import { REST, Routes } from 'discord.js';
import { config } from '../config.js';
import { commands } from './commands/index.js';

if (!config.token || !config.clientId) {
  console.error('DISCORD_TOKEN and DISCORD_CLIENT_ID must be set in .env before deploying commands.');
  process.exit(1);
}

const body = commands.map((command) => command.data.toJSON());
const rest = new REST({ version: '10' }).setToken(config.token);

try {
  if (config.devGuildId) {
    await rest.put(Routes.applicationGuildCommands(config.clientId, config.devGuildId), { body });
    console.log(`Registered ${body.length} command(s) in guild ${config.devGuildId}.`);
  } else {
    await rest.put(Routes.applicationCommands(config.clientId), { body });
    console.log(`Registered ${body.length} global command(s). Discord can take up to an hour to show them.`);
  }
} catch (error) {
  console.error('Could not register commands:', error);
  process.exit(1);
}
