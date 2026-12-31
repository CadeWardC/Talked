import { decide } from './decide.js';

/**
 * Sends people away ("deafen me") and brings them back, for one server.
 *
 * With a quiet channel, going away means being moved there, where a second bot
 * listens for "undeafen me". Someone alone in there needs no deafening. With
 * company, they are deafened so they don't hear each other.
 *
 * Without one (or if its bot isn't there), people are deafened where they are.
 */
export class Call {
  #guild;
  #store;
  #quietReady;
  #isBot;
  #debug;
  #lastChange = new Map();
  #queue = Promise.resolve();

  /**
   * @param quietReady () => whether the second bot is listening in the quiet channel
   * @param isBot (userId) => whether this is a bot, which doesn't count as company
   */
  constructor({ guild, store, quietReady, isBot, debug = false }) {
    this.#guild = guild;
    this.#store = store;
    this.#quietReady = quietReady;
    this.#isBot = isBot;
    this.#debug = debug;
  }

  get #state() {
    return this.#store.guild(this.#guild.id);
  }

  /** One change at a time, so two people going away together can't trip over each other. */
  #enqueue(job) {
    const result = this.#queue.then(job);
    this.#queue = result.catch(() => {});
    return result;
  }

  /** Someone said a phrase, in either channel. */
  heard(speakerId, label) {
    return this.#enqueue(async () => {
      const action = decide({
        label,
        speakerId,
        isDeafened: (userId) => this.#store.isAway(this.#guild.id, userId),
        numbers: this.#state.numbers,
        msSinceLastChange: Date.now() - (this.#lastChange.get(speakerId) ?? -Infinity),
      });
      if (this.#debug) console.log(`Phrase ${label} from ${speakerId} ->`, action?.type ?? 'nothing');
      if (!action) return;
      this.#lastChange.set(action.userId, Date.now());
      if (action.type === 'deafen') await this.#sendAway(action.userId);
      else await this.#bringBack(action.userId);
    });
  }

  sendAway(userId) {
    return this.#enqueue(() => this.#sendAway(userId));
  }

  /** Resolves to false if they aren't in voice; they're then sorted out when they next join. */
  bringBack(userId) {
    return this.#enqueue(() => this.#bringBack(userId));
  }

  async bringEveryoneBack() {
    const results = await Promise.allSettled([...this.#state.away].map((id) => this.bringBack(id)));
    for (const { reason } of results) if (reason) console.error('Could not bring back:', reason.message);
  }

  /** Someone joined, left, switched channel, or was deafened/undeafened. */
  voiceChanged(before, after) {
    return this.#enqueue(async () => {
      const { id } = after;
      const { quietChannelId } = this.#state;
      const moved = before.channelId !== after.channelId;
      // Where they are now, which may be newer than this event.
      const now = this.#where(id);
      const inQuiet = now === quietChannelId && this.#quietReady();

      if (this.#store.isAway(this.#guild.id, id) && now && !inQuiet) {
        if (before.serverDeaf && !after.serverDeaf) {
          this.#store.setAway(this.#guild.id, id, false); // undeafened by hand
        } else if (moved) {
          // They left the quiet channel themselves, or rejoined voice. Discord
          // keeps people deafened when they do that, so undo it.
          await this.#release(id);
        }
      }
      if (moved && quietChannelId && [before.channelId, after.channelId].includes(quietChannelId)) {
        await this.#settle();
      }
    });
  }

  #edit(userId, changes, reason) {
    return this.#guild.members.edit(userId, { ...changes, reason });
  }

  #where(userId) {
    return this.#guild.voiceStates.cache.get(userId)?.channelId ?? null;
  }

  #peopleInQuiet() {
    return [...this.#guild.voiceStates.cache.values()]
      .filter(({ id, channelId }) => channelId === this.#state.quietChannelId && !this.#isBot(id))
      .map(({ id }) => id);
  }

  async #sendAway(userId) {
    const { id } = this.#guild;
    const channel = this.#quietReady() ? this.#state.quietChannelId : null;
    const deaf = !channel || this.#peopleInQuiet().some((other) => other !== userId);

    // Recorded first: if the bot dies in between, it still knows to undo this.
    this.#store.setAway(id, userId, true);
    this.#store.setMuffled(id, userId, deaf);
    try {
      await this.#edit(userId, { ...(channel && { channel }), ...(deaf && { deaf }) }, 'Said "deafen me"');
    } catch (error) {
      this.#store.setAway(id, userId, false);
      throw error;
    }
    if (channel) await this.#settle();
  }

  async #bringBack(userId) {
    const { id } = this.#guild;
    if (!this.#store.isAway(id, userId)) return true;
    const from = this.#where(userId);
    if (!from) return false;

    const { channelId, quietChannelId } = this.#state;
    const changes = {};
    if (this.#store.isMuffled(id, userId)) changes.deaf = false;
    if (from === quietChannelId && channelId) changes.channel = channelId;
    if (Object.keys(changes).length) await this.#edit(userId, changes, 'Asked to come back');
    this.#store.setAway(id, userId, false);
    return true;
  }

  async #release(userId) {
    const { id } = this.#guild;
    if (this.#store.isMuffled(id, userId)) await this.#edit(userId, { deaf: false }, 'Came back');
    this.#store.setAway(id, userId, false);
  }

  /** Deafens people in the quiet channel if they have company, undeafens them if not. */
  async #settle() {
    const { id } = this.#guild;
    const people = this.#peopleInQuiet();
    const deaf = people.length > 1;
    for (const userId of people) {
      if (!this.#store.isAway(id, userId) || this.#store.isMuffled(id, userId) === deaf) continue;
      try {
        await this.#edit(userId, { deaf }, deaf ? 'Sharing the quiet channel' : 'Alone in the quiet channel');
        this.#store.setMuffled(id, userId, deaf);
      } catch (error) {
        console.error('Could not update the quiet channel:', error.message);
      }
    }
  }
}
