import { fileURLToPath } from 'node:url';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { commands, handleCommand } from './commands.js';
import { Room, undeafen } from './room.js';
import { loadSpotter } from './spotter.js';
import { Store } from './store.js';

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

try {
  process.loadEnvFile(root('.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (!process.env.DISCORD_TOKEN) {
  console.error('No bot token found. Copy .env.example to .env and paste your token into it.');
  process.exit(1);
}

const debug = process.env.DEBUG === '1';
const store = new Store(root('data/state.json'));
const spotter = loadSpotter();
const rooms = new Map();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

async function undeafenAll(guild) {
  const results = await Promise.allSettled(
    [...store.guild(guild.id).deafened].map((userId) => undeafen(guild, store, userId)),
  );
  for (const { reason } of results) if (reason) console.error('Could not undeafen:', reason.message);
}

async function openRoom(guild, channel) {
  rooms.get(guild.id)?.close();
  const room = new Room({ guild, channel, store, spotter, debug });
  rooms.set(guild.id, room);
  try {
    await room.ready();
  } catch {
    room.close();
    if (rooms.get(guild.id) === room) rooms.delete(guild.id);
    throw new Error('I couldn\'t connect to that voice channel. Check that I have permission to join it.');
  }
  store.guild(guild.id).channelId = channel.id;
  store.save();
}

async function closeRoom(guild) {
  await undeafenAll(guild);
  rooms.get(guild.id)?.close();
  rooms.delete(guild.id);
  store.guild(guild.id).channelId = null;
  store.save();
}

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);
  for (const guild of client.guilds.cache.values()) {
    try {
      await guild.commands.set(commands);
      await undeafenAll(guild); // left over from a crash
      const channel = guild.channels.cache.get(store.guild(guild.id).channelId);
      if (channel) await openRoom(guild, channel);
    } catch (error) {
      console.error(`${guild.name}:`, error.message);
    }
  }
  console.log('Ready. Use /join in Discord while you are in a voice channel.');
});

client.on(Events.GuildCreate, (guild) =>
  guild.commands.set(commands).catch((error) => console.error(`${guild.name}:`, error.message)),
);

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || !interaction.inGuild()) return;
  try {
    await handleCommand(interaction, { store, openRoom, closeRoom });
  } catch (error) {
    console.error(`/${interaction.commandName}:`, error.message);
    const content = `That didn't work: ${error.message}`;
    const reply =
      interaction.deferred || interaction.replied
        ? interaction.editReply(content)
        : interaction.reply({ content, flags: MessageFlags.Ephemeral });
    await reply.catch(() => {});
  }
});

client.on(Events.VoiceStateUpdate, (before, after) => {
  const { guild, id } = after;
  const room = rooms.get(guild.id);

  if (id === client.user.id) {
    // Someone dragged the bot to another channel: carry on from there.
    if (room && after.channelId && after.channelId !== room.channelId) {
      room.channelId = after.channelId;
      store.guild(guild.id).channelId = after.channelId;
      store.save();
    }
    return;
  }

  const moved = before.channelId !== after.channelId;
  if (moved) room?.forget(id);
  if (!store.isDeafened(guild.id, id)) return;

  if (before.serverDeaf && !after.serverDeaf) {
    store.setDeafened(guild.id, id, false); // undeafened by hand
  } else if (moved && after.channelId) {
    // Discord keeps people deafened when they rejoin or switch channels.
    undeafen(guild, store, id).catch((error) => console.error('Could not undeafen:', error.message));
  }
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  console.log('Undeafening everyone and shutting down...');
  await Promise.race([
    Promise.all([...client.guilds.cache.values()].map(undeafenAll)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
  for (const room of rooms.values()) room.close();
  await client.destroy();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

try {
  await client.login(process.env.DISCORD_TOKEN);
} catch (error) {
  console.error('Could not log in to Discord:', error.message);
  process.exit(1);
}
