# DDAP

A proposed mobile-first social network where people control their identity, profiles, and what they share. Dating and meeting are optional use cases within a broader social experience. The intended stack is Astro, Lit web components, and Open Props, with Cardano wallet sign-in and an exploration of Midnight for privacy-preserving credentials and pseudonymous verification.

## Status

This repository contains an early Astro, Lit, and Open Props prototype, not a working dating or social service. Phases 1 to 3 are merged into `main`. Phase 4 work is on `phase/04-social-discovery`; discovery has not started. The vault is encrypted in the browser and stored on a backend you choose (Cloudflare R2 by default, an IPFS node, or local-only), with a signed Nostr event pointing to it:

- Cardano wallet sign-in through CIP-30 `signData` with a CIP-8 challenge, on mainnet and testnet. Signing is off-chain only; no transactions are sent. Verification is local only.
- Profile fields (display name, avatar URL, bio) in a passphrase-encrypted vault, one per wallet address. Contents are encrypted with ML-KEM-768 and AES-GCM before they leave the browser, stored on the chosen backend, and pointed to by a signed Nostr event. A device cache in IndexedDB allows unlock without a network; the network is checked in the background.
- The wallet view shows the connected wallet's name and a shortened vault address. The full address appears on hover or focus, with a copy button. A connection checklist shows each stage and opens when work is in progress or has failed.

The app has no application server. Vault writes go to the R2 bucket or Kubo node you configure, and reads go through the configured IPFS gateway and Nostr relays, which can observe request metadata. Not implemented: replay protection, discovery, chat, video, and Midnight. Use fictional details only; do not use this prototype for production or real personal data. A lost vault passphrase makes the vault unrecoverable.

Manually tested wallets: Lace, Nufi, Eternl, and Brave. Wallet support varies by browser and device; on mobile, try a compatible wallet's dApp browser. Disconnecting in the app only clears the page state; revoke permission through the wallet itself.

The initial direction is an invite-only prototype with an encrypted vault and Cardano wallet authentication. Public discovery and real-user testing are gated on privacy, recovery, abuse-prevention, and security decisions. Decentralized does not mean serverless: discovery, offline delivery, signaling, and relay services may still be necessary.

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

### Vault configuration

Create a `.env` file in the project root (it is gitignored). All keys are optional:

- `PUBLIC_IPFS_API_URL`: an operator-run Kubo API with write access. Optional when a remote upload service is configured (see below). Public gateways such as `https://ipfs.io` are read-only.
- `PUBLIC_IPFS_GATEWAY_URL`: the read gateway (default `https://ipfs.io`), or a comma-separated list. Dedicated `*.mypinata.cloud` gateways are tried first, then the other configured gateways, then `ipfs.io`, `dweb.link`, `w3s.link`, and `gateway.pinata.cloud`. Public gateways are unreliable from the browser: they often lack CORS headers for app origins or rate limit, so a dedicated gateway (or a local Kubo) is needed for reliable reads when no local node is running. `recoverByCid` opens a vault from its CID with the wallet and passphrase, skipping the Nostr pointer and writing nothing.
- `PUBLIC_NOSTR_RELAYS`: a comma-separated relay list that overrides the defaults in `src/lib/config.js`.

### Cloudflare R2 storage (recommended free-tier option)

Cloudflare R2 is the recommended default backend. Pick it in the vault panel's storage settings and enter the endpoint, region (default `auto`), bucket, access key ID, and secret access key. The app stores the encrypted packet in the bucket through its S3 API, signed with SigV4. The Nostr pointer then names the backend and object key (`{storage: 'r2', locator}`). Objects are named by the SHA-256 of the packet, so the bucket holds no wallet address or profile fields. Saves fail with a clear message until R2 is fully set up; they do not fall back to IPFS.

Local export is the offline fallback. Use the vault panel's backup section to download an encrypted backup file. It needs the passphrase to open and works without any remote backend. Import it on a device that has no copy of the vault. Choosing local-only keeps saves on this device and publishes nothing to the network.

Setup (free tier; check Cloudflare's current R2 limits before relying on it). The storage settings panel has a full guide with the exact CORS JSON and a table that maps each Closeby field to its Cloudflare label.

1. In the Cloudflare dashboard, open R2 Object Storage and create a private bucket, for example `closeby-vaults`. Do not enable public access.
2. Note your account ID. The S3 endpoint is `https://<account-id>.r2.cloudflarestorage.com`, and the region is `auto`.
3. Under R2, create an API token with Object Read and Write, limited to that bucket. Copy the Access Key ID and the Secret Access Key. The secret is shown once.
4. In the bucket settings, add a CORS policy that allows your app origin (for example `http://localhost:4321` and your deployed https origin), methods `GET` and `PUT` (add `HEAD` if needed), and allowed headers `authorization`, `content-type`, `x-amz-content-sha256`, and `x-amz-date`.

The credentials are user secrets. They are entered on each device and kept in that browser's `localStorage` in plaintext, never in `PUBLIC_*` variables, the build, or the encrypted vault. Use a token scoped to one bucket, and remove it from the settings panel on shared devices.

Limits: after each successful save the app deletes the superseded R2 object, best-effort; if that delete fails, the old packet stays until you remove it in the dashboard. Deleting a vault writes a tombstone that hides it from every device and removes the current R2 object when it can. Another device whose cache still points to a removed object may fail to read until it reconciles. A lost passphrase still makes the vault unrecoverable.

### Optional remote upload (no local Kubo)

Every save also mirrors the encrypted packet to the first enabled upload service. Kubo is canonical when it accepts the write, so the pointer uses its CID. When Kubo is missing or rejects the write, the backup CID is used. A backup CID that differs from Kubo's is reported as not in sync, and a failed backup does not block a save that Kubo accepted. Pinata uploads go into a public group named `closeby-vault`, which is created on first use. If the group call fails, the file is still uploaded without a group.

- Pinata: uploads to `https://uploads.pinata.cloud/v3/files` with a JWT that has upload scope. A pin-only token does not work for upload.
- Filebase: upload is not supported. Its upload API is S3-compatible (SigV4 with access and secret keys), so the service is reported as skipped.
- Browser requests to the upload endpoint may be blocked by CORS. This is unverified against the live API.
- The service that accepted the upload is not asked to pin the same CID again, so Pinata pin-by-CID (paid tier) is skipped after a Pinata upload. Other enabled services still pin. Pin failures never block the pointer.

### Optional remote pinning

After a vault is uploaded to Kubo, the app can ask one or more remote IPFS Pinning Services to pin the CID so it stays available when your node is offline. In the vault panel, add services to a list, each with a name, endpoint, and access token. Enable or disable a service, or remove it, at any time.

Presets fill the name and endpoint only; you still enter the token:

- Pinata: endpoint `https://api.pinata.cloud/psa`, token is a JWT from an API key.
- Filebase: endpoint `https://api.filebase.io/v1/ipfs`, token is an access token for one bucket.

Enter the service root. The app adds `/pins` itself, so an endpoint ending in `/pins` is rejected.

- Each save pins to every enabled service except the one that accepted the upload. Results are listed per service with the HTTP status, a short body excerpt, and a hint. Failures are logged to the console in the dev server.
- Services are stored only in this browser's `localStorage` (key `closeby-pin-services`), never in the encrypted vault or the build. Any script running on this origin can read the tokens, so use tokens limited to pinning and remove them on shared devices. Services from the earlier single-endpoint prototype (`closeby-pin-service`) are not migrated.
- Browsers may block direct calls from this origin to a provider's API (CORS). Such failures show as "could not be reached"; this is a browser limitation, not a bad token.
- A pin failure does not block saving. If some services fail, the state is partial; other devices may not be able to load the vault until a service pins it.
- Each successful save asks the Kubo node and each enabled pinning service to unpin the superseded CID, best-effort. Copies may remain on other IPFS nodes, and deleting the vault unpins the current CID the same way.

Live checks against real relays and the configured Kubo node run with `pnpm run test:live`. They are not part of `pnpm test`.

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
