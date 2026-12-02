## Project direction

- This is an early social-network prototype, not a production service. Dating and meeting are optional use cases. See [README.md](README.md) and [docs/roadmap.md](docs/roadmap.md) for current scope and gates.
- Build mobile-first and accessible. Use Astro for pages, Lit custom elements for necessary client interactivity, and Open Props for CSS tokens and themes when those dependencies are added. Keep dependencies and abstractions small.
- Follow [docs/architecture.md](docs/architecture.md), [docs/identity.md](docs/identity.md), and [docs/privacy-safety.md](docs/privacy-safety.md). Proposed designs are not implemented guarantees; record material changes and their tradeoffs.
- Treat profiles, photos, messages, credentials, location, identifiers, and metadata as sensitive. Default to private, require explicit sharing, and never place personal data or secrets on a public chain or in logs.
- Do not invent cryptography or claim privacy, recovery, deletion, or decentralization guarantees that have not been verified. Use synthetic data until the real-user gates in the roadmap are met.
- Use pnpm; run `pnpm test` and `pnpm build`. Add focused tests as features are implemented. Never request or commit wallet seeds, private keys, provider tokens, or real user data.
- Use a separate `phase/<number>-<short-name>` branch for each phase, created from the agreed integration branch after the preceding work is integrated. Preserve uncommitted changes and do not push or merge without instruction.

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
