import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { handleCommand } from '../src/commands.js';
import { Store } from '../src/store.js';

let dir, store, gone, guild, brought;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'talked-'));
  store = new Store(join(dir, 'state.json'));
  gone = new Set();
  brought = [];
  guild = {
    id: 'g',
    members: {
      async fetch(id) {
        if (gone.has(id)) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
        return { voice: { channel: { id: 'quiet' } } };
      },
    },
  };
});
afterEach(() => rmSync(dir, { recursive: true }));

async function command(commandName, userId, options = {}) {
  let said;
  const reply = async (message) => (said = message.content ?? message);
  await handleCommand(
    {
      commandName, guild, user: { id: userId }, reply, editReply: reply,
      deferReply: async () => {},
      options: { getInteger: () => options.number, getUser: () => options.person ?? null, getChannel: () => options.channel ?? null },
    },
    { store, callFor: () => ({ bringBack: async (id) => brought.push(id) }) },
  );
  return said;
}

test('/number refuses a taken number and says who has it', async () => {
  await command('number', 'cade', { number: 4 });
  assert.match(await command('number', 'sam', { number: 4 }), /already taken by <@cade>/);
  assert.match(await command('numbers', 'sam'), /\*\*4\*\* <@cade>/);
});

test('/number frees the number of someone who left the server', async () => {
  await command('number', 'cade', { number: 4 });
  gone.add('cade');
  assert.match(await command('number', 'sam', { number: 4 }), /<@sam> is now number \*\*4\*\*/);
});

test('/undeafen brings someone back, and leaves people the bot did not deafen alone', async () => {
  assert.match(await command('undeafen', 'cade'), /haven't deafened/);
  store.setAway('g', 'cade', true);
  assert.match(await command('undeafen', 'sam', { person: { id: 'cade' } }), /<@cade> is back/);
  assert.deepEqual(brought, ['cade']);
});

test('the main and quiet channels cannot be the same', async () => {
  Object.assign(store.guild('g'), { channelId: 'main', quietChannelId: 'quiet' });
  assert.match(await command('quiet', 'cade', { channel: { id: 'main' } }), /Pick a different one/);
  assert.match(await command('join', 'cade'), /That's the quiet channel/);
});
