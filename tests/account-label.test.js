import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAccountLabel, writeAccountLabel, ACCOUNT_LABEL_MAX_LENGTH } from '../src/lib/account-label.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('stores a label per address and reads it back', () => {
  const storage = memoryStorage();
  writeAccountLabel('addr1', 'Main account', storage);
  assert.equal(readAccountLabel('addr1', storage), 'Main account');
  assert.equal(readAccountLabel('addr2', storage), '');
});

test('trims and caps the label length', () => {
  const storage = memoryStorage();
  const saved = writeAccountLabel('addr1', `  ${'x'.repeat(100)}  `, storage);
  assert.equal(saved.length, ACCOUNT_LABEL_MAX_LENGTH);
  assert.equal(readAccountLabel('addr1', storage).length, ACCOUNT_LABEL_MAX_LENGTH);
});

test('an empty label removes the stored name', () => {
  const storage = memoryStorage();
  writeAccountLabel('addr1', 'Main', storage);
  writeAccountLabel('addr1', '   ', storage);
  assert.equal(readAccountLabel('addr1', storage), '');
});

test('does nothing without an address or storage', () => {
  assert.equal(readAccountLabel('', memoryStorage()), '');
  assert.equal(readAccountLabel('addr1', undefined), '');
  assert.equal(writeAccountLabel('', 'x', memoryStorage()), '');
});
