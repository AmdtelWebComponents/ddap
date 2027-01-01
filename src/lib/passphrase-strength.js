// Rejects a few trivially guessable passphrases. Not a breached-password check.
const COMMON_PASSPHRASES = new Set([
  'passwordpassword',
  'password1234',
  'iloveyou1234',
  'letmein12345',
  'welcome12345',
  'qwertyuiopas',
  'abcdefghijkl',
  '123456789012',
  '111111111111',
  '000000000000',
]);

/**
 * @param {string} passphrase
 * @returns {string | null} a user-facing problem, or null when the passphrase passes these checks
 */
export function passphraseProblem(passphrase) {
  const distinct = new Set(passphrase).size;
  if (distinct < 4) return 'Use a passphrase with more varied characters.';
  if (COMMON_PASSPHRASES.has(passphrase.toLowerCase().replace(/\s+/g, ''))) {
    return 'This passphrase is too common. Choose a less predictable one.';
  }
  return null;
}
