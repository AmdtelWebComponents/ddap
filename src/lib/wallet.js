export function findCardanoWallets(providers = {}) {
  return Object.entries(providers)
    .filter(([, provider]) => provider && typeof provider.enable === 'function')
    .map(([id, provider]) => ({ id, name: typeof provider.name === 'string' ? provider.name : id, provider }));
}