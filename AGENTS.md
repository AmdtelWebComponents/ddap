## Project direction

- This is an early social-network prototype, not a production service. Dating and meeting are optional use cases. See [README.md](README.md) and [docs/roadmap.md](docs/roadmap.md) for current scope and gates.
- Build mobile-first and accessible. Use Astro for pages, Lit custom elements for necessary client interactivity, and Open Props for CSS tokens and themes when those dependencies are added. Keep dependencies and abstractions small.
- Follow [docs/architecture.md](docs/architecture.md), [docs/identity.md](docs/identity.md), and [docs/privacy-safety.md](docs/privacy-safety.md). Proposed designs are not implemented guarantees; record material changes and their tradeoffs.
- Treat profiles, photos, messages, credentials, location, identifiers, and metadata as sensitive. Default to private, require explicit sharing, and never place personal data or secrets on a public chain or in logs.
- Do not invent cryptography or claim privacy, recovery, deletion, or decentralization guarantees that have not been verified. Use synthetic data until the real-user gates in the roadmap are met.
- Use pnpm; run `pnpm test` and `pnpm build`. Add focused tests as features are implemented. Never request or commit wallet seeds, private keys, provider tokens, or real user data.
- Use a separate `phase/<number>-<short-name>` branch for each phase, created from the agreed integration branch after the preceding work is integrated. Preserve uncommitted changes and do not push or merge without instruction.
- Vault security: the wallet `signData` signature is the root of trust. Anyone who tricks a user into signing the exact vault message gets the vault keys, so only sign it on the official app. The Nostr identity (secp256k1) is classical and public; only vault contents use ML-KEM. Changing the vault message or KDF labels changes every derived key.
- Vault config (`src/lib/config.js`): `PUBLIC_IPFS_API_URL` is an operator-run Kubo API with write access. Public gateways such as `https://ipfs.io` are read-only and cannot store a vault. `PUBLIC_NOSTR_RELAYS` overrides the relay list. Vault storage has three choices set in the storage panel: Cloudflare R2 (default, bucket owned by the user), an IPFS node, or local-only. A signed Nostr event points to the stored object (R2 key or IPFS CID). Adding a backend requires updating [docs/privacy-safety.md](docs/privacy-safety.md) and the R2 or IPFS notes in the README.
- Live checks: `pnpm run test:live` hits real relays and the configured Kubo node. Not part of `pnpm test`. The POSIX `VAR=1 cmd` form does not work in Windows cmd; set the variable first.

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
