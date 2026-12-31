# DDAP Project Instructions

## Handoff: Current State

- Product direction: a mobile-first social network for user-controlled profiles and sharing. Dating and meeting are optional use cases.
- Integration branch is `main`; phases 1 to 3 are merged (PRs #1 to #3). Phase 4 work is on `phase/04-social-discovery`: storage backends and wallet and profile UX are done there; discovery has not started. Preserve user changes; do not push or merge unless asked.
- The prototype has an Astro `BaseLayout.astro`, an `AppRoot.astro` mount, a Lit app controller, separate home/profile/wallet/shell view modules, shared profile and CIP-30 wallet-discovery helpers, Open Props, and focused Node tests.
- Phase 2 (`phase/02-wallet-vault`): wallet connection works on testnet and mainnet (signing is off-chain only; no transactions), tested manually with Lace, Nufi, Eternl, and Brave. It uses a CIP-30 `signData` CIP-8 challenge, verified locally with Ed25519 and the payment key hash. `signData` receives the bech32 form of the address; the hex form is used for verification. The app has no application server; do not add server routes without a design review.
- Profiles (`displayName`, `avatarUrl`, `bio`) live in an encrypted vault on a user-chosen backend: Cloudflare R2 by default, an IPFS node, or local-only (`src/lib/vault-storage-service.js`). Contents are encrypted with ML-KEM-768 and AES-GCM; keys derive from the wallet `signData` signature, which is the root of trust. The stored object (R2 key or IPFS CID) is pointed to by a signed Nostr event (kind 30078, d-tag `closeby-vault`). An IndexedDB device cache allows unlock offline and is reconciled in the background. A local encrypted backup (`closeby-vault-backup.json`) can be exported and imported; it holds only ciphertext and needs the passphrase. This reverses the earlier removal of the `.enc` export. A lost passphrase makes the vault unrecoverable. Each wallet address has its own vault.
- UI: the vault panel shows the wallet name, a shortened vault address with the full address on hover or focus, and a copy button (`copyText`). The connection checklist (`src/lib/connect-steps.js`) is collapsed unless work is in progress or has failed. `Write anyway` requires typing a phrase and is offered only when sync is `local-only` (network unreachable) and this device has a copy.
- Each wallet address is a separate identity with its own vault. Profiles are not linked across wallets.
- Avatars: `avatarUrl` must be https. `src/components/views/avatar.js` renders it in the profile card and topbar. The profile form shows an advisory when an image exceeds 512px per side (`avatarSizeWarning` in `src/lib/profile.js`); it does not block saving. The app stores no image files.
- No privacy-preserving identity, anonymous verification, peer attestations, social discovery, chat, video, or production service is implemented. Use fictional profile data only; never log or store wallet keys.
- Continue from [docs/roadmap.md](../docs/roadmap.md). Phase 4 is roadmap section 4 (consent-based discovery); its open decisions are listed there. Server-side challenge issuance and replay tracking are not implemented. Live relay and Kubo checks run with `pnpm run test:live`, not `pnpm test`.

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