import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Remembers, per server: who has which number, which channel to listen in, and
 * who the bot has deafened (so nobody stays stuck if the bot restarts).
 */
export class Store {
  #path;
  #data = {};

  constructor(path) {
    this.#path = path;
    try {
      this.#data = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  guild(id) {
    return (this.#data[id] ??= { channelId: null, numbers: {}, deafened: [] });
  }

  guildIds() {
    return Object.keys(this.#data);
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

  isDeafened(guildId, userId) {
    return this.guild(guildId).deafened.includes(userId);
  }

  setDeafened(guildId, userId, on) {
    const guild = this.guild(guildId);
    guild.deafened = guild.deafened.filter((id) => id !== userId);
    if (on) guild.deafened.push(userId);
    this.save();
  }
}
