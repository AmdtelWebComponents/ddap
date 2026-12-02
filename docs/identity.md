# Identity and trust research

Status: proposed research, not implemented. The current app has only an in-memory profile draft and wallet connection; it has no login, credentials, verification, anonymous profiles, peer endorsements, or privacy guarantee. Use synthetic data for every experiment until the real-user gates in [roadmap](roadmap.md) are met.

## Goals and vocabulary

- A person may choose a public-facing profile, a pseudonymous profile, or several separate personas. A persistent pseudonym is linkable to its own activity; it is not automatically anonymous to the operator, issuer, peers, or network observers.
- A holder could obtain a credential from an issuer that checked a narrowly defined claim. The holder could choose to present a proof to another user acting as verifier, without disclosing their legal identity, if the selected mechanism and deployment actually support that property.
- A peer could separately attest to a specific claim or interaction, for example that they met the person behind a particular profile. An attestation is an opinion or limited statement from that peer, not proof of legal identity, safety, honesty, uniqueness, or a blanket endorsement.
- An authentic profile is a product goal, not a cryptographic claim: profile content can be self-asserted or misleading even when the profile key and a particular credential check successfully.

## Proposed roles and flows

1. **Issuer:** after an independently defined check, issues a credential to a holder. The issuer may know the holder's identity during issuance; its records and policy need separate assessment. Issuer eligibility, security, and trust are open decisions.
2. **Holder:** stores the credential and separate persona keys in a protected vault, then explicitly chooses a claim, audience, and purpose. A credential could be stolen or transferred, so holder binding and device recovery require review.
3. **Verifier:** another user receives a challenge-bound presentation and checks its cryptographic validity, issuer policy, freshness, status, and binding to the relevant profile key. Verification of a signature does not establish the underlying claim is true; it only supports reliance on the issuer's stated check.
4. **Peer attester:** with the subject's consent, makes a scoped statement tied to a profile or interaction. Decide whether the attester is named, pseudonymous, or can demonstrate an eligible credential without revealing an identifier. No assumption that ordinary signatures hide the attester or the relationship.

Candidate design: an approved credential mechanism may allow a holder to prove a claim such as adult eligibility or membership in a vetted set, bound to a specific profile key and a verifier-supplied single-use challenge. Distinct persona keys and verifier-specific proofs are research targets, not sufficient on their own to prevent correlation. The verifier must not receive the wallet address or raw identity document by default. Some designs require revealing an issuer, a profile identifier, or a relationship; disclose those choices before use.

## Candidate approaches

| Approach | What to investigate | Limits |
| --- | --- | --- |
| W3C verifiable credentials and selective disclosure | Existing issuers, maintained libraries, holder binding, mobile compatibility, and which claims are presented. | A valid credential does not prove a claim true; selective disclosure does not itself ensure unlinkability. |
| Anonymous credentials / unlinkable presentations | Established audited mechanisms, verifier-specific challenges, issuer and presentation correlation, revocation, and proof costs. | Scheme and issuer must support these properties; even unlinkable proofs cannot hide timing, network metadata, or volunteered profile information. |
| Midnight testnet proofs | A specific claim with a credible issuer, current SDK, wallet support, device cost, public state, and private witness handling. | Not a turnkey identity system; proof correctness, metadata and real-world issuer trust need independent review. Avoid personal data and correlatable commitments on-chain. |
| Peer attestations | Recipient-controlled acceptance and visibility, an attester's specific claim and audience, expiry and withdrawal, and independent verification of its origin or eligibility. | Signed public statements reveal keys and social edges; anonymous attesters are harder to hold accountable and coordinated accounts can manufacture reputation. |

Start with a synthetic issuer, holder, two profiles, and two independent verifiers. Compare what each party can observe, not just whether a proof verifies. Sources: [W3C VC data model and privacy considerations](https://www.w3.org/TR/vc-data-model-2.0/), [AnonCreds specification](https://hyperledger.github.io/anoncreds-spec/), and [Midnight documentation](https://docs.midnight.network/). Availability, licenses, and implementation suitability must be checked at the time of the spike.

## Threats and open decisions

- **Correlation:** issuer IDs, credential status checks, proof formats, public keys, timestamps, profile text, IP addresses, and endorsement graphs can identify or link personas. Test verifier collusion and issuer-verifier collusion; never claim full anonymity from a proof alone.
- **Sybil and coercion:** wallets are cheap to create, endorsements can be bought or coordinated, and a profile may be coerced into presenting a credential. Decide what limited assurance is worth these tradeoffs; avoid mandatory public identity.
- **Replay and substitution:** bind presentations to an intended verifier, challenge, purpose, expiry, and profile under a reviewed protocol; verify that an attacker cannot transfer a proof to a different profile or verifier.
- **Revocation and recovery:** design privacy-preserving status checks, issuer compromise and key rotation, lost devices, replacement credentials, compromised personas, and the impact on prior endorsements. Revocation must not expose every credential use to the issuer. Published proofs or recipients' copies cannot be recalled.
- **Peer consent and safety:** obtain explicit consent before publishing an attestation; define what is checked, how it is challenged or withdrawn, who sees evidence, and how reports and appeals work. Consider retaliation, stalking, exclusion, impersonation, and endorsements of minors. No secret bypass of encrypted messages for moderation.
- **Operational trust:** decide who can issue and verify, whether a verifier can verify locally, what infrastructure sees, retention, privacy notices, legal obligations, and how to operate without storing identity documents.

## Experiment acceptance criteria

- A synthetic holder can present an accepted, challenge-bound claim to two test verifiers; an invalid, expired, revoked, replayed, or wrong-profile proof is rejected.
- A verifier can inspect exactly which claim and trust policy passed without receiving the holder's legal identity. Record whether the issuer learns identity and whether it can observe presentations or status queries.
- Test two personas, two verifiers, and colluding observers for correlatable identifiers, proof bytes, timestamps, and network/service metadata. Report residual leakage and do not label results anonymous if the model cannot support that claim.
- Demonstrate a separate peer attestation with scoped claim, holder consent, acceptance and withdrawal, and a documented audience. Show precisely what reveals the attester or relationship; test forged and revoked statements and colluding issuers/attesters.
- Record implementation maturity, license, mobile browser support, recovery, performance, abuse response, and an independent security review plan before choosing whether to proceed.