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
