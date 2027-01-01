import { test } from 'node:test';
import { ok, rejects, strictEqual } from 'node:assert/strict';
import { passphraseProblem } from '../src/lib/passphrase-strength.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';

test('rejects passphrases with too few distinct characters', () => {
  ok(passphraseProblem('aaaaaaaaaaaaaaaa').includes('varied'));
  strictEqual(passphraseProblem('correct horse battery'), null);
});

test('rejects a common passphrase regardless of case and spaces', () => {
  ok(/too common/.test(passphraseProblem('Password  1234')));
});

test('saving with a weak passphrase is refused before anything is published', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = new VaultStorageService({ signer: wallet, pointers: network.pointers, ipfs: network.ipfs, retryDelaysMs: [] });
  await rejects(
    service.encryptAndPublish({ profile: { displayName: 'Ada', avatarUrl: '', bio: '' } }, wallet.address, 'aaaaaaaaaaaa'),
    /varied/,
  );
  strictEqual(network.events().length, 0);
});
