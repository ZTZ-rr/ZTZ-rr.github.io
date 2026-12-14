import { setupCommand } from './setup.js';
import { loginCommand } from './login.js';
import { settingsCommand } from './settings.js';
import { moderationCommands } from './moderation.js';

export const commands = [setupCommand, loginCommand, settingsCommand, ...moderationCommands];
export const commandMap = new Map(commands.map((command) => [command.data.name, command]));
