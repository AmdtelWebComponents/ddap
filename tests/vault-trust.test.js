import { test } from 'node:test';
import { ok, strictEqual } from 'node:assert/strict';
import { describeVaultTrust } from '../src/lib/vault-trust.js';

test('marks network-confirmed reads as trusted', () => {
  const trust = describeVaultTrust({ trusted: true });
  strictEqual(trust.trusted, true);
  strictEqual(trust.text, 'Confirmed by Nostr and IPFS.');
});

test('marks local-cache reads as untrusted and includes the notice', () => {
  const trust = describeVaultTrust({ trusted: false, notice: 'Showing a local copy.' });
  strictEqual(trust.trusted, false);
  ok(trust.text.startsWith('Local copy only'));
  ok(trust.text.endsWith('Showing a local copy.'));
});
