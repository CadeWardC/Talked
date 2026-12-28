import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Store } from '../src/store.js';

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'talked-'))));
afterEach(() => rmSync(dir, { recursive: true }));
const open = () => new Store(join(dir, 'data', 'state.json'));

test('two people cannot have the same number', () => {
  const store = open();
  assert.equal(store.claim('g', 'cade', 4), null);
  assert.equal(store.claim('g', 'sam', 4), 'cade');
  assert.equal(store.numberOf('g', 'sam'), null);
  assert.equal(store.numberOf('g', 'cade'), 4);
});

test('switching number frees the old one', () => {
  const store = open();
  store.claim('g', 'cade', 4);
  store.claim('g', 'cade', 1);
  assert.equal(store.claim('g', 'sam', 4), null);
});

test('servers do not share numbers', () => {
  const store = open();
  store.claim('g1', 'cade', 1);
  assert.equal(store.claim('g2', 'sam', 1), null);
});

test('numbers and deafened people survive a restart', () => {
  const store = open();
  store.claim('g', 'cade', 1);
  store.setDeafened('g', 'cade', true);
  const again = open();
  assert.equal(again.numberOf('g', 'cade'), 1);
  assert.equal(again.isDeafened('g', 'cade'), true);
  again.setDeafened('g', 'cade', false);
  assert.equal(open().isDeafened('g', 'cade'), false);
});
