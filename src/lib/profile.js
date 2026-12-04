export const PROFILE_LIMITS = { displayName: 40, bio: 240, avatarUrl: 2048 };

export const emptyProfile = () => ({ displayName: '', avatarUrl: '', bio: '' });

export function profileFromForm(form) {
  const data = new FormData(form);
  return {
    displayName: String(data.get('displayName') || '').trim(),
    avatarUrl: String(data.get('avatarUrl') || '').trim(),
    bio: String(data.get('bio') || '').trim(),
  };
}

/**
 * Validates untrusted profile data (form input or decrypted vault contents).
 * @param {unknown} input
 * @param {{ requireDisplayName?: boolean }} [options]
 */
export function normalizeProfile(input, { requireDisplayName = true } = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const profile = {
    displayName: typeof source.displayName === 'string' ? source.displayName.trim() : '',
    avatarUrl: typeof source.avatarUrl === 'string' ? source.avatarUrl.trim() : '',
    bio: typeof source.bio === 'string' ? source.bio.trim() : '',
  };
  if (requireDisplayName && !profile.displayName) throw new Error('Please enter a display name.');
  if (profile.displayName.length > PROFILE_LIMITS.displayName) throw new Error('Display name is too long.');
  if (profile.bio.length > PROFILE_LIMITS.bio) throw new Error('Bio is too long.');
  if (profile.avatarUrl) {
    if (profile.avatarUrl.length > PROFILE_LIMITS.avatarUrl) throw new Error('Avatar URL is too long.');
    if (!isHttpsUrl(profile.avatarUrl)) throw new Error('Avatar must be an https:// web address.');
  }
  return profile;
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
