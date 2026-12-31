import { test } from 'node:test';
import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import { finalizeEvent, generateSecretKey, verifyEvent } from 'nostr-tools';
import { bech32FromAddress, bytesFromHex, challengePayloadHex, verifyChallengeSignature } from '../src/lib/cardano-auth.js';
import { decodeCbor } from '../src/lib/cbor.js';
import { createIpfsStore } from '../src/lib/ipfs-transport.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { POINTER_D_TAG, POINTER_KIND, POINTER_VERSION } from '../src/lib/nostr-pointer.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { deriveNostrKeys, deriveVaultRoot, vaultKeyMessage } from '../src/lib/vault-keys.js';
import { wipe } from '../src/lib/bytes.js';
import { VaultDataNotFoundError, VaultNotFoundError, VaultPublishError, VaultUnavailableError, WrongPassphraseError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

function serviceFor(wallet, network, options = {}) {
  return new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    retryDelaysMs: [],
    ...options,
  });
}

// Mirrors the service derivation so tests can check the npub and event author.
async function npubFor(wallet) {
  const bech32 = bech32FromAddress(wallet.address);
  const message = vaultKeyMessage(bech32);
  const signature = await wallet.signData(bech32, challengePayloadHex(message));
  verifyChallengeSignature({ address: wallet.address, message, expiresAt: Infinity, signature });
  const root = await deriveVaultRoot(decodeCbor(bytesFromHex(signature.signature))[3]);
  return (await deriveNostrKeys(root)).publicKey;
}

test('publishes an encrypted vault and resolves it on a fresh device with the same wallet', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(published.revision, 1);

  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'nostr-ipfs');
  strictEqual(resolved.trusted, true);
  strictEqual(resolved.cid, published.cid);
  strictEqual(JSON.stringify(resolved.vault), JSON.stringify(vault));
});

test('reports the gateway that served the packet on the blob step', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);

  const steps = [];
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase, {
    onStep: (id, status, detail) => steps.push({ id, status, detail }),
  });
  deepStrictEqual(resolved.retrieval, { gateway: 'https://gateway.test', dedicated: false });
  deepStrictEqual(steps.find((step) => step.id === 'blob' && step.status === 'success').detail, { gateway: 'https://gateway.test', dedicated: false });
});

test('publishes a Nostr pointer signed by the derived npub with only the storage, locator, and version', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);

  const [event] = network.events();
  strictEqual(event.kind, POINTER_KIND);
  strictEqual(event.pubkey, await npubFor(wallet));
  strictEqual(event.pubkey, published.npub);
  ok(verifyEvent(event));
  ok(event.tags.some(([name, value]) => name === 'd' && value === POINTER_D_TAG));
  strictEqual(event.content, JSON.stringify({ storage: 'ipfs', locator: published.cid, version: POINTER_VERSION }));
});

test('never stores plaintext profile data on IPFS or in the event', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  ok(!Buffer.from(network.blob(published.cid)).includes(Buffer.from('Ada Example')));
  ok(!network.events()[0].content.includes('Ada'));
});

test('increments the revision on each publish', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  const second = await service.encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);
  strictEqual(second.revision, 2);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada v2');
  strictEqual(network.events().length, 1);
});

test('reports "No vault found for this wallet." when no Nostr event exists', async () => {
  const wallet = createFakeWallet(3);
  await rejects(serviceFor(wallet, createFakeNetwork()).resolveAndDecrypt(wallet.address, passphrase), (error) => {
    ok(error instanceof VaultNotFoundError);
    strictEqual(error.message, 'No vault found for this wallet.');
    return true;
  });
});

test('retries not-found lookups before giving up', async () => {
  const network = createFakeNetwork();
  let attempts = 0;
  const pointers = {
    fetchLatestPointer: async (publicKey) => { attempts += 1; return network.pointers.fetchLatestPointer(publicKey); },
  };
  const wallet = createFakeWallet(3);
  const service = new VaultStorageService({ signer: wallet, pointers, ipfs: network.ipfs, retryDelaysMs: [0, 0] });
  await rejects(service.resolveAndDecrypt(wallet.address, passphrase), VaultNotFoundError);
  strictEqual(attempts, 3);
});

test('reports "Vault data not found on IPFS." when the pointed-to CID cannot be fetched', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  network.dropBlob(published.cid);
  await rejects(serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase), (error) => {
    ok(error instanceof VaultDataNotFoundError);
    strictEqual(error.message, 'Vault data not found on IPFS.');
    return true;
  });
});

test('rejects the wrong passphrase on resolve', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await rejects(serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, 'wrong passphrase here'), WrongPassphraseError);
});

test('refuses to overwrite an existing vault with a different passphrase', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await rejects(
    serviceFor(createFakeWallet(1), network).encryptAndPublish(vault, wallet.address, 'another passphrase here'),
    VaultPublishError,
  );
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.revision, 1);
});

test('ignores forged pointer events from other keys', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  const attacker = generateSecretKey();
  network.injectEvent(finalizeEvent({
    kind: POINTER_KIND,
    created_at: Math.floor(Date.now() / 1000) + 100,
    tags: [['d', POINTER_D_TAG]],
    content: JSON.stringify({ storage: 'ipfs', locator: 'bafyattacker', version: POINTER_VERSION }),
  }, attacker));
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('reports a clear error when no relay is reachable and there is no local copy', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  network.setOffline(true);
  await rejects(serviceFor(wallet, network).resolveAndDecrypt(wallet.address, passphrase), VaultUnavailableError);
});

test('falls back to the local copy, marked untrusted, when the network is unavailable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  network.setOffline(true);
  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'local-cache');
  strictEqual(resolved.trusted, false);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('keeps a newer local revision while the relay copy lags behind', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  const laggingSnapshot = network.snapshot();
  await service.encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);
  network.restore(laggingSnapshot);

  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada v2');
  strictEqual(resolved.trusted, false);
});

test('keeps the encrypted copy locally when the relay rejects the pointer', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  network.setRejectWrites(true);
  await rejects(service.encryptAndPublish(vault, wallet.address, passphrase), VaultUnavailableError);
  network.setRejectWrites(false);
  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'local-cache');
  strictEqual(resolved.trusted, false);
});

test('reports that IPFS upload is not configured without an API URL', async () => {
  await rejects(createIpfsStore({ client: null }).add(new Uint8Array(1)), /No IPFS node is configured/);
});

test('resolve rejects a deleted vault and clears the local copy', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).deleteVault(wallet.address);

  await rejects(serviceFor(createFakeWallet(1), network, { cache }).resolveAndDecrypt(wallet.address, passphrase), (error) => {
    ok(error instanceof VaultNotFoundError);
    strictEqual(error.message, 'This vault was deleted.');
    return true;
  });
  strictEqual(await serviceFor(createFakeWallet(1), network, { cache }).readLocal(wallet.address, passphrase), null);
});

test('a same-revision pointer published later wins the tie', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache, now: () => 1_700_000_000_000 })
    .encryptAndPublish({ profile: { displayName: 'Early' } }, wallet.address, passphrase);
  // A second device with no local copy writes the same revision later.
  await serviceFor(createFakeWallet(1), network, { now: () => 1_700_000_100_000 })
    .encryptAndPublish({ profile: { displayName: 'Late' } }, wallet.address, passphrase, { force: true });

  const resolved = await serviceFor(createFakeWallet(1), network, { cache }).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.revision, 1);
  strictEqual(resolved.vault.profile.displayName, 'Late');
});

test('publishPending publishes a device-only change once the network copy is older', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { cache });
  await service.encryptAndPublish(vault, wallet.address, passphrase);

  network.setRejectWrites(true);
  await rejects(service.encryptAndPublish({ profile: { displayName: 'Ada offline' } }, wallet.address, passphrase), VaultUnavailableError);
  network.setRejectWrites(false);

  const result = await service.publishPending(wallet.address, passphrase, { profile: { displayName: 'Ada offline' } });
  strictEqual(result.state, 'synced');
  strictEqual(result.published, true);
  strictEqual(result.pending, false);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada offline');
});

test('different addresses derive different npubs and cannot read each other\'s vaults', async () => {
  const alice = createFakeWallet(1);
  const bob = createFakeWallet(2);
  const network = createFakeNetwork();
  await serviceFor(alice, network).encryptAndPublish(vault, alice.address, passphrase);

  ok(await npubFor(alice) !== await npubFor(bob));
  await rejects(serviceFor(bob, network).resolveAndDecrypt(bob.address, passphrase), VaultNotFoundError);
  const aliceResolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(alice.address, passphrase);
  strictEqual(aliceResolved.vault.profile.displayName, 'Ada Example');
});

test('deleting publishes a tombstone, reads as no vault, and clears the local copy', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network, { cache }).deleteVault(wallet.address);

  const [event] = network.events();
  strictEqual(event.kind, POINTER_KIND);
  strictEqual(event.content, JSON.stringify({ deleted: true, version: POINTER_VERSION }));
  ok(verifyEvent(event));
  await rejects(serviceFor(createFakeWallet(1), network, { cache }).resolveAndDecrypt(wallet.address, passphrase), VaultNotFoundError);
  network.setOffline(true);
  await rejects(serviceFor(createFakeWallet(1), network, { cache }).resolveAndDecrypt(wallet.address, passphrase), VaultUnavailableError);
});

test('a new vault after deletion starts at revision 1', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).deleteVault(wallet.address);

  const created = await serviceFor(createFakeWallet(1), network).encryptAndPublish({ profile: { displayName: 'Ada new' } }, wallet.address, 'a fresh passphrase');
  strictEqual(created.revision, 1);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, 'a fresh passphrase');
  strictEqual(resolved.vault.profile.displayName, 'Ada new');
});

test('hasVault reports existence, treats deletion as absent, and throws when offline', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  strictEqual(await serviceFor(wallet, network).hasVault(wallet.address), false);
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(await serviceFor(createFakeWallet(1), network).hasVault(wallet.address), true);
  await serviceFor(createFakeWallet(1), network).deleteVault(wallet.address);
  strictEqual(await serviceFor(createFakeWallet(1), network).hasVault(wallet.address), false);
  network.setOffline(true);
  await rejects(serviceFor(createFakeWallet(1), network).hasVault(wallet.address), VaultUnavailableError);
});

test('rejects short passphrases before deriving keys', async () => {
  const wallet = createFakeWallet(1);
  await rejects(serviceFor(wallet, createFakeNetwork()).encryptAndPublish(vault, wallet.address, 'short'), /at least 12 characters/);
});

test('signs the agreed vault key message wording', async () => {
  let signedHex;
  const wallet = createFakeWallet(1);
  const signer = {
    signData: (address, payloadHex) => {
      signedHex = payloadHex;
      return wallet.signData(address, payloadHex);
    },
  };
  await serviceFor(signer, createFakeNetwork()).encryptAndPublish(vault, wallet.address, passphrase);
  const message = Buffer.from(signedHex, 'hex').toString('utf8');
  ok(message.startsWith('Closeby vault key v1\n\nThis signature derives your private vault keys.'));
  strictEqual(message, vaultKeyMessage(bech32FromAddress(wallet.address)));
});

test('lock forgets derived keys so the next call derives them again', async () => {
  const wallet = createFakeWallet(1);
  let signCalls = 0;
  const signer = {
    signData: (address, payloadHex) => {
      signCalls += 1;
      return wallet.signData(address, payloadHex);
    },
  };
  const service = serviceFor(signer, createFakeNetwork());
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  await service.lock();
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(signCalls, 2);
});

test('destroy rejects later operations', async () => {
  const wallet = createFakeWallet(1);
  const service = serviceFor(wallet, createFakeNetwork());
  await service.destroy();
  await rejects(service.resolveAndDecrypt(wallet.address, passphrase), /destroyed/);
});

test('wipe zeroes every buffer it is given', () => {
  const a = new Uint8Array([1, 2, 3]);
  const b = new Uint8Array([4, 5]);
  wipe(a, undefined, b);
  deepStrictEqual([...a, ...b], [0, 0, 0, 0, 0]);
});
