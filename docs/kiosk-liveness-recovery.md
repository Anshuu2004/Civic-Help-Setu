# Consent-based liveness for assisted kiosk account recovery (#2762)

Module: `src/services/kioskLivenessRecoveryService.js`
Tests: `src/services/kioskLivenessRecoveryService.test.js`
Status: prototype engine, not wired into any page, kiosk or API route. Last verified: 2026-12-08.

Related earlier work, kept separate on purpose: `biometricGovernanceRegistryService.js` (#2764) is a registry of biometric purposes, consents and retention rules, and `wardResidencyAttestationService.js` (#2761) attests ward membership. This module is the session orchestration for one narrow use, an optional liveness check during assisted account recovery. It does not change either module. It reuses only `sha256Hex`, `canonicalStringify` and the prototype `keyedDigest` helper. A later change can make the registry list this use as an approved purpose.

## Purpose and limits

- Purpose: help a staff member recover a service account at an assisted kiosk. The check says only that a live person is present at the kiosk. It is not an identity match.
- There is no face search, no reference template, no gallery and no central biometric store. The engine has no field that could hold one. Any result field that looks biometric (image, frame, template, embedding, video, fingerprint, and similar) is rejected with `biometric_data_rejected`, and any unknown field is rejected as well.
- The check itself runs on the kiosk. The engine receives only: outcome (`live`, `not_live`, `inconclusive`), a coarse score band (`low`, `medium`, `high`), model id and version, the engine nonce and a capture time, authenticated by a device MAC.
- The result is advisory. A supported result opens a `confirm_recovery` review. A human must confirm at least one non-biometric identity check (`registered_contact_code`, `staff_knowledge_questions`, `in_person_document_sighted`) before recovery is approved. Liveness alone never approves anything.
- No automated denial or penalty. Every non-pass, retry limit, model outage, key problem or rate limit becomes a retry offer or a human review with a plain-language reason.
- The MAC is a nested keyed SHA-256 digest (HMAC-style) with synthetic shared secrets. A real deployment needs asymmetric device attestation in secure hardware, a certified presentation attack detection model and independent test results. No real model, weights, accuracy numbers or laws are included.

## Data flow

1. Staff starts a session for an opaque `accountRef` at a kiosk (`startSession`). The person is shown the versioned notice (`CONSENT_NOTICE`) and the list of equal alternatives.
2. The person grants or declines (`recordConsent`). Declining or withdrawing routes to staff with the same standing and no penalty.
3. With consent and an active model, the kiosk asks for a challenge (`issueChallenge`): single use, 2 minute nonce bound to the session, kiosk and model version.
4. The kiosk runs the check locally, deletes the capture, and sends the signed envelope (`submitLivenessResult`).
5. The engine verifies the signature, nonce, challenge state, model version and status, then records only the coarse summary.
6. A reviewer resolves the review (`resolveReview`). The person can appeal (`fileAppeal`); a different officer decides (`decideAppeal`).

States: `awaiting_consent`, `consent_granted`, `challenge_issued`, `retry_offered`, `liveness_supported`, `alternative_route`, `recovery_approved`, `recovery_not_approved`, `appeal_open`, `expired`.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Session and consent API | `startSession`, `recordConsent`, `chooseAlternative` | Roles `staff_agent`, `applicant` (must be the account holder) |
| Kiosk API | `issueChallenge`, `submitLivenessResult` | Role `kiosk_device`, device MAC, idempotency key |
| Model governance | `evaluateLivenessSamples`, `registerModel`, `approveModel`, `suspendModel` | Roles `model_owner`, `model_approver` (separate people) |
| Key management | `rotateKey`, `revokeKey` | Role `key_custodian` |
| Review queue | `listReviews`, `resolveReview` | Role `reviewer`, due dates and overdue flag |
| Appeals | `fileAppeal`, `decideAppeal` | Separation of duties |
| Notification outbox | `drainNotifications`, `explainOutcome` | Neutral templates, no personal data |
| Audit | `readAudit`, `verifyAuditChain` | Hash chained, role `auditor` |
| Retention | `purge`, `erase` | Role `retention_officer` |

## Measured evaluation (ML)

A liveness model is a classifier, so a version cannot go live on trust. `evaluateLivenessSamples` takes labelled results (`live` or `attack`, predicted `live`, `not_live` or `inconclusive`, plus an aggregate cohort label) and reports:

- attack accept rate (security error) and live reject rate (usability error),
- inconclusive rate,
- the gap in live reject rate between cohorts, and per-cohort sample counts.

The default gate (`DEFAULT_EVALUATION_GATE`) fails small samples, missing attack or live samples, high error rates and uneven burden across cohorts. `registerModel` refuses a failing evaluation, stores only the aggregate numbers, and `approveModel` needs a second person. Versions are immutable. The thresholds are placeholders for the operating authority to set. The test fixtures are synthetic and are not evidence about any real model. A real rollout needs an independent lab or pilot evaluation, repeated at each model version and each camera type.

## Threat model

| Threat | Mitigation in the module | Remaining |
| --- | --- | --- |
| Forged or edited result envelope | Device MAC over the canonical payload, constant-time compare | Real asymmetric attestation |
| Replay of a result or challenge | Single-use challenge, nonce, idempotency key bound to a payload hash | none in scope |
| Biometric data smuggled into the API | Field whitelist plus biometric key rejection | Network level inspection |
| Stolen or cloned kiosk | Key rotation and revocation, kiosk bound to session | Device hardware security |
| Spoofing the camera check | Result is advisory, a human identity check is mandatory | Presentation attack testing of the real model |
| Over-reliance on the model | Cannot approve alone, medium band is not support, attempt limit | Staff training |
| Burden on some groups | Cohort gap in the evaluation gate, equal non-biometric routes | Real cohort data |
| Brute force and queue flooding | Per-account daily session limit and per-kiosk challenge rate limit route to staff, capacity caps | Network rate limits |
| Insider misuse | Roles, separation of duties on model approval and appeals, audit chain | Real identity and access management |
| Prototype pollution and injection | Strict id patterns, field whitelist, plain-object checks | none in scope |
| Personal data in logs | Applicants are logged by a one-way short digest; events hold ids and codes only | Log pipeline review |

## Operational runbook

- Model outage, suspended model, revoked kiosk key, rate limit or full queue: the kiosk shows the explanation text and staff use the manual fallback (staff assisted, code to the registered contact, or in-person document sighting). The module needs no model for this path.
- Suspected bad model version: `suspendModel` stops new challenges and results at once; open sessions go to staff.
- Lost kiosk: `revokeKey`, then `rotateKey` for a replacement.
- Reviews are due within 24 hours by default; `listReviews` flags overdue items.
- Retention job: run `purge` daily. Report overdue reviews to the supervisor.
- Erasure request: `erase` by account reference removes sessions, reviews, appeals, challenges and queued notifications for that person.

## Privacy, retention and access

- Stored per session: opaque account reference, kiosk id, consent record (decision, notice version, time), counters, and, only after a supported result, outcome, score band and model version.
- The coarse liveness summary is deleted at the end of the review or within 24 hours (`livenessResultRetentionMs`). Closed sessions are kept 30 days and resolved reviews 90 days, then purged.
- Appeal and review notes are not stored by the engine; only their length goes in the audit event, so free text cannot leak into the log. A real deployment would store case notes in the case system with its own controls.
- Role-based access: applicants see only their own session; staff and reviewers see the session summary, never any biometric data because none exists here.

## Accessibility and user-facing explanations

- Each reason has a plain-language, non-accusatory text with a next step and the appeal path (`explainOutcome`). The module deliberately avoids words such as spoof or fraud in citizen text.
- Alternatives are equal in standing and never described as a lesser route.
- A future kiosk UI should offer large touch targets, audio and visual instructions, a visible "choose another way" button on every camera screen, a mobile-first assisted flow, and no time pressure beyond the challenge TTL. People who cannot use a camera (for example some disabilities, injuries or religious practice) must be able to choose a non-biometric route without explaining why.

## Limits

- In-memory only: no persistence, no clustering, no real clock source other than the injected `now`.
- The audit log is capped (`auditMaxEvents`); a deployment must ship events to an append-only store.
- The nonce and ids come from `crypto.getRandomValues` unless injected.
- The module does not send messages. It queues neutral templates in an outbox for a notifier.

## Rollout and rollback

1. Merge the module dark (done by this change). Nothing calls it.
2. Legal and data-protection review of the purpose, notice text and retention; approve in the biometric governance registry (#2764).
3. Independent evaluation of a real model against the gate, then `registerModel` and `approveModel` by two people.
4. Pilot at one staffed kiosk with the manual fallback always available; measure choice of alternatives, retries and review times.
5. Rollback: `suspendModel` (immediate), or remove the kiosk integration. The manual routes need no model, so service continues.
