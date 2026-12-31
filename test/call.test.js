import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { Call } from '../src/call.js';
import { Store } from '../src/store.js';

let dir, store, call, voice, quietReady, failEdits, edits;

/** Changes someone's voice state and tells the Call about it, as Discord does. */
function change(id, changes) {
  const before = voice.get(id) ?? { id, channelId: null, serverDeaf: false };
  const after = { ...before, ...changes };
  voice.set(id, after);
  return call.voiceChanged(before, after);
}
const join_ = (id, channelId) => change(id, { channelId });
/** Lets events caused by the bot's own changes finish. */
const settled = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};
async function say(id, label) {
  mock.timers.tick(5000); // well past the cooldown
  await call.heard(id, label);
  await settled();
}
const state = (id) => {
  const { channelId, serverDeaf } = voice.get(id);
  return `${channelId}${serverDeaf ? ' deaf' : ''}`;
};

beforeEach(async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  dir = mkdtempSync(join(tmpdir(), 'talked-'));
  store = new Store(join(dir, 'state.json'));
  voice = new Map();
  edits = [];
  quietReady = true;
  failEdits = false;
  Object.assign(store.guild('g'), {
    channelId: 'main', quietChannelId: 'quiet', numbers: { 1: 'cade', 2: 'sam' },
  });
  const guild = {
    id: 'g',
    voiceStates: { cache: voice },
    members: {
      async edit(id, { channel, deaf }) {
        if (failEdits) throw new Error('Missing Permissions');
        edits.push({ id, channel, deaf });
        change(id, { ...(channel && { channelId: channel }), ...(deaf !== undefined && { serverDeaf: deaf }) });
      },
    },
  };
  call = new Call({ guild, store, quietReady: () => quietReady, isBot: (id) => id === 'bot2' });
  await join_('bot2', 'quiet');
  for (const id of ['cade', 'sam', 'alex']) await join_(id, 'main');
});
afterEach(() => {
  mock.timers.reset();
  rmSync(dir, { recursive: true });
});

test('going away alone moves you, without deafening; "undeafen me" brings you back', async () => {
  await say('cade', 'deafen_me');
  assert.equal(state('cade'), 'quiet');
  await say('cade', 'undeafen_me');
  assert.equal(state('cade'), 'main');
  assert.equal(store.isAway('g', 'cade'), false);
});

test('people sharing the quiet channel are deafened, and the last one is not', async () => {
  await say('cade', 'deafen_me');
  await say('sam', 'deafen_me');
  assert.equal(state('cade'), 'quiet deaf');
  assert.equal(state('sam'), 'quiet deaf');
  await say('cade', 'undeafen_me');
  assert.equal(state('cade'), 'main');
  assert.equal(state('sam'), 'quiet');
});

test('the second person arrives already deafened', async () => {
  await say('cade', 'deafen_me');
  edits.length = 0;
  await say('sam', 'deafen_me');
  assert.deepEqual(edits[0], { id: 'sam', channel: 'quiet', deaf: true });
});

test('two people going away at the same moment both end up deafened', async () => {
  mock.timers.tick(5000);
  await Promise.all([call.heard('cade', 'deafen_me'), call.heard('sam', 'deafen_me')]);
  await settled();
  assert.equal(state('cade'), 'quiet deaf');
  assert.equal(state('sam'), 'quiet deaf');
});

test('a friend can bring you back by number', async () => {
  await say('sam', 'deafen_me');
  await say('alex', 'back_2');
  assert.equal(state('sam'), 'main');
});

test('leaving the quiet channel by hand brings you back', async () => {
  await say('cade', 'deafen_me');
  await say('sam', 'deafen_me');
  await join_('cade', 'main');
  await settled();
  assert.equal(state('cade'), 'main');
  assert.equal(state('sam'), 'quiet');
  assert.equal(store.isAway('g', 'cade'), false);
});

test('someone who hung up while deafened is undeafened when they rejoin', async () => {
  await say('cade', 'deafen_me');
  await say('sam', 'deafen_me');
  await join_('cade', null);
  await settled();
  assert.equal(await call.bringBack('cade'), false);
  await join_('cade', 'main');
  await settled();
  assert.equal(state('cade'), 'main');
});

test('someone who walks into the quiet channel is never deafened', async () => {
  await say('cade', 'deafen_me');
  await join_('alex', 'quiet');
  await settled();
  assert.equal(state('alex'), 'quiet');
  assert.equal(state('cade'), 'quiet deaf');
});

test('without the second bot, you are deafened where you are', async () => {
  quietReady = false;
  await say('cade', 'deafen_me');
  assert.equal(state('cade'), 'main deaf');
  await say('cade', 'undeafen_me');
  assert.equal(state('cade'), 'main');
});

test('being undeafened by hand in the main channel counts as coming back', async () => {
  quietReady = false;
  await say('cade', 'deafen_me');
  await change('cade', { serverDeaf: false });
  assert.equal(store.isAway('g', 'cade'), false);
});

test('a move that fails is not remembered', async () => {
  failEdits = true;
  await assert.rejects(call.sendAway('cade'));
  assert.equal(store.isAway('g', 'cade'), false);
  failEdits = false;
  await say('cade', 'deafen_me');
  assert.equal(state('cade'), 'quiet');
});

test('bringing everyone back empties the quiet channel', async () => {
  await say('cade', 'deafen_me');
  await say('sam', 'deafen_me');
  await call.bringEveryoneBack();
  await settled();
  assert.deepEqual([state('cade'), state('sam')], ['main', 'main']);
});
