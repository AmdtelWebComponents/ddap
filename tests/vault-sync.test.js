import { test } from 'node:test';
import { ok, strictEqual } from 'node:assert/strict';
import { canWrite, canWriteAnyway, writeBlockedReason, WRITE_ANYWAY_PHRASE } from '../src/lib/vault-sync.js';

test('writes are allowed only when synced or creating with no pending change', () => {
  ok(canWrite({ syncState: 'synced', pendingWrite: false }));
  ok(canWrite({ syncState: 'none', pendingWrite: false }));
  ok(!canWrite({ syncState: 'synced', pendingWrite: true }));
  ok(!canWrite({ syncState: 'checking', pendingWrite: false }));
  ok(!canWrite({ syncState: 'local-only', pendingWrite: false }));
  ok(!canWrite({ syncState: 'unreadable', pendingWrite: false }));
});

test('blocked reasons match the sync state', () => {
  strictEqual(writeBlockedReason({ syncState: 'synced', pendingWrite: false }), '');
  strictEqual(writeBlockedReason({ syncState: 'checking', pendingWrite: false }), 'Checking the network before saving.');
  strictEqual(writeBlockedReason({ syncState: 'unreadable', pendingWrite: false }), 'The network copy cannot be opened with this passphrase. Saving is locked.');
  strictEqual(writeBlockedReason({ syncState: 'local-only', pendingWrite: true }), 'An unpublished change is waiting to sync. Saving is locked until it publishes.');
  strictEqual(writeBlockedReason({ syncState: 'local-only', pendingWrite: false }), 'Network is unreachable. Retry sync before saving.');
});

test('write anyway requires local-only state with a local copy', () => {
  ok(canWriteAnyway({ syncState: 'local-only', hasLocalCopy: true }));
  ok(!canWriteAnyway({ syncState: 'local-only', hasLocalCopy: false }));
  ok(!canWriteAnyway({ syncState: 'unreadable', hasLocalCopy: true }));
  ok(!canWriteAnyway({ syncState: 'synced', hasLocalCopy: true }));
  strictEqual(WRITE_ANYWAY_PHRASE, 'WRITE ANYWAY');
});
