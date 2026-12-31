import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Room } from '../src/room.js';

test('two bots can sit in different channels of the same server', () => {
  const sent = [];
  const guildFor = (botId) => ({
    id: 'g',
    client: { user: { id: botId } },
    members: { cache: new Map() },
    voiceAdapterCreator: () => ({
      sendPayload: ({ d }) => sent.push(`${botId}:${d.channel_id}`),
      destroy() {},
    }),
  });
  const main = new Room({ guild: guildFor('bot1'), channelId: 'main', spotter: null, onPhrase() {} });
  const quiet = new Room({ guild: guildFor('bot2'), channelId: 'quiet', spotter: null, onPhrase() {} });
  assert.deepEqual(sent, ['bot1:main', 'bot2:quiet']);
  quiet.close();
  assert.equal(quiet.closed, true);
  assert.equal(main.closed, false);
  main.close();
});
