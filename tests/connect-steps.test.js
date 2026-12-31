import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONNECT_STEPS,
  emptySteps,
  failPendingSteps,
  hasStepActivity,
  hasStepError,
  setStep,
  describeRetrieval,
  publicGatewayNote,
} from '../src/lib/connect-steps.js';

test('starts with every stage idle, in display order', () => {
  const steps = emptySteps();
  assert.equal(Object.keys(steps).length, CONNECT_STEPS.length);
  assert.deepEqual(Object.keys(steps), CONNECT_STEPS.map(({ id }) => id));
  assert.equal(hasStepActivity(steps), false);
});

test('setStep returns a new object and ignores unknown stages', () => {
  const steps = emptySteps();
  const next = setStep(steps, 'keys', 'pending');
  assert.equal(next.keys, 'pending');
  assert.equal(steps.keys, 'idle');
  assert.equal(setStep(steps, 'not-a-stage', 'success'), steps);
});

test('a failure marks only the pending stage as errored', () => {
  let steps = setStep(emptySteps(), 'wallet', 'success');
  steps = setStep(steps, 'sign-in', 'pending');
  const failed = failPendingSteps(steps);
  assert.equal(failed['sign-in'], 'error');
  assert.equal(failed.wallet, 'success');
  assert.equal(hasStepError(failed), true);
  assert.equal(hasStepError(steps), false);
});

test('describes the serving gateway, or every failure, for the blob stage', () => {
  assert.equal(describeRetrieval({ gateway: 'https://x.mypinata.cloud', dedicated: true }), 'Retrieved via dedicated gateway (https://x.mypinata.cloud)');
  assert.equal(describeRetrieval({ gateway: 'https://ipfs.io', dedicated: false }), 'Retrieved via public gateway (https://ipfs.io)');
  assert.equal(describeRetrieval({ failures: [{ gateway: 'https://ipfs.io', reason: 'HTTP 429' }] }), 'All gateways failed: https://ipfs.io (HTTP 429)');
  assert.equal(describeRetrieval(null), '');
});

test('warns only when a public gateway served the vault', () => {
  assert.notEqual(publicGatewayNote({ gateway: 'https://ipfs.io', dedicated: false }), '');
  assert.equal(publicGatewayNote({ gateway: 'https://x.mypinata.cloud', dedicated: true }), '');
  assert.equal(publicGatewayNote(undefined), '');
});
