import { test } from 'node:test';
import { deepStrictEqual, notStrictEqual } from 'node:assert/strict';
import { emptyProfile } from '../src/lib/profile.js';

test('creates independent empty profile drafts', () => {
  const first = emptyProfile();
  const second = emptyProfile();
  deepStrictEqual(first, { name: '', about: '', area: '' });
  notStrictEqual(first, second);
  first.name = 'Example';
  deepStrictEqual(second, { name: '', about: '', area: '' });
});