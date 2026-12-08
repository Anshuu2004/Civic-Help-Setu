# Selective-disclosure ward residency attestation (#2761)

Module: `src/services/wardResidencyAttestationService.js`
Tests: `src/services/wardResidencyAttestationService.test.js`
Status: prototype engine, not wired into any page or API route. Last verified: 2026-12-08.

Related earlier work, kept separate on purpose: the attribute proof prototype (`zkAttributeProofService.js`, ADR-008) proves age or income style attributes from a citizen vault. This module is narrower: an issuer attests only ward and zone membership for routing a request to the right local office, with revocation, key rotation, a review queue and a counter alternative. It does not reuse or change the earlier module.

## Purpose and limits

- Purpose: let a service route a citizen to the correct ward office without collecting an address proof, name or ID number.
- Purpose limitation is enforced in code: `createChallenge` accepts only `ward_routing`.
- The result is advisory. Any failure becomes `refer_to_counter` plus a human review item. The module never returns a denial and never applies a penalty.
- The signature is a nested keyed SHA-256 digest (HMAC-style) with a shared secret per issuer key. It shows the flow. A real deployment must use asymmetric signatures in a KMS/HSM. Keys in the module are synthetic and labelled as such.
- No data goes on a chain. No biometric is involved.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Issuer API | `issue`, `revoke`, `rotateKey`, `revokeKey` | Roles `issuer_officer` and `key_custodian` |
| Holder (client) | `createHolderWallet`, `buildPresentation` | Secrets stay on the device |
| Verifier API | `createChallenge`, `verify` | Role `verifier_service` |
| Policy/rules | `DEFAULT_POLICY`, `POLICY_VERSION` | Versioned, overridable per engine |
| Review queue | `listReviews`, `resolveReview` | Role `reviewer` |
| Appeals | `fileAppeal`, `decideAppeal` | Roles `applicant`, `appeals_officer` |
| Counter alternative | `recordCounterVerification` | Role `counter_clerk` |
| Notification text | `explainOutcome` | Plain language, one per reason code |
| Status transport | `syncStatusList(fetcher, {retries, sleep})` | Injectable, bounded retries |

## Data model

Credential (stored by the engine, contains no claim values):

```
schemaVersion, credentialId, issuerId, keyId, issuedAt, expiresAt,
statusIndex, holderAnchor, chainLength,
claimCommitments { ward, zone }   // sha256 of kind + salt + value
mac                                // keyed digest over the canonical body
```

Holder package (returned once by `issue`, never stored by the engine): `claims { ward, zone }` and `salts { ward, zone }`.

Holder anchor: the tip of a one-time hash chain derived from a secret seed on the device. Each presentation reveals the next element toward the seed. The verifier keeps only the last revealed element per credential.

Presentation: the credential, the disclosed claims (value and salt) for only the claims requested, the challenge id, nonce and verifier id, and the chain reveal.

Versioning: `ATTESTATION_SCHEMA_VERSION`, `POLICY_VERSION`, key `version` recorded in audit events.

## Data flow

1. Issuer officer verifies residency by their own legal process (outside this system) and calls `issue` with the holder anchor and ward/zone codes. Only codes in the pattern `W-01` are accepted. Unknown fields are rejected.
2. The holder stores credential and holder package on the device.
3. A routing service calls `createChallenge`. The holder calls `buildPresentation` with `disclose: ['ward']`.
4. `verify` consumes the challenge, then checks, in order: verifier and nonce, challenge age, failure rate, credential record, key status, signature, stored copy, validity window, revocation, status list freshness, holder chain proof, commitments, expected ward.
5. Success returns only the disclosed ward. Failure returns a reason code, a plain-language explanation, a review id and the appeal path.

## Threat model

| Threat | Control |
| --- | --- |
| Copied credential file | Holder chain proof needs the device secret |
| Replayed presentation | Single-use challenge, chain index only moves forward |
| Forged or edited credential | MAC over canonical body, compare with stored copy |
| Forged claim | Salted commitment check |
| Over-collection | Whitelisted fields, hex-only anchor, ward code pattern, only commitments stored |
| Stolen issuer key | `revokeKey`, rotation, ward scope per key, audit trail |
| Insider misuse | Role table, denied attempts audited, overrides audited, separation of duties on appeals |
| Free-text personal data | Notes and appeal messages stored as digests only, length limits |
| Challenge flooding | Per-verifier rate limit |
| Guessing attacks | Per-credential failure limit, then referral to the counter (not a denial) |
| Memory growth from junk ids | Failure counters only for known credentials, review queue cap |
| Linkability | Presentations of one credential share an anchor. Accepted and documented. Use short validity and re-issue to unlink |
| Stale revocation data | Degraded mode refers to the counter |
| Weak prototype MAC | Replace with asymmetric signatures before deployment |

## Failure and fallback

- Status list cannot be fetched: retries with exponential back-off, then degraded mode. All checks refer to the counter until a sync succeeds or the list is fresh.
- Idempotency: `issue` repeats return the same credential without new secrets. `revoke`, `resolveReview`, `fileAppeal` and `decideAppeal` repeats return the prior result.
- Manual fallback: `recordCounterVerification` gives the same standing as a digital proof (`in_person_check`, `phone_call_back`, `ward_office_register`) and closes the linked review. No document copy is kept.

## Operational runbook

1. Status sync failing (`status_sync_failed` events, `stats().degraded`): staff serve citizens at the counter; fix transport; run `syncStatusList`.
2. Suspected key compromise: key custodian calls `revokeKey`, then `rotateKey`; issuer officers re-issue as needed; review queue shows affected referrals.
3. Citizen reports a wrong ward: reviewer resolves with `corrected`; issuer officer revokes and re-issues.
4. Appeal: appeals officer decides. The original reviewer is blocked.
5. Erasure request: custodian runs `eraseByAnchor` with the anchor the citizen holds.
6. Monthly: run `purge`, export audit log, run `verifyAuditChain`.

## Privacy, retention and access

- Stored by the engine: credential (commitments, anchor, ids, dates), chain state, review and appeal records, hash-chained audit events.
- Never stored: claim values, salts, names, addresses, ID numbers, documents, biometrics.
- Audit events hold ids, reason codes and counters only. Tests check that ward codes, salts, anchors and keys never appear.
- Retention defaults: expired credentials 30 days after expiry, resolved reviews 90 days, challenges shortly after expiry. `purge` enforces this and logs it.
- Erasure: `eraseByAnchor` removes the credential, chain state and linked reviews. Audit events keep opaque ids only.
- Role table: see `PERMISSIONS` in the module. Roles that can read personal-adjacent review data cannot change keys, and the reverse.

## Accessibility and user-facing text

- Explanations avoid jargon, say what happened, say it is not a penalty where relevant, and always give a next step (counter, retry, appeal).
- Plain ASCII text so a UI can localise and read it with a screen reader. No colour or icon is needed to understand the result.
- UI is not part of this change. A future screen should offer the counter route as an equal first-class option, large touch targets, and a printable reference for the review id.

## Limits

- In-memory only: no persistence, no network, no multi-node coordination.
- Prototype MAC, synthetic keys, no real issuer integration, no legal review.
- Clock is injectable. Real deployments must use trusted time.
- No ML is used, so there is no model evaluation.

## Rollout and rollback

1. Ship dark (module only, not wired). 2. Pilot in one ward with counter staff trained and the counter route always open. 3. Review referral rate and reasons weekly. 4. Roll back by turning off the routing check; the service falls back to the existing manual ward selection and counter. Credentials and the audit log can be exported before removal.
