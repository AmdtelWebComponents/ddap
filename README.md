# DDAP

A proposed mobile-first social network where people control their identity, profiles, and what they share. Dating and meeting are optional use cases within a broader social experience. The intended stack is Astro, Lit web components, and Open Props, with Cardano wallet sign-in and an exploration of Midnight for privacy-preserving credentials and pseudonymous verification.

## Status

This repository contains an early Astro, Lit, and Open Props prototype, not a working dating service. The dashboard can detect and request permission from injected CIP-30 Cardano wallets; it does not sign a challenge, authenticate an account, or persist a wallet session. A profile draft exists only in page memory, is not encrypted, and disappears on refresh. Use fictional details only; do not use this prototype for production.

Encrypted storage, verified wallet authentication, discovery, chat, video, and Midnight are not implemented. Wallet support varies by browser and device; on mobile, try a compatible wallet's dApp browser. Disconnecting in the app only clears the page state; revoke permission through the wallet itself.

The initial direction is an invite-only prototype with a local encrypted vault and Cardano wallet authentication. Public discovery and real-user testing are gated on privacy, recovery, abuse-prevention, and security decisions. Decentralized does not mean serverless: discovery, offline delivery, signaling, and relay services may still be necessary.

## Development

Requires Node.js `>=22.23.4` and pnpm. From the project root:

```sh
pnpm install
pnpm dev
pnpm test
pnpm build
pnpm preview
```

The development server normally runs at `http://localhost:4321`. `pnpm test` runs the focused Node tests; there is currently no lint script.

### Background dev server

Start the server in the background with `pnpm astro dev --background`. A background server keeps running after its terminal closes, so check and stop it before ending a session:

```sh
pnpm astro dev status   # reports whether a background server is running, with its PID and URL
pnpm astro dev stop     # stops the background server
pnpm astro dev logs --follow   # streams its logs
```

To confirm nothing still listens on port 4321 (Linux), run `ss -ltnp 'sport = :4321'`; empty output means the port is free. On macOS, use `lsof -i :4321`. A server started with `pnpm dev` runs in the foreground and stops with Ctrl+C.

Use `--host` only for local LAN prototyping (`pnpm astro dev --host --background`). LAN HTTP is not suitable for production wallet authentication or real personal data. See [AGENTS.md](AGENTS.md) for agent guidance.

The dashboard photo is hosted locally and sourced from [Unsplash](https://unsplash.com/).

## Planning documents

- [Roadmap](docs/roadmap.md): phases, acceptance criteria, release gates, and initial work.
- [Architecture and options](docs/architecture.md): onboarding, identity, encrypted storage, discovery, messaging, video, and tradeoffs.
- [Identity and trust](docs/identity.md): pseudonymous profiles, selective disclosure, peer attestations, and research gates.
- [Privacy and safety](docs/privacy-safety.md): threat model, sharing, location, abuse handling, and launch checks.
- [Agent guidance](AGENTS.md): project-wide development instructions and official Astro references.

All proposed choices are subject to validation; the documents distinguish design targets from functionality that exists today.
