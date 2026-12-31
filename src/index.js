import { fileURLToPath } from 'node:url';
import { Client, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { Call } from './call.js';
import { commands, handleCommand } from './commands.js';
import { Room } from './room.js';
import { loadSpotter } from './spotter.js';
import { Store } from './store.js';

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

try {
  process.loadEnvFile(root('.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const { DISCORD_TOKEN, QUIET_BOT_TOKEN, DEBUG } = process.env;
if (!DISCORD_TOKEN) {
  console.error('No bot token found. Copy .env.example to .env and paste your token into it.');
  process.exit(1);
}
if (DISCORD_TOKEN === QUIET_BOT_TOKEN) {
  console.error('DISCORD_TOKEN and QUIET_BOT_TOKEN are the same. The quiet channel needs a second bot.');
  process.exit(1);
}

const debug = DEBUG === '1';
const store = new Store(root('data/state.json'));
const spotter = loadSpotter();
const calls = new Map(); // server id -> Call
const mainRooms = new Map(); // server id -> Room
const quietRooms = new Map(); // server id -> Room, joined by the second bot

const newClient = () =>
  new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const client = newClient(); // the main bot: does all the commands, moving and deafening
const quietClient = QUIET_BOT_TOKEN ? newClient() : null; // only listens in the quiet channel

const isBot = (guild, userId) =>
  userId === client.user.id ||
  userId === quietClient?.user?.id ||
  Boolean(guild.members.cache.get(userId)?.user.bot);

function callFor(guild) {
  let call = calls.get(guild.id);
  if (!call) {
    call = new Call({
      guild,
      store,
      quietReady: () => {
        const room = quietRooms.get(guild.id);
        return Boolean(room?.listening && room.channelId === store.guild(guild.id).quietChannelId);
      },
      isBot: (userId) => isBot(guild, userId),
      debug,
    });
    calls.set(guild.id, call);
  }
  return call;
}

async function openRoom(rooms, guild, channelId) {
  rooms.get(guild.id)?.close();
  const room = new Room({
    guild,
    channelId,
    spotter,
    onPhrase: (userId, label) => callFor(client.guilds.cache.get(guild.id)).heard(userId, label),
    onHearing: (userId) => {
      if (!debug) return;
      const where = rooms === quietRooms ? ' in the quiet channel' : '';
      const deaf = store.isMuffled(guild.id, userId) ? ' (deafened)' : '';
      console.log(`Hearing ${userId}${where}${deaf}`);
    },
  });
  rooms.set(guild.id, room);
  try {
    await room.opened();
  } catch (error) {
    if (rooms.get(guild.id) === room) rooms.delete(guild.id);
    throw error;
  }
}

async function openQuietRoom(guild, channelId) {
  if (!quietClient) throw new Error('The quiet channel needs a second bot. See "Quiet channel" in the README.');
  const sameGuild = quietClient.guilds.cache.get(guild.id);
  if (!sameGuild) throw new Error('The second bot isn\'t in this server yet. Invite it, then try again.');
  try {
    await openRoom(quietRooms, sameGuild, channelId);
  } catch {
    throw new Error('The second bot couldn\'t join the quiet channel. Check that it has permission to.');
  }
}

/** Starts listening. Returns a warning if only the quiet channel failed. */
async function openRooms(guild, channel) {
  await openRoom(mainRooms, guild, channel.id);
  const state = store.guild(guild.id);
  state.channelId = channel.id;
  store.save();
  if (!state.quietChannelId || quietRooms.get(guild.id)?.listening) return null;
  try {
    await openQuietRoom(guild, state.quietChannelId);
    return null;
  } catch (error) {
    return `${error.message} Until then, "deafen me" deafens you where you are.`;
  }
}

function closeRoom(rooms, guild) {
  rooms.get(guild.id)?.close();
  rooms.delete(guild.id);
}

async function closeRooms(guild) {
  await callFor(guild).bringEveryoneBack();
  closeRoom(mainRooms, guild);
  closeRoom(quietRooms, guild);
  store.guild(guild.id).channelId = null;
  store.save();
}

async function setQuietChannel(guild, channelId) {
  if (channelId) {
    // Discord only lets a bot move people into channels it could join itself.
    const { ViewChannel, Connect, MoveMembers } = PermissionFlagsBits;
    const mine = guild.members.me.permissionsIn(channelId);
    if (!mine.has([ViewChannel, Connect, MoveMembers])) {
      throw new Error(`I need View Channel, Connect and Move Members in <#${channelId}>.`);
    }
  }
  await callFor(guild).bringEveryoneBack(); // out of the old one
  // Join first, so a channel that doesn't work is never saved.
  if (channelId) await openQuietRoom(guild, channelId);
  else closeRoom(quietRooms, guild);
  store.guild(guild.id).quietChannelId = channelId;
  store.save();
}

async function start() {
  for (const guild of client.guilds.cache.values()) {
    try {
      await guild.commands.set(commands);
      await callFor(guild).bringEveryoneBack(); // left over from a crash
      const channel = guild.channels.cache.get(store.guild(guild.id).channelId);
      if (!channel) continue;
      const warning = await openRooms(guild, channel);
      if (warning) console.error(`${guild.name}: ${warning}`);
    } catch (error) {
      console.error(`${guild.name}:`, error.message);
    }
  }
  console.log('Ready. Use /join in Discord while you are in a voice channel.');
}

client.on(Events.GuildCreate, (guild) =>
  guild.commands.set(commands).catch((error) => console.error(`${guild.name}:`, error.message)),
);

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || !interaction.inGuild()) return;
  try {
    await handleCommand(interaction, { store, callFor, openRooms, closeRooms, setQuietChannel });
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

  if (id === client.user.id) {
    // Someone dragged the bot to another channel: carry on from there.
    const room = mainRooms.get(guild.id);
    if (room && after.channelId && after.channelId !== room.channelId) {
      room.channelId = after.channelId;
      store.guild(guild.id).channelId = after.channelId;
      store.save();
    }
    return;
  }
  if (isBot(guild, id)) return;

  if (before.channelId !== after.channelId) {
    for (const rooms of [mainRooms, quietRooms]) {
      const room = rooms.get(guild.id);
      if (room && room.channelId !== after.channelId) room.forget(id);
    }
  }
  callFor(guild)
    .voiceChanged(before, after)
    .catch((error) => console.error('Could not update someone:', error.message));
});

quietClient?.on(Events.VoiceStateUpdate, (before, after) => {
  if (after.id !== quietClient.user.id) return;
  // If it's dragged out of the quiet channel, "deafen me" goes back to deafening in place.
  const room = quietRooms.get(after.guild.id);
  if (room && after.channelId) room.channelId = after.channelId;
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  console.log('Bringing everyone back and shutting down...');
  await Promise.race([
    Promise.all([...client.guilds.cache.values()].map((guild) => callFor(guild).bringEveryoneBack())),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
  for (const rooms of [mainRooms, quietRooms]) for (const room of rooms.values()) room.close();
  await Promise.all([client.destroy(), quietClient?.destroy()]);
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function login(bot, token, setting) {
  const ready = new Promise((resolve) => bot.once(Events.ClientReady, resolve));
  try {
    await bot.login(token);
  } catch (error) {
    console.error(`Could not log in to Discord with ${setting}:`, error.message);
    process.exit(1);
  }
  await ready;
  console.log(`Logged in as ${bot.user.tag}`);
}

await Promise.all([
  login(client, DISCORD_TOKEN, 'DISCORD_TOKEN'),
  quietClient && login(quietClient, QUIET_BOT_TOKEN, 'QUIET_BOT_TOKEN'),
]);
await start();
