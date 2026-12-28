import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide } from '../src/decide.js';

const run = (label, { deafened = [], numbers = { 2: 'sam' }, ...rest } = {}) =>
  decide({ label, speakerId: 'cade', numbers, isDeafened: (id) => deafened.includes(id), ...rest });

test('"deafen me" deafens the speaker', () => {
  assert.deepEqual(run('deafen_me'), { type: 'deafen', userId: 'cade' });
});

test('a deafened speaker comes back with either phrase', () => {
  const back = { type: 'undeafen', userId: 'cade' };
  assert.deepEqual(run('undeafen_me', { deafened: ['cade'] }), back);
  assert.deepEqual(run('deafen_me', { deafened: ['cade'] }), back);
});

test('"deafen me" twice in a row does not bounce', () => {
  assert.equal(run('deafen_me', { deafened: ['cade'], msSinceLastChange: 500 }), null);
});

test('"undeafen me" works straight away', () => {
  assert.equal(run('undeafen_me', { deafened: ['cade'], msSinceLastChange: 500 }).type, 'undeafen');
});

test('a number brings that person back and never deafens anyone', () => {
  assert.deepEqual(run('back_2', { deafened: ['sam'] }), { type: 'undeafen', userId: 'sam' });
  assert.equal(run('back_2'), null);
  assert.equal(run('back_3', { deafened: ['sam'] }), null);
});

test('"defend me" never deafens, but does bring back someone deafened', () => {
  assert.equal(run('defend_me'), null);
  assert.deepEqual(run('defend_me', { deafened: ['cade'] }), { type: 'undeafen', userId: 'cade' });
});

test('look-alike phrases do nothing', () => {
  assert.equal(run('ignore'), null);
  assert.equal(run('ignore', { deafened: ['cade'] }), null);
});
