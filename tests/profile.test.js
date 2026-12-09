import { test } from 'node:test';
import { deepStrictEqual, match, notStrictEqual, strictEqual, throws } from 'node:assert/strict';
import { avatarSizeWarning, emptyProfile, normalizeProfile } from '../src/lib/profile.js';

test('creates independent empty profile drafts', () => {
  const first = emptyProfile();
  const second = emptyProfile();
  deepStrictEqual(first, { displayName: '', avatarUrl: '', bio: '' });
  notStrictEqual(first, second);
  first.displayName = 'Example';
  deepStrictEqual(second, { displayName: '', avatarUrl: '', bio: '' });
});

test('accepts avatars within the display size limit', () => {
  strictEqual(avatarSizeWarning(512, 512), null);
  strictEqual(avatarSizeWarning(200, 300), null);
});

test('warns about avatars larger than the display size limit', () => {
  match(avatarSizeWarning(2048, 1536), /2048×1536px.*slow the page.*about 256px/);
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