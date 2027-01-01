# Local community roadmap

Status: proposal. None of the capabilities below exist yet. This document extends [roadmap](roadmap.md) with a local-community product: social connection, optional dating, verified people and businesses, and a trades and services marketplace. It does not replace the phase gates in the main roadmap; those gates still apply before any real-user pilot.

## Vision

A secure, verifiable, local network where people and businesses in one town or neighbourhood can:

- connect with people they choose to meet, through invitations and mutual consent;
- optionally find dates, with a separate profile and separate consent;
- see what has been verified, by whom, and when, without the app claiming more than it checked;
- find trades and local services, and leave reviews that are tied to real completed work.

Differentiators to test against the market:

| Competitor type | Examples | Gap this product could fill |
| --- | --- | --- |
| Local social networks | Nextdoor, local Facebook groups | Heavy public exposure, weak verification, noisy recommendations. |
| Dating apps | Bumble, Hinge, Tinder | Platform owns and monetises profile data; verification is mostly selfie or ID checks held by the operator. |
| Trades marketplaces | Checkatrade, MyBuilder, Rated People | Paid listings and lead sales; reviews are hard to audit; pricing favours advertisers. |
| Review platforms | Trustpilot, Google reviews | Anyone can post; little link to a verified transaction. |

The defensible position is not "more features". It is: user-controlled profiles, transparent verification with stated limits, reviews tied to verified jobs, and a neutral local ranking that users can inspect.

## Constraints that shape the plan

- The current prototype is serverless. Discovery, messaging, verification, reviews, and a marketplace all need an operator-run service. Adding one requires a design review first (see [AGENTS.md](../AGENTS.md)).
- Wallet login proves control of a Cardano key. Most people do not have a Cardano wallet. Mainstream onboarding needs an alternative (passkey or email-based account) with its own security review; the architecture doc currently treats that as research only.
- A verified badge is only as strong as its issuer. Business and trade checks depend on third-party registries and their terms of use.
- Dating, minors, reviews of people, and services for money create legal and safeguarding duties. Legal advice is a gate, not a nice-to-have.
- Deletion and copies: each save in Cloudflare R2 currently leaves old revisions. Data-protection rights (for example, erasure under GDPR) need a plan for the operator-held data before pilot.

## Phase 0. Decisions and legal groundwork

- Choose a single pilot town or neighbourhood, a legal entity, a safety and moderation owner, and a support contact.
- Decide the business model (free core, paid business listings, or fees on completed jobs) and whether it creates a conflict with neutral ranking.
- Obtain legal advice on: adult-only policy, age assurance, dating-service obligations, online-safety duties, consumer law for marketplace listings, review rules, data protection, and payments.
- Write the data inventory and retention schedule for every service planned below.
- Agree which verification claims the product will make, and which it will explicitly not make.

**Exit:** signed-off scope, safety owner, legal memo, data inventory, and a written list of claims that must not be made.

## Phase 1. Security foundation (prerequisite for any server)

Address the findings in the security review before adding server-side features:

- Bind vault-key derivation to a message that includes the origin, and show the user what they are signing.
- Add replay protection for sign-in challenges through a small server-side issuer, or drop any claim that sign-in is authentication.
- Remove the public write credential for the IPFS API from the client bundle; use a server or a per-user token with quotas.
- Ship a strict Content Security Policy from the host (headers, including `frame-ancestors`), and tighten `connect-src` and `img-src`.
- Move storage credentials behind a server or a presigned-URL service so the bucket key does not live in `localStorage`.
- Add passphrase strength checks and a stronger KDF or a per-device recovery key.
- Add dependency auditing, lockfile review, and a release-signing plan.
- Commission an independent security review of the vault and sign-in boundary.

**Exit:** the prototype's known findings are fixed or accepted in writing; a threat model for the server exists and has been reviewed.

## Phase 2. Accounts, sessions, and the minimal service

- Design the first server: sign-in (challenge issuance, single-use nonces, short sessions), a profile API, and a database with explicit retention.
- Keep the service minimal: no message content, no precise location, no vault contents. Store the least data needed for each feature.
- Add structured logging with no personal data, rate limits, and abuse counters.
- Add a moderation console for reports, with audit logs for every moderator action.

**Exit:** a synthetic user can sign in, update a profile, and be rate-limited; logs contain no personal fields; retention jobs are tested.

## Phase 3. Local community and consent-based social

- Let users choose a neighbourhood from a broad area list (no GPS by default). Show area names, not coordinates or distances.
- Invitation-based joining: a member invites someone they know; invitations expire and can be revoked. Limit invitations per member.
- Mutual connection requests, with a visible audience for each profile field and a preview before publishing.
- Groups or interest spaces that are invite-only or approved by a local moderator.
- Block, report, mute, and pause visibility from the first release.

**Exit:** two synthetic users in the same area can connect through an invitation, see only published fields, block and report each other, and revoke visibility; enumeration tests show that the area list does not reveal members.

## Phase 4. Optional dating

- A separate dating profile, created only by choice. It is not automatically visible from the social profile and it has its own visibility settings.
- Adult-only gate with the chosen age-assurance method, reviewed for privacy and accessibility.
- Mutual-interest matching with no public swipe feed; match requests expire; either side can unmatch.
- Safety features: block, report, verified-profile filter, safety check-in (opt-in), and guidance for meeting in public places.
- No exact distance and no precise location in matching. Area-level filtering only, after the location review in [privacy and safety](privacy-safety.md).

**Exit:** the dating module passes the safety, consent, and enumeration tests; legal and safeguarding sign-off is recorded for the pilot town.

## Phase 5. Verification tiers

Verification is layered. Each tier states exactly what was checked, by whom, and when. No tier implies safety, honesty, or uniqueness.

| Tier | What is proven | How | Limits |
| --- | --- | --- | --- |
| Account control | The user controls a Cardano key or passkey. | Wallet sign-in or passkey. | Says nothing about the person. |
| Human check | A real person, not a bot. | Liveness or a trusted provider; no face data retained by the operator. | Provider-dependent; accessibility alternatives needed. |
| Age | Adult status for the relevant service. | Privacy-preserving age assurance. | Self-declaration is not verification. |
| Local residence | The user lives in the chosen area. | Postcode or address check by a provider, or vouching by verified neighbours with a threshold. | Vouching can be gamed; threshold and revocation needed. |
| Peer attestation | A specific connection or interaction happened. | Signed statement from the other party, with consent and withdrawal. | Reveals the relationship to the signer and recipient. |
| Business | The legal entity exists and the listed trading name matches. | Company registry lookup, VAT check, and domain control by DNS TXT record. | Registry data quality varies; not a quality assessment. |
| Trade credentials | A licence, insurance, or certificate is valid at check time. | Document check against the issuing body, with expiry and re-check. | Verifies the document, not the workmanship; re-check schedule required. |

- Store only the verification result, its date, its method, and its expiry. Do not store identity documents beyond the check.
- Show the verification method and date on each badge; let users filter by tier.

**Exit:** each tier has a documented method, failure cases, expiry rules, and a revocation path; a badge cannot be obtained by changing a profile field.

## Phase 6. Trades and services marketplace

- Business listings with service areas (by area, not by coordinates), categories, verified tiers, and opening details.
- Customer requests: a structured job description, photos with metadata removed, and a service area. Businesses reply with a quote.
- Job lifecycle: request, quote, accepted, completed, and disputed. Each state change is signed by the parties involved.
- Reviews are allowed only after a job is marked completed by both parties. One review per job; the business can respond once; the reviewer can edit only within a short window.
- Dispute process with human review, evidence rules, and clear timelines. Reviews removed after a dispute keep an audit trail.
- Payments: out of scope for the first marketplace pilot. Any escrow or card processing needs its own legal and security review, with a regulated provider.

**Exit:** a synthetic customer can request a quote from a synthetic business, complete a job, and leave one review; a fake-review test and a dispute test pass.

## Phase 7. Recommendations and ranking

- Publish the ranking criteria. Examples: verified tier, service area fit, response time, completed jobs, and review quality.
- Keep the ranking neutral: paid placement, if offered, is labelled and never mixed into the default order.
- Use no sensitive data for ranking: no dating preferences, no location history, no private messages.
- Detect fake reviews with rate limits, account-age and verification signals, and manual review. Measure false positives.
- Give businesses a clear explanation of why they rank where they do, and an appeal route.

**Exit:** ranking is reproducible from published criteria; an audit shows that paid placement does not change organic order; fake-review detection has measured precision and recall on a synthetic dataset.

## Phase 8. Pilot, launch, and governance

- Run a private pilot in the chosen area with a limited number of real users, after the release gates in [roadmap](roadmap.md) are met.
- Measure safety outcomes (reports, blocks, response times), trust outcomes (review disputes, fake-review rate), and retention.
- Set up local moderation, a published code of conduct, and an appeals process.
- Plan expansion to a second area only after the first pilot has a documented incident review.
- Consider community governance (local moderators, transparency reports) once the operator model is stable.

**Exit:** pilot report with safety, trust, and retention metrics; go/no-go review; independent security review passed; legal and insurance cover confirmed.

## Risks to track

- Cold start: a local network needs enough members and businesses to be useful. Pilot with one area and a few trades first.
- Wallet barrier: most users will not have a Cardano wallet; the alternative onboarding path is a major security decision.
- Verification theatre: badges that look stronger than they are. Mitigation: publish methods and limits on the badge.
- Safety for dating and location: stalking, scraping, and triangulation. Mitigation: area-level data and rate limits.
- Review manipulation and extortion: mitigation through job-linked reviews, dispute handling, and moderation capacity.
- Regulation and insurance: marketplace liability, dating-service duties, and data protection. Mitigation: legal advice and staged launch.
- Operator trust: the operator still sees metadata. Disclose it and minimise it.
