# Volunteer skill matching and verified task credential wallet (#2818)

Engine: `src/services/volunteerSkillMatchingService.js`. Tests: `src/services/volunteerSkillMatchingService.test.js`.

The module is a pure, in-process library with no storage, network or UI. It ranks volunteers for a ward task with transparent rules, records the human decisions around the ranking, and issues signed completion credentials. It is additive: nothing in the app imports it yet, so merging it changes no behaviour. It sits next to the existing micro-volunteer board (`src/services/microVolunteerService.js`, #759) and is meant to be wired to it later.

## Architecture and data flow

```
 profile (minimal) + task --> validate --> factor scores --> weighted rules score
                                                 |                  |
                                                 |        optional model (factor scores only)
                                                 v                  v
                                       explanation + uncertainty --> advisory ranking
                                                                          |
                          coordinator confirms or overrides (reason) <----+
                                          |
                    verified hours --> signed credential --> volunteer wallet
                                          |
                          every step --> hash-chained audit log --> export
```

- `validateVolunteerProfile` / `validateTask`: allow-list of fields. A profile has an id, skill ids, weekly availability slots, ward, zone and two counters. Names, contact details, age, gender, religion, caste, ID numbers, photos and similar fields are refused with `forbidden_field`.
- `rankVolunteers(task, volunteers, { rules, model, salt })`: pure and deterministic.
- `createVolunteerDesk(options)`: holds versioned rules, the audit log, assignments, credentials, appeals and the signing keyring. Every method takes an `actor { id, role }`.
- `buildSyntheticVolunteers(seed, n)`: seeded synthetic profiles for development and tests. Ids start with `syn-v-`. They describe no real person.

## Rules and scoring

Rules are a versioned object (`DEFAULT_RULES`, version `rules-1`):

| Field | Meaning |
| --- | --- |
| `weights` | skills, availability, proximity, experience; must sum to 1 |
| `minSkillCoverage` | share of required skills needed to be listed as suggested |
| `optionalSkillShare` | share of the skill score taken by optional skills |
| `experienceCap` | completed tasks at which the experience factor saturates |
| `maxActiveAssignments` | load limit used for the suggestion list |
| `maxSuggestions` | length of the suggested list |
| `ml` | `{ enabled, weight }`, weight at most 0.5 |

Factor scores are between 0 and 1: required/optional skill coverage, the share of the task window covered by the merged availability slots, ward match (1) or zone match (0.5), and capped experience. The final score is the weighted sum, rounded to 6 places. Ties break on the pseudonymous reference, so input order never matters.

Experience is capped and low-weighted on purpose, so a newcomer with the right skills and free time is not buried behind long-serving volunteers.

## Optional model

`options.model.predict(factors)` receives only the four factor scores. It cannot see ids, wards as text, or any profile field. The result is blended with the rules score at `ml.weight` (default 0.2, cap 0.5). A throw, NaN or an out-of-range value drops the model for that volunteer and the rules score is used (`meta.modelFailures`, `meta.fallback`). No model or weights are shipped here; the test model is a stub.

## Explainability, uncertainty, human override

Each entry has the factor values, each factor's contribution to the score, plain-language reasons, a score range and a `confidence` of high, medium or low. The range widens with missing profile sections and with disagreement between the model and the rules.

Rankings are advisory (`advisory: true`). "Not suggested" lists the reasons (low skill coverage, no availability in the window, at the load limit) and does not remove the person. A coordinator can still assign them with `confirmAssignment`, which needs a written reason for an override and records `assign.override`. A volunteer can file an appeal (`assignment`, `credential_hours`, `ranking`); a coordinator or admin resolves it with a reason and an outcome.

## Versioning, rollback and permissions

`registerRules` stores an immutable version, `activateRules` makes it active, `rollbackRules` returns to the previous one (or the built-in default). All three need the admin role and a reason, and are audited. `recommend` records which rules version produced a ranking.

| Role | Permissions |
| --- | --- |
| admin | register/activate/roll back rules, rotate keys, revoke credentials, read audit, plus coordinator actions |
| coordinator | run matching, confirm or override assignments, issue credentials, resolve appeals |
| auditor | read the audit export only |
| volunteer | file appeals, read their own wallet |

## Credentials

A credential is `{ payload, signature }`. The payload holds a version, credential id, key id, pseudonymous volunteer reference, task id, category, ward, verified hours, completion date, issue time and expiry. It holds no name or contact detail. `signature` is HMAC-SHA256 over the canonical (sorted-key) JSON.

Issue rules: coordinator or admin only, never for oneself, only after a confirmed assignment, verified hours above 0 and at most the task hours, a valid date, one credential per task and person. Verification returns `ok` with a small set of claims, or a reason: `malformed`, `unknown_key`, `bad_signature`, `revoked`, `expired`. Keys rotate with `rotateSigningKey`; old keys stay in the ring so older credentials still verify.

The scheme is symmetric. A verifier has to hold the key, so this suits verification through a staff service. Public offline verification (for example by a QR code scan) needs an asymmetric signature and is not part of this change.

## Threat model

| Threat | Control |
| --- | --- |
| Personal data in matching or credentials | field allow-list, forbidden-field check, pseudonymous refs, test that credentials and audit rows contain no raw volunteer id |
| Re-identification through the audit export | pseudonyms, aggregate export with small-cell suppression (`k`, default 5) |
| Forged or edited credential | HMAC over canonical JSON, constant-time compare, key id, expiry, revocation |
| Silent rule change | immutable versions, admin-only activation with a reason, audit entry |
| Audit tampering | hash chain (`verifyAuditChain` reports the first broken sequence) |
| Coordinator abuse | reason required for overrides, revocations and appeal outcomes; self-issue refused |
| Privilege creep | role table above, checked on every call |
| Model drift or bias | model sees only factor scores, bounded weight, fallback; selection-rate report for evaluators |
| Oversized or hostile input | list limits, id patterns, numeric ranges |

## Fairness and privacy evaluation

- The ranking reads only the allow-listed fields, so a protected attribute cannot be an input. Tests assert that unknown or sensitive fields are rejected rather than ignored.
- `selectionRateReport(result, groupOf, ids)` takes a group label from the evaluator (never from the engine) and returns per-group selection rates and the lowest-to-highest ratio. A ratio below 0.8 sets `flagForReview`. It is a prompt for a human review of the rules, not an automatic action.
- Proxy risk remains: ward and availability can correlate with group membership. Run the report on real, consented, aggregated data before activation, and keep weights for those factors modest.

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| Model throws or returns junk | rules score used; counted in `meta` |
| Invalid rules | refused at registration and at ranking |
| Bad rule version live | `rollbackRules` |
| Signing key lost or leaked | rotate, then revoke affected credentials |
| Audit chain broken | `verifyAuditChain` reports where; treat later entries as untrusted |

## Operational runbook

1. Register a new rules version with a reason; review the explanation output on synthetic and shadow data.
2. Activate it; watch the share of tasks where coordinators override the suggestion.
3. If overrides rise or the selection-rate ratio drops, roll back and review.
4. Rotate signing keys on a schedule; revoke on error with a reason.
5. Export the audit log for the auditor role and verify the chain before relying on it.

## Accessibility notes for a future interface

Explanations are plain sentences and numbers, not colour-only. A ranking page should show the reasons and confidence in text, offer keyboard-reachable confirm and override controls, and state clearly that the list is a suggestion.

## Limits

Up to 20 000 volunteers per call, 20 skills per list, 28 availability slots, task length at most 12 hours. State is in memory; persistence belongs to the storage layer when this is wired in.

## Retention

Profiles and audit events should follow the retention of the micro-volunteer board. Credentials carry an expiry (default 365 days). The audit log stores pseudonyms and reasons, so it can be kept longer than raw profiles; delete or rotate the salt to unlink old references.

## Rollout and rollback

Merge is additive. To adopt: build profiles from the board data with only the allow-listed fields, shadow-run `rankVolunteers` beside the current ordering, then show it as a suggestion behind a flag. Roll back by turning the flag off; no data migration exists.

## Not covered here

The volunteer and coordinator interface, persistence, deployed key management, asymmetric public verification, a trained model, legal review of the credential wording, and measured fairness numbers on real data.
