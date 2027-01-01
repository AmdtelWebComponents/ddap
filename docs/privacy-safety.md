# Privacy and safety model

This is an initial threat model and release checklist, not a security assessment. Social and dating profiles, sexuality, relationships, credentials, endorsements, location, and social graphs can be exceptionally sensitive. Decisions need independent security, legal, and safeguarding review before real-user testing.

## Principles and trust boundaries

- The person chooses what to publish, to whom, and for how long. Default profile, photos, discovery, precise location, notifications, and camera/microphone access to private or off. Ask at the moment of use.
- User-controlled keys and client-side encryption are goals, not protections against a compromised browser, malicious client update, stolen unlocked device, or a recipient who copies content. Avoid absolute promises of privacy or deletion.
- Public chains and public IPFS metadata are persistent and correlatable. Never put personal data, relationship graphs, location, vault keys, or password-derived secrets on-chain, even encrypted or hashed.
- A wallet proves control of a key; it does not establish a person's age, uniqueness, intentions, or identity. A user-selected provider is not necessarily private, durable, or decentralized.
- Pseudonymous profiles, credential presentations, and peer attestations can reveal relationships through shared keys, timing, metadata, or collusion. Selective disclosure alone does not guarantee anonymity or unlinkability; no such feature has been implemented.

| Party | Potential visibility / threat | Initial mitigation |
| --- | --- | --- |
| App operator / hosting | Authentication address, IP, discovery and delivery metadata; malicious code could access unlocked vaults. | Minimize and expire data, disclose operations, protect releases and dependencies, restrict scripts, independent review. |
| Storage provider / pinning service | Account, IP, timing, sizes, ciphertext; IPFS may expose CID and node metadata publicly. | Encrypt locally, avoid meaningful names, offer alternatives and portable backup; do not promise metadata secrecy or deletion of replicas. |
| Discovery service and users | Published fields, query patterns, possible location and relationship inference; scraping and impersonation. | Explicit publication, minimal projections, consent, rate limits, blocking, abuse monitoring, and a reviewed discovery design. |
| Recipient / bad actor | Shared content may be copied, reshared, used for stalking, extortion, or impersonation. | Granular sharing, pause, block/report, key rotation for future access, human support; no false recall guarantee. |
| Messaging relay / TURN operator | IPs, timing, sizes, delivery and call metadata; outages or malicious signaling. | E2EE messages, authenticated signaling, relay-only calls, retention limits, independent verification, service choices. |
| Lost device, wallet, or recovery material | Account takeover or permanent data loss. | Lock devices, independently protect vault keys, rehearse recovery and key rotation; explain loss and compromised-device limits. |

## Prototype limits

- The app is serverless: the wallet address and signature are not sent to any server. Any future server component must define retention before it is added.
- A mainnet address is publicly traceable on-chain. The login links the local profile to that address for anyone who can see the address, so do not use real identity with this prototype.
- Browser `localStorage` is readable by any script on the origin. Encryption protects data at rest only; unlocked profile data is in page memory and exposed to XSS.
- The avatar URL makes the viewer's browser contact the image host, revealing IP address and timing.
- Vault contents use PBKDF2-SHA512 (210,000 iterations) plus ML-KEM-768 for the packet. The ML-KEM key pair is derived from the wallet signature, so it adds no secret independent of that signature; the passphrase is the independent factor. Saves require at least 12 characters and reject a few trivially weak passphrases; this is not a breached-password check. Changing iterations or the KDF requires a new packet version, because it re-derives every key.
- R2 access keys and pin service tokens are stored in plaintext in `localStorage` on the device. Any script that runs on the origin can read them; the Content Security Policy reduces injected-script risk but does not protect stored secrets. Use a bucket-scoped token and revoke it if a device is lost.
- Each save writes a new content-addressed R2 object, then deletes the superseded one, best-effort. A failed delete leaves the old object until removed manually. Deleting a vault publishes a tombstone, unpins the current IPFS CID, and deletes the current R2 object when possible. Copies on other IPFS nodes and cached copies on other devices are outside the app's control.
- A lost passphrase makes the vault unrecoverable, and the vault cannot be reset by the operator.
- Wallet sign-in proves control of a key, not age, uniqueness, or honesty.

## Profile, permissions, and retention

See [identity and trust](identity.md) for separate holder, persona, issuer, verifier, and peer-attestation roles. A future verified status must state exactly what was checked, by whom or against which policy, and when; it must not imply a person is safe, unique, or honest. Endorsements should require the subject's consent before publication and provide withdrawal/reporting, without promising deletion of copies.

Show a preview of the exact discovery projection and intended audience before publication. Make visibility settings understandable per field and image. Remove photo metadata before sharing; do not assume that this removes identifying visual details. On unmatch, block, or withdrawal, stop future delivery and rotate relevant keys where applicable, while explaining that previous recipients and provider replicas may retain copies.

Define data inventories and retention periods for each service before deploying: challenge/session records, discovery entries, ciphertext queues, reports, audit events, backups, and infrastructure logs. Use minimal security telemetry without sensitive profile text, IP addresses where avoidable, wallet addresses, coordinates, keys, or tokens. Delete owned records and unpin where requested, report failures and provider limits, and distinguish managed deletion from copies outside the operator's control. Encrypted exports and recovery material remain the user's responsibility.

## Location

Location sharing is **off by default**. Manual broad area selection is preferable to requesting GPS; never request background location for the initial product. If nearby discovery is later enabled, separately consent to collection, processing, and audience; provide pause, expiry, coarse regions, and deletion controls. Do not expose coordinates, exact distances, or continuous updates by default.

Coarse cells and rounded distances are not anonymity: repeated queries, cell boundaries, timing, auxiliary data, and multiple accounts can triangulate a person. Evaluate enumeration, minimum cohort sizes, query limits, stale-location expiration, low-density areas, and malicious clients before deployment. State whether the operator or other users see the region. Defer the feature if the threat model cannot meet the chosen safety bar.

## Abuse, age, and consent

- Limit the service to adults for the initial product, subject to jurisdiction-specific advice. Self-declaration is not verified age; do not claim otherwise. Evaluate privacy-preserving age assurance and accessible alternatives before launch.
- Provide block, report, unmatch, pause visibility, and accessible support. Reports should be explicit and include only user-selected evidence and context; explain who receives it, retention, and any legal reporting obligations. Encryption must not be silently bypassed for moderation.
- Decide how to handle spam, scams, impersonation, harassment, non-consensual image sharing, appeals, emergency escalation, and repeated accounts. Public access without a staffed operational response is not a safe release.
- Respect consent for discovery, each disclosure, messages, location, and calls. Do not enable location, camera, or microphone merely because the browser has previously granted permission. Notifications should avoid sensitive lock-screen content by default.

## Required verification

- Exercise replay, origin confusion, account switching, key substitution, malicious profile content, XSS, dependency compromise, recovery loss, and offline/restore failures.
- Inspect network traffic and service logs with synthetic profiles to verify which fields and metadata actually leave the device; test provider permissions and unauthorized access.
- Test screenshots and disclosure flows on mobile, accessibility, block/report, revocation limitations, location inference, and relay-only calls across real devices and networks.
- Complete documented threat modeling, independent review, legal advice, incident response, and moderation readiness before a real-user pilot; see [roadmap](roadmap.md).