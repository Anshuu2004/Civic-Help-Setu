# Municipal certificate issuance with QR and revocation checks (#2758)

Engine: `src/services/municipalCertificateIssuanceService.js`. Tests: `src/services/municipalCertificateIssuanceService.test.js`.

The engine is a pure, in-process library. It adds no page, API route, storage or network call. Callers inject the clock and the key ring, so every result is deterministic and testable. Wiring it to a UI, a database and a signing service is a follow-up (see "Not in this change").

## What exists already and how this fits

- `src/services/zkRevocationRegistryService.js` keeps a bit-vector status list per issuer in module-level state. This module does not use it. It issues and verifies whole certificates, with a signed revocation list snapshot that works offline.
- `src/services/certificateReadinessService.js` and the certificate guides help a citizen prepare an application. They do not issue anything.
- `src/services/applicationStatusQrService.js` and `src/services/profileQrService.js` cover application-status and profile QR codes, not signed certificates.
- Hashing is a small self-contained SHA-256 and HMAC block, as in other services in this folder, so the module has no dependency and runs the same in the browser, a worker and Node.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Policy and rules | `CERTIFICATE_TYPES`, `validateClaims`, `findIdentifyingFields`, `POLICY_VERSION` | Allow-listed claims per type, identifier screening, versioned |
| Key management | `createKeyRing` | Versioned keys with `active`, `retired`, `revoked` status and validity windows |
| Signing and verification | `signCertificate`, `verifyCertificateToken`, `verifyRevocationList` | Reference signer is HMAC-SHA256. The key ring is the seam for an asymmetric signer |
| API-shaped operations | `CertificateRegistry` methods | `submitRequest`, `reviewRequest`, `fileAppeal`, `resolveAppeal`, `revokeCertificate`, `publishRevocationList`, `verify` |
| Review queue | `CertificateRegistry.requests` | Bounded queue, review deadline, four-eyes rule |
| Notifications | `pullNotifications`, `ackNotifications` | At-least-once outbox with template codes only |
| Audit | `record`, `exportAudit`, `verifyAuditChain` | Hash-chained, with provenance and operator overrides |
| Anchoring | `buildAnchorCommitment`, `inclusionProof` | Merkle root of certificate digests only |

## Data model

Certificate payload (signed, carried in the QR code):

```
{ v: "mcert-1", id: "MC-<16 hex>", t: <type>, iss: <issuer code>, sub: <subject commitment>,
  c: { <allow-listed claims> }, iat: <ISO time>, exp: <ISO time>, pol: <policy version> }
```

Token: `MC1.<base64url(canonical payload)>.<keyId>.<hmac hex>`. It is at most 900 characters, which fits a QR code at a moderate error-correction level.

- `sub` is an opaque commitment `sha256("subj|" + salt + "|" + subjectId)`. The holder keeps the salt. The registry never receives a name, an identifier number, a document or a biometric.
- Claims are limited to codes and booleans per type (for example ward code, residency band). Any key that looks like a name, phone, address, email, date of birth, identifier or biometric, and any value that looks like a 10 or 12 digit number or an email address, is rejected before anything is stored.
- The type catalogue in the code is synthetic. A real deployment loads the notified list of its own office.

Revocation list snapshot (`rl-1`): signed list of `{ id, at, rc }` with `version`, `thisUpdate`, `nextUpdate` and `keyId`. It lists certificate ids and a reason code only.

## Request life cycle

1. `submitRequest` (clerk or citizen). Idempotent by `(actor, idempotencyKey)`: the same body returns the same request, a different body with the same key is refused. The engine computes an advisory (`RECOMMEND_APPROVE` or `REFER_FOR_CLOSE_REVIEW`). It never decides.
2. `reviewRequest` (reviewer, never the submitter). Approve, reject with a coded reason, or ask for more information. Approving against an advisory needs a written override reason, which is logged. If no signing key is usable the request stays queued and the call returns a retryable `SIGNING_UNAVAILABLE`.
3. Rejection returns a plain explanation, the appeal window (30 days by default) and the statement that a different officer reviews the appeal.
4. `fileAppeal` (the requester) and `resolveAppeal` (a reviewer who neither submitted nor decided). An overturned appeal issues the certificate.
5. `revokeCertificate` (issuer admin) with a coded reason, idempotent.

## Verification

`verifyCertificateToken(token, { keyRing, revocationList, now })` returns one of `VALID`, `VALID_UNCONFIRMED`, `EXPIRED`, `NOT_YET_VALID`, `REVOKED`, `INVALID_SIGNATURE`, `UNKNOWN_KEY`, `KEY_REVOKED`, `MALFORMED`, `UNSUPPORTED_VERSION`, each with a plain explanation, a next step, a screen-reader text and a manual fallback line.

- Offline with no usable revocation list the best result is `VALID_UNCONFIRMED`. The code never claims `VALID` without a fresh, correctly signed list.
- A forged or edited list fails its signature and is ignored, so it can neither hide a revocation nor fake freshness.
- A retired key still verifies certificates it signed inside its window. A revoked key fails closed.
- Public verification returns only certificate id, type label, issuer, dates, claims and key id. It never returns the subject commitment.
- `createVerificationLimiter` is a fixed-window limiter to put in front of a public verification endpoint.

## Threat model

| Threat | Mitigation in this module | Residual risk |
| --- | --- | --- |
| Forged or edited QR code | Signature over the exact payload bytes, constant-time comparison | A leaked signing secret allows forgery. Use an HSM or asymmetric signer in production |
| Replay of a revoked certificate | Signed revocation list, `VALID_UNCONFIRMED` when the list is stale | Offline verifiers are only as fresh as their last list |
| Stolen key | Key status `revoked` makes every certificate under it fail closed, `KEY_COMPROMISE` revocation reason | Re-issuance procedure is manual |
| Insider issues a certificate for themselves | Submitter cannot review, appeal needs a third person, all actions are chained in the audit trail | Collusion between two staff needs organisational controls |
| Personal data leaks through claims or notes | Allow-listed claims, identifier screening on claims, checks and appeal grounds, audit stores pseudonymous citizen references | Screening is pattern-based and cannot catch every free-text leak, so free text is limited to appeal grounds and override reasons |
| Tracking of holders through verification | Public view has no subject data, anchoring has only digests | A verifier that logs every scan can still build its own log, which needs policy |
| Duplicate issuance on retry | Idempotency key, retry-safe review, certificate id derived from the request id | None known |
| Verification endpoint abuse | Length limit, strict parsing, limiter | Needs network-level protection too |
| Audit tampering | Hash chain with per-event provenance | The chain proves internal consistency. Publish its head or anchor it to prove nothing was removed from the tail |
| Automated harm | No automatic denial or penalty. Every adverse outcome is a human decision with a reason and an appeal path | None |

## Data flow

```
citizen / clerk --(commitment + allow-listed claims)--> submitRequest --> review queue
review queue --> reviewer (different person) --> sign (key ring) --> token + QR
token --> holder (phone or paper) --> verifier (offline: key ring + revocation list snapshot)
revoke --> revocation map --> signed list snapshot --> verifiers
certificate digests --> Merkle root --> optional ledger anchor (root only)
every step --> hash-chained audit event (role, pseudonymous actor, policy version, key id)
```

Nothing identifying leaves the registry. Nothing identifying goes to the optional ledger.

## Operational runbook

- Daily: publish a revocation list (24 hours by default) and pull and acknowledge the notification outbox. Check the review queue against the review deadline.
- Key rotation: add the new key as `active` with a start date, then mark the old key `retired`. Old certificates keep verifying until they expire. Check `describe()` for windows.
- Key compromise: mark the key `revoked`, revoke affected certificates with `KEY_COMPROMISE`, publish a new list signed by a new key, re-issue through the normal review path.
- Signing unavailable: the engine reports `SIGNING_UNAVAILABLE` and keeps the request queued. Use the manual fallback: the reviewer records the approval in the paper register, and the certificate is issued through the engine once a key is back. Do not hand-write a QR code.
- Queue full: the engine reports `QUEUE_FULL` with `retryable`. Direct citizens to the counter. Nothing is dropped silently.
- Notification retries: undelivered items stay in the outbox until acknowledged.
- Audit review: auditors run `exportAudit` and check `chain.ok`. Review every `OPERATOR_OVERRIDE` event.

## Role-based access

| Role | May |
| --- | --- |
| clerk | submit requests, file appeals on behalf of a citizen |
| citizen | submit, see their own request, appeal their own rejection |
| reviewer | decide requests and appeals, never their own submission or their own earlier decision |
| issuer_admin | revoke, publish revocation lists, build anchors, run retention, read audit |
| auditor | read audit, build anchors |

Every other call returns `FORBIDDEN` and changes nothing.

## Retention and deletion

`applyRetention` (issuer admin) removes claims, subject commitment, checks, token and appeal text from rejected requests older than `rejectedRetentionDays` (90) and from requests whose certificate expired more than `retentionDaysAfterExpiry` (365) ago. It keeps the status, the token digest and the audit chain. It also drops the revocation entry of a certificate that expired long ago, because verification then returns `EXPIRED`. The purge itself is audited with counts only.

## Accessibility and user-facing text

Every verification result and every rejection has plain-language text, a separate next step, and a screen-reader string, so the UI does not have to compose messages. There is always a manual route: quote the certificate id at the ward office. Colour must never be the only signal when this is wired into a page. A mobile page should show the status word first, then the explanation.

## Limits

- The reference signer is symmetric (HMAC), so a verifier that can verify can also sign. Production should use an asymmetric signer behind the same key-ring interface.
- Tokens are limited to 900 characters.
- Identifier screening is pattern-based.
- The registry is in memory. Persistence, transactions and multi-node idempotency need a store.
- No machine-learning model is used, so no model evaluation applies. If a model is added later, its output must remain an advisory.

## Rollout and rollback

1. Ship dark: nothing imports the module.
2. Wire a read-only verifier page against a published list, behind a flag.
3. Pilot one office with paper fallback running in parallel.
4. Turn on issuance after a key ceremony and an operator drill of the runbook above.
5. Rollback: turn the flag off. Issued certificates remain verifiable offline from their signature, and the paper route continues. Revoke through a signed list.

## Not in this change

A UI, an API route, persistence, a real signing service or HSM, a production ledger anchor, notification delivery (SMS, email), legal review of the certificate types, and a user study of the mobile flow.
