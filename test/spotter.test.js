import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import OpusScript from 'opusscript';
import { Listener, loadSpotter } from '../src/spotter.js';

const FRAME = 320 * 2; // 20 ms of 16 kHz, 16-bit audio
const spotter = loadSpotter();

/** Encodes a clip to Opus packets, as Discord does, and plays it to a Listener. */
function hear(clip) {
  const pcm = readFileSync(new URL(`fixtures/${clip}.wav`, import.meta.url)).subarray(44);
  const encoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
  const heard = [];
  const listener = new Listener(spotter, (label) => heard.push(label));
  for (let i = 0; i + FRAME <= pcm.length; i += FRAME) {
    listener.packet(Buffer.from(encoder.encode(pcm.subarray(i, i + FRAME), FRAME / 2)));
  }
  listener.flush();
  listener.close();
  encoder.delete();
  return heard;
}

test('hears "deafen me"', () => assert.deepEqual(hear('deafen-me'), ['deafen_me']));
test('hears "undeafen me"', () => assert.deepEqual(hear('undeafen-me'), ['undeafen_me']));
test('hears "undeafen two"', () => assert.deepEqual(hear('undeafen-two'), ['back_2']));
test('hears "deafen four"', () => assert.deepEqual(hear('deafen-four'), ['back_4']));
test('is not fooled by "defend me"', () => assert.ok(!hear('defend-me').includes('deafen_me')));
test('ignores ordinary talk', () => assert.deepEqual(hear('chatter'), []));
