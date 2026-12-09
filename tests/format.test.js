import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortenAddress } from '../src/lib/format.js';

test('shortens long addresses to head and tail with an ellipsis', () => {
  const address = 'addr_test1qpabcdefghijklmnopqrstuvwxyz0123456789';
  assert.equal(shortenAddress(address), 'addr_test1…456789');
});

test('leaves short values unchanged', () => {
  assert.equal(shortenAddress('addr1short'), 'addr1short');
  assert.equal(shortenAddress(''), '');
  assert.equal(shortenAddress(undefined), '');
});
