import { test } from 'node:test';
import { deepStrictEqual, notStrictEqual, throws } from 'node:assert/strict';
import { emptyProfile, normalizeProfile } from '../src/lib/profile.js';

test('creates independent empty profile drafts', () => {
  const first = emptyProfile();
  const second = emptyProfile();
  deepStrictEqual(first, { displayName: '', avatarUrl: '', bio: '' });
  notStrictEqual(first, second);
  first.displayName = 'Example';
  deepStrictEqual(second, { displayName: '', avatarUrl: '', bio: '' });
});

test('normalizes a valid profile and trims text', () => {
  deepStrictEqual(
    normalizeProfile({ displayName: '  Ada  ', avatarUrl: 'https://example.com/a.png', bio: ' Hi ' }),
    { displayName: 'Ada', avatarUrl: 'https://example.com/a.png', bio: 'Hi' },
  );
});

test('requires a display name by default', () => {
  throws(() => normalizeProfile({ displayName: '   ', avatarUrl: '', bio: '' }));
  deepStrictEqual(normalizeProfile({ displayName: '', avatarUrl: '', bio: '' }, { requireDisplayName: false }), emptyProfile());
});

test('rejects non-https avatar URLs and oversized bios', () => {
  throws(() => normalizeProfile({ displayName: 'Ada', avatarUrl: 'http://example.com/a.png', bio: '' }));
  throws(() => normalizeProfile({ displayName: 'Ada', avatarUrl: '', bio: 'x'.repeat(241) }));
});