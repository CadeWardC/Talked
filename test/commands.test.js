import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { handleCommand } from '../src/commands.js';
import { deafen, undeafen } from '../src/room.js';
import { Store } from '../src/store.js';

let dir, store, voice, gone, guild;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'talked-'));
  store = new Store(join(dir, 'state.json'));
  voice = {};
  gone = new Set();
  guild = {
    id: 'g',
    members: {
      async fetch(id) {
        if (gone.has(id)) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
        return {
          voice: (voice[id] ??= {
            channelId: 'c',
            deaf: false,
            async setDeaf(on) {
              if (this.fail) throw new Error('Missing Permissions');
              this.deaf = on;
            },
          }),
        };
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
      options: { getInteger: () => options.number, getUser: () => options.person ?? null },
    },
    { store },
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
  await deafen(guild, store, 'cade');
  assert.equal(voice.cade.deaf, true);
  await command('undeafen', 'sam', { person: { id: 'cade' } });
  assert.equal(voice.cade.deaf, false);
  assert.equal(store.isDeafened('g', 'cade'), false);
});

test('a failed deafen is not remembered', async () => {
  await guild.members.fetch('cade');
  voice.cade.fail = true;
  await assert.rejects(deafen(guild, store, 'cade'));
  assert.equal(store.isDeafened('g', 'cade'), false);
});

test('someone who left voice stays on the list until they are back', async () => {
  await deafen(guild, store, 'cade');
  voice.cade.channelId = null;
  assert.equal(await undeafen(guild, store, 'cade'), false);
  assert.equal(store.isDeafened('g', 'cade'), true);
});
