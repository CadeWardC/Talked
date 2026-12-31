import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Remembers, per server: who has which number, which channels to use, and who
 * the bot has sent away (so nobody stays stuck if the bot restarts).
 */
export class Store {
  #path;
  #data = {};

  constructor(path) {
    this.#path = path;
    try {
      this.#data = JSON.parse(readFileSync(path, 'utf8'));
      // Files from before the quiet channel existed called this list "deafened".
      for (const guild of Object.values(this.#data)) {
        guild.away ??= guild.deafened ?? [];
        guild.muffled ??= [...guild.away];
        guild.quietChannelId ??= null;
        delete guild.deafened;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  guild(id) {
    return (this.#data[id] ??= {
      channelId: null,
      quietChannelId: null,
      numbers: {},
      away: [],
      muffled: [],
    });
  }

  save() {
    mkdirSync(dirname(this.#path), { recursive: true });
    writeFileSync(`${this.#path}.tmp`, JSON.stringify(this.#data, null, 2));
    renameSync(`${this.#path}.tmp`, this.#path);
  }

  numberOf(guildId, userId) {
    const entry = Object.entries(this.guild(guildId).numbers).find(([, id]) => id === userId);
    return entry ? Number(entry[0]) : null;
  }

  /** Claims a number. Returns the current holder's id if it is taken, else null. */
  claim(guildId, userId, number) {
    const { numbers } = this.guild(guildId);
    if (numbers[number] && numbers[number] !== userId) return numbers[number];
    const old = this.numberOf(guildId, userId);
    if (old) delete numbers[old];
    numbers[number] = userId;
    this.save();
    return null;
  }

  release(guildId, number) {
    delete this.guild(guildId).numbers[number];
    this.save();
  }

  /** Away = said "deafen me" and hasn't come back yet. */
  isAway(guildId, userId) {
    return this.guild(guildId).away.includes(userId);
  }

  setAway(guildId, userId, on) {
    this.#toggle(guildId, 'away', userId, on);
    if (!on) this.#toggle(guildId, 'muffled', userId, false);
    this.save();
  }

  /** Muffled = the bot has them deafened right now. */
  isMuffled(guildId, userId) {
    return this.guild(guildId).muffled.includes(userId);
  }

  setMuffled(guildId, userId, on) {
    this.#toggle(guildId, 'muffled', userId, on);
    this.save();
  }

  #toggle(guildId, list, userId, on) {
    const guild = this.guild(guildId);
    guild[list] = guild[list].filter((id) => id !== userId);
    if (on) guild[list].push(userId);
  }
}
