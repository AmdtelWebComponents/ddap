# Development roadmap

Status: Phase 1 is complete. Phase 2 is implemented on `phase/02-wallet-vault` with local-only wallet verification and an encrypted local vault; its exit criteria are not yet fully met (see section 2). Phases are capability gates rather than calendar promises. Use synthetic data only until the real-user gates are met; mainnet sign-in is enabled, but no transactions are sent. Some work can run in parallel, but later features must not bypass earlier security dependencies.

The product direction is a social network for voluntary, privacy-conscious connections, with dating and meeting as optional experiences. People may eventually maintain separate pseudonymous personas and selectively demonstrate specified credentials or peer attestations. None of those verification or anonymity properties is implemented; see [identity and trust](identity.md).

## 0. Product and safety decisions

- Define the target jurisdictions, adult-only policy, consent model, moderation capacity, accessibility goals, and pilot size. Obtain legal and safeguarding advice, including privacy and age-assurance requirements.
- Map data and threat scenarios using [privacy and safety](privacy-safety.md); choose acceptable trust and operational costs for discovery, relays, backup, and recovery.
- Test onboarding with representative mobile users and decide what happens when no compatible wallet is present. Never ask users to paste a seed phrase into the app.
- Spike Cardano signing on actual iOS and Android wallets and browsers; evaluate Midnight separately. Record versions, network, results, limitations, and decision.

**Exit:** agreed MVP scope, data-sharing defaults, safety owner, recovery requirements, and a tested wallet/browser matrix. Open questions and unresolved risks have owners.

## 1. Mobile app foundation

- Add Lit and Open Props only when implementing the first interactive flow. Use Astro for document structure and routes, browser-loaded custom elements for interactivity, and semantic CSS tokens for themes.
- Create accessible mobile-first navigation, onboarding, profile editor, privacy settings, loading/error/offline states, and mock discovery using synthetic fixtures only.
- Establish focused component and browser tests, including narrow/mobile layouts, keyboard and screen-reader behavior, reduced motion, and theme contrast.

**Exit:** an installable/buildable app shell with a tested, private-by-default mock onboarding and profile flow; no claim that mock controls protect data.

## 2. Wallet and local vault

- Implement a narrowly scoped CIP-30 adapter and server-verified CIP-8 challenge-response for an opt-in wallet session. Test denied access, unsupported signing, wallet/account changes, replay, expiry, logout, and mobile handoff.
- Implement the independently keyed local vault and a reviewed encrypted export/recovery flow; do not derive an encryption key from a public signature. Prototype profile creation, editing, explicit visibility, and deletion locally.
- Complete security review of authentication, browser storage, key custody, and recovery. No real profiles before the real-user gate below.

**Status (`phase/02-wallet-vault`, committed locally, not pushed or merged):**

- Done: CIP-30 connection and CIP-8 `signData` challenge verified locally (Lace, Nufi, Eternl, and Brave tested manually); PBKDF2-SHA256 (600,000 iterations) and AES-GCM-256 vault; `.enc` export and restore; profile editing gated by unlock; stub `/api/auth/verify` route; tests for vault crypto and profiles.
- Open: server-issued single-use challenges and replay tracking; server verification; a two-device test; unit tests for `cardano-auth.js` and `cbor.js`; security review of authentication, browser storage, and recovery; a documented decision on the stub route before production use.

**Exit:** two test devices can sign in where supported; a synthetic profile survives reload and can be restored from an encrypted export; replay and tampered vaults are rejected. Wallet access alone must not be presented as vault recovery.

## 3. Delegated storage and portability

- Define a versioned encrypted export format and a storage adapter contract. Start with local export/import; validate a single provider, such as Google Drive, before adding more. Evaluate OneDrive, Dropbox, and IPFS against the same tests.
- Implement user-authorized read/write, restore, migration, conflict handling, quotas, revoked permissions, offline errors, and provider deletion. Providers see metadata; IPFS adds public metadata and replication risks.
- Test export into a fresh environment and migration between adapters without the original provider. Document backup, rollback, and deletion limits.

**Exit:** a synthetic vault can be backed up, restored, and moved across at least two supported storage paths; failures are visible and do not silently discard data.

## 3a. Privacy-preserving identity research

- Prototype separately scoped pseudonymous profiles, credential issuance, holder-controlled proof presentation, and an independently verifiable peer attestation using synthetic identities. Compare established anonymous-credential and verifiable-credential mechanisms with a Midnight testnet experiment; do not assume all selective disclosure is unlinkable.
- Specify who can see identity, issuer, profile key, relationship, and verifier metadata. Test profile/credential binding, replay, revoked or expired credentials, impersonation, collusion, sybil attacks, and linkability across personas and verifiers. Identify a credible issuer and define what it actually verifies.
- Explore consent-based peer statements about a specific interaction or claim, including anonymous or pseudonymous endorsers, recipient acceptance, withdrawal, and the risk that a signed endorsement reveals the relationship. Keep identity assurance and social reputation separate.

**Exit:** a reproducible synthetic issuer-holder-verifier demonstration, a documented threat model, independent review plan, mobile feasibility results, and an explicit decision on trust, revocation, and acceptable linkability. No real-user verification badge until claims and failure cases are independently reviewed.

## 4. Consent-based social discovery and matching

- Begin with private invitations and mutual consent. Design a minimal discovery index and access-controlled delivery for explicitly published profile fields, with clear operator visibility and opt-out; do not expose wallet addresses as public profile IDs. Explore private social connections first; dating/matching is optional and separately consented.
- Test block, report, pause discovery, unmatch, share/revoke, and abuse controls before increasing availability. Opt-in approximate location only after a separate inference and stalking-risk review.
- Document enumeration, fake accounts, scraping, matching metadata, retention, and the limitations of revocation.

**Exit:** two synthetic accounts can discover through the selected consent model, mutually match, revoke future access, block, and report; enumeration and location abuse tests have documented results.

## 5. Private messaging and calls

- Select a maintained, independently reviewed end-to-end messaging implementation after assessing browser support, license, key verification, multi-device recovery, forward secrecy, and operational needs. Use a minimal store-and-forward relay; no custom crypto protocol.
- Add one-to-one WebRTC calls with authenticated signaling, explicit consent, and relay-only ICE by default. Budget for TURN and document its metadata visibility. Do not silently downgrade to a direct connection.
- Test offline delivery, duplicates, replay, key changes, block/unmatch, camera/mic permissions, network loss, and mobile background limitations. Never claim a call is peer-authenticated until signaling identity binding is verified.

**Exit:** two synthetic users can message with offline delivery and complete a relay-only call; captured traffic and adversarial tests support the documented claims, and key-change warnings are tested.

## 6. Social features and advanced proofs

- Evaluate consent-based posts, communities, and user-controlled audiences after moderation, storage, and discovery gates. Treat social graphs, feed interactions, and notifications as sensitive; do not silently link personas.
- Expand only the proof approach selected in phase 3a after verifying current SDK, network, browser proof generation, wallet compatibility, fees, mobile performance, issuance, and revocation. Neither a wallet nor a ZK proof establishes the truth of an unverified claim.

**Exit:** synthetic social interactions and selective disclosure work with documented audience, metadata, moderation, and revocation limits. No production identity or age-verification claim without independent review.

## Real-user and release gates

Before a private pilot with real people: complete threat modeling and independent security review; test backup/recovery and incident response; assign moderation and support owners; implement block/report and an abuse-response process; confirm adult eligibility and jurisdiction-specific legal obligations; publish accurate privacy, retention, consent, and deletion terms; and validate the actual infrastructure and mobile compatibility. Before public launch, additionally review scalability, operating costs, third-party contracts, monitoring without sensitive logs, penetration testing, disaster recovery, and a go/no-go review of remaining risks.

## First implementation backlog

1. Agree on the pilot jurisdictions, onboarding and recovery assumptions, and who operates the required services.
2. Record a mobile wallet compatibility matrix using two or more real devices and synthetic accounts.
3. Continue the Astro/Lit app shell and local-only synthetic profile flow; add automated browser and accessibility coverage.
4. Vault/recovery prototype is in place (passphrase-derived key, `.enc` export); complete review and tests for its threat boundaries before saving any real profile.
5. Wallet sign-in prototype is in place (local CIP-8 verification); add server-issued challenges with explicit rejection and replay tests.
6. Design a synthetic peer-attestation and anonymous credential experiment with a concrete claim and threat model; compare approaches before choosing a provider.

## Branch workflow

Work for each phase on a separate `phase/<number>-<short-name>` branch from the agreed integration branch. Run the relevant tests and build, review the diff, and commit the phase before review. Merge or push only when requested; start the next phase from the updated integration branch so the dependency between phases remains clear.