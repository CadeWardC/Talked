import {
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { decide } from './decide.js';
import { Listener } from './spotter.js';

/** The bot sitting in one server's voice channel. */
export class Room {
  #guild;
  #store;
  #spotter;
  #debug;
  #connection;
  #listeners = new Map();
  #lastChange = new Map();

  constructor({ guild, channel, store, spotter, debug }) {
    this.#guild = guild;
    this.#store = store;
    this.#spotter = spotter;
    this.#debug = debug;
    this.channelId = channel.id;
    this.#connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false, // it has to hear the call
      selfMute: true,
    });
    this.#connection.on('error', (error) => console.error('Voice connection:', error.message));
    this.#connection.on(VoiceConnectionStatus.Disconnected, () => this.#recover());
    this.#connection.receiver.speaking.on('start', (userId) => this.#listenTo(userId));
  }

  ready() {
    return entersState(this.#connection, VoiceConnectionStatus.Ready, 20_000);
  }

  get closed() {
    return this.#connection.state.status === VoiceConnectionStatus.Destroyed;
  }

  close() {
    for (const userId of [...this.#listeners.keys()]) this.forget(userId);
    if (!this.closed) this.#connection.destroy();
  }

  /** Stop listening to someone who left. */
  forget(userId) {
    const entry = this.#listeners.get(userId);
    if (!entry) return;
    this.#listeners.delete(userId);
    entry.audio.destroy();
    entry.listener.close();
  }

  async #recover() {
    try {
      // Being moved to another channel, or a network blip, reconnects by itself.
      await Promise.race([
        entersState(this.#connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(this.#connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      if (!this.closed) this.#connection.rejoin();
    }
  }

  #listenTo(userId) {
    if (this.#debug) {
      const state = this.#store.isDeafened(this.#guild.id, userId) ? ' (deafened)' : '';
      console.log(`Hearing ${userId}${state}`);
    }
    if (this.#listeners.has(userId)) return;
    if (this.#guild.members.cache.get(userId)?.user.bot) return;

    const listener = new Listener(this.#spotter, (label) => {
      this.#heard(userId, label).catch((error) => console.error('Action failed:', error.message));
    });
    const audio = this.#connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.Manual },
    });
    audio.on('data', (packet) => listener.packet(packet));
    audio.on('error', (error) => {
      console.error('Audio stream:', error.message);
      this.forget(userId);
    });
    this.#listeners.set(userId, { listener, audio });
  }

  async #heard(speakerId, label) {
    const { id } = this.#guild;
    const action = decide({
      label,
      speakerId,
      isDeafened: (userId) => this.#store.isDeafened(id, userId),
      numbers: this.#store.guild(id).numbers,
      msSinceLastChange: Date.now() - (this.#lastChange.get(speakerId) ?? -Infinity),
    });
    if (this.#debug) console.log(`Phrase ${label} from ${speakerId} ->`, action?.type ?? 'nothing');
    if (!action) return;
    this.#lastChange.set(action.userId, Date.now());
    if (action.type === 'deafen') await deafen(this.#guild, this.#store, action.userId);
    else await undeafen(this.#guild, this.#store, action.userId);
  }
}

export async function deafen(guild, store, userId) {
  // Recorded first: if the bot dies in between, it still knows to undo this.
  store.setDeafened(guild.id, userId, true);
  try {
    const member = await guild.members.fetch(userId);
    await member.voice.setDeaf(true, 'Said "deafen me"');
  } catch (error) {
    store.setDeafened(guild.id, userId, false);
    throw error;
  }
}

/** If this fails, the person stays on the list and is undeafened when they next join voice. */
export async function undeafen(guild, store, userId) {
  const member = await guild.members.fetch(userId);
  if (!member.voice.channelId) return false;
  await member.voice.setDeaf(false, 'Asked to come back');
  store.setDeafened(guild.id, userId, false);
  return true;
}
