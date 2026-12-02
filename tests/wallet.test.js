import { test } from 'node:test';
import { deepStrictEqual } from 'node:assert/strict';
import { findCardanoWallets } from '../src/lib/wallet.js';

test('discovers only injected wallet providers', () => {
  const provider = { name: 'Test wallet', enable() {} };
  deepStrictEqual(findCardanoWallets({ test: provider, unrelated: {}, missing: null }), [
    { id: 'test', name: 'Test wallet', provider },
  ]);
  deepStrictEqual(findCardanoWallets(), []);
});

test('uses the provider identifier when a wallet has no name', () => {
  const provider = { enable() {} };
  deepStrictEqual(findCardanoWallets({ example: provider }), [
    { id: 'example', name: 'example', provider },
  ]);
});