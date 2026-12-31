import {
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { Listener } from './spotter.js';

/** One bot sitting in one voice channel, passing on the phrases it hears. */
export class Room {
  #guild;
  #spotter;
  #onPhrase;
  #onHearing;
  #connection;
  #listeners = new Map();

  /** `guild` must come from the client of the bot that should join. */
  constructor({ guild, channelId, spotter, onPhrase, onHearing = () => {} }) {
    this.#guild = guild;
    this.#spotter = spotter;
    this.#onPhrase = onPhrase;
    this.#onHearing = onHearing;
    this.channelId = channelId;
    this.#connection = joinVoiceChannel({
      channelId,
      guildId: guild.id,
      // The library allows one connection per server per group, so each bot gets its own.
      group: guild.client.user.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false, // it has to hear the call
      selfMute: true,
    });
    this.#connection.on('error', (error) => console.error('Voice connection:', error.message));
    this.#connection.on(VoiceConnectionStatus.Disconnected, () => this.#recover());
    this.#connection.receiver.speaking.on('start', (userId) => this.#listenTo(userId));
  }

  /** Waits for the bot to be connected; closes the room if it can't. */
  async opened() {
    try {
      await entersState(this.#connection, VoiceConnectionStatus.Ready, 20_000);
    } catch {
      this.close();
      throw new Error('I couldn\'t connect to that voice channel. Check that I have permission to join it.');
    }
  }

  get listening() {
    return this.#connection.state.status === VoiceConnectionStatus.Ready;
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
    this.#onHearing(userId);
    if (this.#listeners.has(userId)) return;
    if (this.#guild.members.cache.get(userId)?.user.bot) return;

    const listener = new Listener(this.#spotter, (label) => {
      this.#onPhrase(userId, label).catch((error) => console.error('Action failed:', error.message));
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
}
