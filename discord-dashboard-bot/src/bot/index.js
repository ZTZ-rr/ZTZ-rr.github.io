import { Client, Events, GatewayIntentBits } from 'discord.js';
import { config } from '../config.js';
import { syncGuilds } from '../db.js';
import { handleInteraction } from './events/interactionCreate.js';
import { handleMemberAdd } from './events/guildMemberAdd.js';
import { handleMessage } from './events/messageCreate.js';

export async function startBot() {
  if (!config.token) {
    console.warn('[bot] DISCORD_TOKEN is not set - starting without the bot.');
    return null;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`[bot] Logged in as ${readyClient.user.tag} (${readyClient.guilds.cache.size} server(s))`);
    syncGuilds([...readyClient.guilds.cache.values()].map(toGuildInfo));
  });

  client.on(Events.GuildCreate, (guild) => syncGuilds([toGuildInfo(guild)]));

  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction).catch((error) => console.error('[bot] Interaction error:', error));
  });

  client.on(Events.GuildMemberAdd, (member) => {
    handleMemberAdd(member).catch((error) => console.error('[bot] Join ping error:', error));
  });

  client.on(Events.MessageCreate, (message) => {
    handleMessage(message).catch((error) => console.error('[bot] Automod error:', error));
  });

  client.on(Events.Error, (error) => console.error('[bot] Client error:', error));

  await client.login(config.token);
  return client;
}

function toGuildInfo(guild) {
  return { id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128 }) };
}
