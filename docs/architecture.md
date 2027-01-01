# Architecture and technology options

This is a proposal, not an implementation or a security guarantee. Source links below are starting points; product availability, SDK versions, mobile support, terms, and network status must be rechecked during each spike. The goal is user control of data and keys, not a claim that every service is decentralized.

## Proposed shape

```mermaid
flowchart LR
  U[Person and browser] --> UI[Astro pages and Lit elements]
  UI --> W[Cardano wallet adapter]
  UI --> V[Local encrypted vault]
  V --> S[User-selected storage adapter]
  UI --> D[Discovery and delivery services]
  UI --> M[Encrypted messaging and signaling]
  M --> T[TURN relay for calls]
  UI -. optional future proofs .-> Z[Midnight / credential verifier]
```

The operator may provide authentication challenges, discovery, offline message delivery, signaling, and TURN. Those services have availability, cost, metadata, abuse, and governance responsibilities. An initial operator-run service is a pragmatic proposal, not decentralized infrastructure; federation and self-hosting are later options.

## Interface and application boundaries

- **Astro** provides routes, static markup, and minimal page scripts. **Lit** custom elements provide interactive browser UI; register them through a bundled browser-side script, not an assumed Astro `client:*` framework integration. Keep DOM and accessibility behavior testable without wallet or network dependencies.
- **Open Props** supplies CSS custom properties, mapped to app-specific semantic tokens and accessible themes. Custom properties inherit into Lit shadow roots; global selectors generally do not style shadow contents. Use native media queries unless adding the required custom-media tooling.
- Keep wallet, vault, provider, discovery, and messaging integrations behind small typed boundaries once a real use exists. Add no package until its phase needs it. Separate UI state from persistent secrets and network access.
- The current page uses an Astro document layout and app mount. The Lit controller owns session state and delegates rendering to separate shell, home, profile, and wallet view modules; shared profile and wallet helpers live in `src/lib`. These are prototype data structures, not credential or identity schemas.

## Onboarding and identity

Recommended first experiment: let people create a synthetic local profile, then connect a Cardano wallet when a persistent account is needed. Offer a clear compatible-wallet path and an unsupported-device fallback; do not promise one-tap onboarding until real-device tests demonstrate it. A passkey-first or embedded wallet may reduce friction, but key custody, export, recovery, vendor lock-in, and mobile support must be evaluated before adoption. A local-only draft is device-bound until a recovery method is set up.

| Option | Benefits | Tradeoffs / decision |
| --- | --- | --- |
| Existing CIP-30 wallet | User controls wallet keys; no app-held wallet seed. | Injection and `signData` support vary across wallets and mobile contexts. Prototype first. |
| Embedded or passkey-assisted wallet | Potentially simpler onboarding. | Custody and recovery vary by provider; a passkey is not automatically a Cardano wallet or vault backup. Research, do not assume self-custody. |
| Midnight proof / verifiable credential | Potentially prove a specific property with less disclosure. | Requires an issuer, verifier, revocation and trust model; not a turnkey identity, storage, or messaging system. Future experiment. |

For a wallet session, use [CIP-30](https://cips.cardano.org/cip/CIP-0030) connection and `signData`, with [CIP-8](https://cips.cardano.org/cip/CIP-0008) verification via a maintained library. A server issues a cryptographically random, single-use, short-lived challenge containing an unambiguous domain/origin, purpose, nonce, issued/expiry time, and intended account/network context. Verify the signed payload, COSE signature, and relationship between signing key and claimed address; atomically consume the challenge and issue a secure, short-lived session. Handle account/network changes, consent denial, replay, expiry, logout, phishing, and unsupported wallet methods. Do not sign transactions just to log in. Wallet proof demonstrates control of a key, not age, uniqueness, legal identity, or ownership of an encryption vault.

Phase 2 prototype: the challenge is built locally and verified locally with Ed25519 and the payment key hash; no server issues or consumes challenges yet. The address sent to `signData` is bech32 (CIP-5), because Brave Wallet rejected the hex form as unknown; the challenge message and verification use the hex address. Verification is local only and nothing is sent to a server. Challenges are generated in the browser, so replay protection is not yet implemented.

Cardano addresses can reveal transaction history and become correlatable identifiers. Keep them out of profiles, discovery, logs, URLs, and messages; the authentication service may nevertheless see an address. Use separate application identifiers and explain that wallet authentication may link sessions. The minimum exposure from the chosen wallet must be measured, not assumed away.

The desired social identity model separates a private credential holder from distinct pseudonymous profiles. A future presentation could bind a specific credential-backed claim to a profile without disclosing the holder's identity, while a peer could make a separate limited attestation. Whether either presentation is unlinkable, anonymous to an issuer, or safe against collusion depends on the selected protocol and deployment. See [identity and trust](identity.md) for roles, risks, and acceptance tests; none is implemented.

## Vault, sharing, and recovery

Generate a random vault key independently of wallet signing. Encrypt profile fields, photos, settings, and backups on the client using a reviewed authenticated-encryption implementation and versioned format. Bind format/version and record identity as authenticated metadata; use unique nonces as required by the chosen primitive. Keep secrets out of logs, URLs, analytics, and service responses. XSS or compromised app code can still access unlocked data: enforce a restrictive CSP, minimize third-party scripts, review dependencies and releases, and test supply-chain and deployment controls.

A wallet signature is generally public and is not a secret key. Do not derive vault keys from a signature or assume `signData` can decrypt or recover a vault. A separately generated high-entropy recovery key, or a strong passphrase processed by a reviewed password KDF with stored parameters and salt, can wrap the vault key; select and review the exact mechanism before implementation. Offer an encrypted export with format and recovery instructions, and test restoration on a fresh device. Loss of all recovery material means loss of access; the operator cannot reset or decrypt it. Browser storage may be evicted, cleared, or compromised. Device enrollment, key rotation, lost devices, concurrent writes, and rollback protection require explicit design and tests.

Historical (phase 2, superseded): the vault was a single passphrase-derived AES-GCM blob. The current design is in `src/lib/vault-storage-service.js` and `src/lib/pq-vault.js`. A lost passphrase makes the vault unrecoverable.

Default profile fields to private. A user explicitly publishes a minimal discovery projection or grants selected fields to a matched recipient. A possible future design encrypts separate versioned field groups with distinct keys, then wraps a group key to authenticated recipient device keys using a reviewed scheme. Authentication of recipient keys, device changes, and grant delivery are unresolved and must be designed before implementation. Rotate keys and publish fresh ciphertext for future access after revocation; recipients can keep previously received plaintext, keys, screenshots, and ciphertext. Neither revocation nor deletion can recall copies.

## Storage options

All providers receive only client-encrypted, versioned data; they may still see account, IP, size, timing, and access metadata. OAuth permissions are separate from wallet login. Use provider-scoped access, OAuth authorization code with PKCE where supported, exact redirect validation, and no embedded provider secrets. Define which credentials are held where, renewal, revocation, conflict handling, and portable exports before implementation.

| Candidate | Use | Important limits |
| --- | --- | --- |
| Local browser plus encrypted file export | First implementation, offline draft and portable backup. | Browser eviction and lost device; export must be deliberately backed up and recovery tested. |
| Google Drive | Candidate first delegated backup, using user consent and least privilege. | [`appDataFolder`](https://developers.google.com/workspace/drive/api/guides/appdata) is hidden, app-specific, and cannot be shared; it is not peer delivery. Evaluate visible app-created files for portability and scope tradeoffs. |
| OneDrive / Dropbox | Later adapters with user-owned cloud accounts. | Verify app-folder permissions, OAuth, quotas, sharing, retention, and import/export behavior separately. See [Microsoft Graph](https://learn.microsoft.com/en-us/graph/onedrive-concept-overview) and [Dropbox API](https://www.dropbox.com/developers/documentation). |
| Cloudflare R2 (S3 API, user-owned bucket) | Default vault blob store; packets are client-encrypted. The bucket owner and Cloudflare see access metadata and object sizes. | Each save writes a new object and then deletes the superseded one, best-effort; a failed delete leaves the old object until removed manually. R2 access keys are stored in plaintext in `localStorage` on the device. |
| IPFS with user-selected pinning | Optional vault blob store (IPFS node); packets are client-encrypted. Gateways and pinning providers see access metadata. | [IPFS does not encrypt content](https://docs.ipfs.tech/concepts/privacy-and-encryption/); CIDs, providers, and retrieval can expose metadata. Pinning costs money and unpinning does not delete copies. Treat CIDs as potentially public, not a secret access token. |

Cloud backups are private to the owner's provider account, not automatically readable by potential matches. Publish only approved profile projections via a separately designed delivery mechanism; never distribute provider OAuth tokens. A storage adapter should expose encrypted blob read/write/list/delete, provider authorization and explicit errors; versioning and conflict semantics must be defined before choosing an interface. Test migration, quota, provider outage, revoked authorization, and stale versions.

### Remote pinning (phase 4 prototype)

The vault may be pinned through one or more IPFS Pinning Service APIs (`POST {endpoint}/pins`, `GET {endpoint}/pins?cid=`, `DELETE {endpoint}/pins/{requestid}`, bearer auth). Config is a device-local list in `localStorage` under `closeby-pin-services`, each entry `{id, name, endpoint, token, enabled}`. It is not in build-time `PUBLIC_*` values, which would ship tokens to every client, and it is not in the encrypted vault. Endpoints must be `https` with no credentials, query, or fragment, and must not end in `/pins` (`src/lib/pin-settings.js`). Presets (Pinata `https://api.pinata.cloud/psa`, Filebase `https://api.filebase.io/v1/ipfs`) fill only the name and endpoint; the token is always entered by the user.

Flow: encrypt, then add the blob to Kubo, then pin the CID to every enabled service in parallel (`createRemotePinner` in `src/lib/pinning-service.js`), then publish the signed Nostr pointer. Each service's failure is isolated and never blocks the others or the pointer. The aggregate state is one of `not-configured`, `queued`, `pinned`, `partial` (some services failed), or `failed` (all failed). Per-service results carry the HTTP status, a 200-character body excerpt, and a hint (token, path, rate limit, server error, or a CORS-aware "could not be reached"). Failures are logged in the dev server only. The write lock, revision counter, and tombstone rules are unchanged. Deleting the vault publishes the tombstone, then unpins the last CID from every enabled service on a best-effort basis.

### Remote upload fallback (prototype)

The publish step (`#storePacket` in `src/lib/vault-storage-service.js`) is the decision point. It writes to Kubo and mirrors the same packet to the remote uploader (`createRemoteUploader` in `src/lib/remote-upload.js`) on every save. Kubo's CID is canonical when it succeeds; otherwise the first remote CID is used. A remote CID that differs from Kubo's is reported as `mismatch`. If no path yields a CID, publish throws before any pointer is written. Upload adapters are chosen by endpoint host. Pinata uses `POST https://uploads.pinata.cloud/v3/files` (bearer JWT, multipart `file`, `network=public`, `cid_version=v1`). Filebase is reported as skipped because its upload API is S3-compatible (SigV4). The pin-by-CID path is unchanged and runs after the CID is known. Upload failures reuse the PSA diagnostics, and tokens are never rendered. Browser CORS for the upload endpoint is unverified.

The pinning provider sees the CID, request timing, and the access token's account. It cannot read the vault contents. The token in `localStorage` is readable by any script on the origin, so tokens should be pin-only and revocable. Unpinning does not delete copies held by other nodes. This does not change discovery, identity, or consent rules.

## Discovery, messaging, and video

**Discovery:** invite-only is the initial candidate. A later opt-in index can store a minimal discovery projection and route requests, but its operator and eligible users can observe whatever is published. Matching cannot be both globally searchable and completely invisible to every party. Require mutual consent before contact; avoid public wallet identifiers. Location is off by default and has a separate threat gate in [privacy and safety](privacy-safety.md).

**Chat:** evaluate maintained, audited browser-capable implementations of an established protocol, such as the [Signal protocol family](https://signal.org/docs/) or a suitable Matrix implementation. Verify licensing, maintenance, browser packaging, async delivery, device enrollment and recovery rather than assuming a specification is a ready-to-use SDK. A relay stores ciphertext for offline delivery and sees delivery metadata. Bind authenticated application/device keys to the conversation and handle identity-key changes; notification previews must not expose message content by default.

**Video:** use one-to-one [WebRTC](https://www.w3.org/TR/webrtc/) with explicit camera/microphone permission, user acceptance, and authenticated signaling bound to verified conversation keys. WebRTC uses DTLS-SRTP between peers; a TURN relay forwards encrypted media but still sees network and traffic metadata. Relay-only ICE hides the peer's IP from the other peer, not from the TURN operator, and costs bandwidth. Protect signaling against substitution, since an untrusted signaling service could otherwise facilitate a man-in-the-middle. Test real mobile browsers, interruptions, NATs, consent, cleanup, and failure without direct fallback.

## Cardano and Midnight research

Cardano wallet APIs and message signing are documented standards, but actual wallet/browser interoperability must be measured. Midnight offers private-state and zero-knowledge development tools; consult the [Midnight documentation](https://docs.midnight.network/) and verify its current network, wallet, SDK, proof generation, and fee model before choosing it. A useful experiment is proving an adult eligibility claim from a trusted credential issuer without exposing a birth date. The issuer must establish the underlying claim, and the design must address revocation, correlation, issuer and verifier visibility, and legal requirements. Avoid placing profile, match, or location data on any chain, including encrypted or hashed forms that could remain correlatable.

## Reference material

- [Astro client-side scripts](https://docs.astro.build/en/guides/client-side-scripts/), [Astro styling](https://docs.astro.build/en/guides/styling/), [Lit](https://lit.dev/docs/), [Open Props](https://open-props.style/).
- [Cardano CIP-30](https://cips.cardano.org/cip/CIP-0030), [CIP-8](https://cips.cardano.org/cip/CIP-0008), [Midnight developer documentation](https://docs.midnight.network/).
- [W3C Verifiable Credentials Data Model v2.0](https://www.w3.org/TR/vc-data-model-2.0/), including its privacy and zero-knowledge sections.
- [IPFS privacy](https://docs.ipfs.tech/concepts/privacy-and-encryption/), [Google Drive application data](https://developers.google.com/workspace/drive/api/guides/appdata), [WebRTC security architecture](https://www.rfc-editor.org/rfc/rfc8827), [Signal specifications](https://signal.org/docs/).