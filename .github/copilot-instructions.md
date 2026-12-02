# DDAP Project Instructions

## Handoff: Current State

- Product direction: a mobile-first social network for user-controlled profiles and sharing. Dating and meeting are optional use cases.
- Current phase branch: `phase/01-app-foundation`; phase 1 is committed. Use a separate `phase/<number>-<short-name>` branch for each next phase, based on the agreed integration branch after prior work is integrated. Preserve user changes; do not push or merge unless asked.
- The prototype has an Astro `BaseLayout.astro`, an `AppRoot.astro` mount, a Lit app controller, separate home/profile/wallet/shell view modules, shared profile and CIP-30 wallet-discovery helpers, Open Props, and focused Node tests.
- Wallet connection requests CIP-30 permission and reads the network ID only. It does **not** sign an authentication challenge, create a verified login, or persist a wallet session. Profiles are in-memory demo drafts, not encrypted, and disappear on refresh. Use fictional data and test wallets only.
- No credentials, privacy-preserving identity, anonymous verification, peer attestations, encrypted vault, social discovery, chat, video, or production service is implemented.
- Continue from [docs/roadmap.md](../docs/roadmap.md). Next security-sensitive work is a test-network CIP-8 challenge-response and an independently keyed local vault/recovery design, following phase gates. Wallet connection is not login or vault recovery.

## Canonical Project Notes

- [README](../README.md): project overview, status, and commands.
- [Roadmap](../docs/roadmap.md): phases, exit criteria, release gates, and branch workflow.
- [Architecture](../docs/architecture.md): current boundaries and technical options.
- [Identity and trust](../docs/identity.md): pseudonymous personas, credential roles, selective disclosure, and peer attestations.
- [Privacy and safety](../docs/privacy-safety.md): threat model, location, consent, and abuse handling.
- Proposed designs are not shipped capabilities. Update relevant docs when architecture, identity claims, or risk assumptions change.

## Stack and Structure

- Use pnpm only and keep `pnpm-lock.yaml` in sync. Node.js requirement: `>=22.23.4`.
- Astro provides routes, document/layout composition, static rendering, and server-side boundaries. Use `.astro` components with props and slots for reusable markup.
- Lit custom elements provide browser interactivity. Register them from a bundled Astro `<script>`; do not assume Astro `client:*` directives hydrate Lit components.
- Keep reactive state in the owning Lit app/component. Extract focused view templates and reusable, framework-neutral data helpers into `src/lib/`. Add shared typed data shapes when a real cross-component contract needs them.
- Open Props provides design tokens; app tokens and responsive styles live in `src/styles/global.css`. Build mobile-first, accessibly, and respect reduced motion.
- Avoid adding Qwik, another framework, or a dependency without a documented need.

## Privacy and Identity Rules

- Default profiles, discovery, location, and sharing to private/off; require explicit, purpose-specific consent.
- Never log, commit, or publish wallet seeds, private keys, provider tokens, real-user data, profile content, or precise location. Never put personal data, profiles, or correlatable commitments on a public chain.
- A wallet proves control of a key, not legal identity, age, uniqueness, honesty, safety, or profile claims. A valid credential proves an issuer signed a claim; it does not prove that the claim is true.
- Keep identity credentials, pseudonymous personas, and peer attestations distinct. Do not claim anonymity or unlinkability unless the chosen protocol and deployment have been reviewed for metadata, identifier reuse, issuer/verifier collusion, replay, and sybil risks.
- Do not invent cryptography. Use maintained, reviewed implementations and synthetic data until roadmap release gates pass. Explain recovery and deletion limits honestly.

## Commands

```sh
pnpm install
pnpm dev
pnpm test
pnpm build
pnpm preview
```

Tests use Node's built-in test runner. For a managed LAN-accessible dev server use `pnpm astro dev --host --background`; manage it with `pnpm astro dev status` and `pnpm astro dev stop`. LAN HTTP is for local prototyping only, not production wallet authentication or real personal data.