export class VaultNotFoundError extends Error {
  constructor(message = 'No vault found for this wallet.') {
    super(message);
    this.name = 'VaultNotFoundError';
  }
}

export class VaultDataNotFoundError extends Error {
  constructor(message = 'Vault data not found on IPFS.') {
    super(message);
    this.name = 'VaultDataNotFoundError';
  }
}

export class VaultUnavailableError extends Error {
  constructor(message = 'The Nostr relay could not be reached. Try again later.') {
    super(message);
    this.name = 'VaultUnavailableError';
  }
}

export class VaultPublishError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VaultPublishError';
  }
}

/** The passphrase, wallet address, or wallet key does not open this packet, or the packet was altered. */
export class WrongPassphraseError extends Error {
  constructor(message = 'Could not open the vault. Check the passphrase and the wallet address.') {
    super(message);
    this.name = 'WrongPassphraseError';
  }
}

/** The packet is truncated or uses an unknown format version. Retrying with another passphrase will not help. */
export class CorruptPacketError extends Error {
  constructor(message = 'The vault packet is corrupt or uses an unsupported format.') {
    super(message);
    this.name = 'CorruptPacketError';
  }
}
