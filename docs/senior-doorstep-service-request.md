# Senior-citizen doorstep service request and visit verification (#2813)

Engine: `src/services/seniorDoorstepServiceRequestService.js`. Tests: `src/services/seniorDoorstepServiceRequestService.test.js`.

The engine is a pure, dependency-free, in-memory library for an OPTIONAL doorstep service: an older resident (or a consenting proxy) asks for a home visit, a person approves it, staff visit in an agreed window, and the visit is confirmed with a signed event. It adds no UI, storage or network code and changes no existing file, so it can be wired in later.

## Official sources and what is NOT claimed

This module does not state any law, scheme name, age threshold, fee or office. Every rule that depends on an official text is configuration:

- `config.minAge` (default 60) is a placeholder default. The deployer must set it from the official scheme text.
- `sources` is a registry (`workflow`, `eligibility`, `appeal`). The shipped entries are marked `status: "unverified-placeholder"`, `url: null`, `lastVerified: "2026-12-08"`. A deployer replaces them with verified references. Every public status view cites these three entries.

## Workflow

States: `submitted, needs_review, approved, scheduled, visited, completed, missed, declined, appeal_open, cancelled, closed`.

```
submitted -> approved (rules, clean and eligible only) | needs_review | cancelled
needs_review -> approved (reviewer) | declined (reviewer) | cancelled
approved -> scheduled | cancelled
scheduled -> scheduled (reschedule) | visited | missed | cancelled
visited -> completed (verified visit, or reviewer override) | needs_review
missed -> scheduled | cancelled | needs_review
declined -> appeal_open | closed (reviewer)
appeal_open -> approved | closed (a different reviewer than the decliner)
completed, cancelled -> closed ; completed -> needs_review (reviewer reopen)
```

The table is exported as `TRANSITIONS` (state -> target -> allowed roles). Roles: `citizen, counter_staff, field_staff, reviewer, auditor, system`.

## Eligibility and routing rules

`evaluateEligibility` is deterministic and has only two outcomes: `eligible` (route: auto-approve candidate) or `needs_human_review`. There is no "ineligible" outcome. It checks age against the configured minimum and a plausibility ceiling, a known service type, recorded consent, and resident confirmation for proxy requests. Each result lists reason codes with the source id they depend on. `confidence` is 1 for the rule outcome and says nothing about the person.

A request is auto-approved only if it is eligible AND carries no flag (for example possible duplicate). Everything else goes to a person. `declined` can be set only by a `reviewer`, with a reason code and a plain-language reason, and the decision record notes that the appeal route and the non-digital alternative were shown. The `system` role is not allowed to reach `declined` in the transition table (asserted in tests).

## Data model (schema version 1)

A case holds: `id`, `ref` (public reference `SDS-XXXXXXXX`), `state`, `serviceType`, `channel`, timestamps, `consent {granted, scope, recordedAt, by, withdrawnAt}`, `applicant {ageBand, language, accessNeeds[], contactHint, contactHash, mobilityLimited, livesAlone, ward, addressRef, proxy}`, `note`, `eligibility`, `flags[]`, `appointment {start, end, slotId, staffId, rescheduledCount}`, `visit {eventId, method, at, staffId, verification, problems[]}`, `decisions[]`, `corrections[]`, `appeals[]`, `outbox[]`, `audit[]`.

Minimisation: no exact age or birth date (an age band), no name, no raw phone number (a masked hint `****NN` and a hash used only for duplicate matching), no address (only an opaque `addressRef` that the municipal system resolves), no document images, and no biometric fields. Input containing keys such as `fingerprint`, `photo`, `face`, `aadhaar`, `dob`, `name`, `address` or `phone` at any depth is rejected. Free text rejects markup, control characters and runs of 11 or more digits.

## Visit verification

Staff devices build a check-in with `signVisitEvent` (HMAC-SHA256 over a canonical JSON payload, pure JS, verified against RFC 4231 and node:crypto in tests). `recordVisit` checks the signature (constant-time compare), replay of the event id, the time against the appointment window plus a tolerance, and that the same staff member attends. Allowed check-in methods are non-biometric: `resident_code`, `witness_name`, `counter_signature`, `paper_receipt`. A failed check does not refuse service: the case goes to `needs_review` with the problems listed, and a reviewer can approve a new visit. Completion needs a verified visit unless a reviewer overrides.

The signing key must be at least 16 characters and is supplied by the deployer; key storage and rotation are deployment work. A key held on a staff device can be copied, so the signature proves "a device with the key said so", not that the visit took place. The human review path exists for that reason.

## Duplicate detection

The same contact hash with the same service type inside `duplicateWindowDays` (default 30) adds a `possible_duplicate` flag listing the matches. The flag only routes the request to a person; it never rejects it.

## Explainable priority (ordering only)

`priorityOf` returns a score with each factor and its contribution (age band, mobility limitation, lives alone, days waiting), a confidence that grows with how many self-declared factors are known, and `use: "ordering_only"`, `cannotDeny: true`. It is a transparent weighted sum, not a trained model. It only orders who is offered the earliest slot; it is never read by any transition. Weights are configurable and are placeholders for the local team to agree.

## Human review, correction and appeal

- Review: anything not clean goes to `needs_review`.
- Correction: `fileCorrection` for a fixed list of fields; only a reviewer resolves it.
- Appeal: only after a decline; `appeal_open` is decided by a different reviewer than the decliner (four-eyes, enforced for both approve and close).
- Non-digital alternative: `channel` supports `counter`, `phone`, `paper`, `proxy`. `nonDigitalOptions()` is part of every status view.

## Audit trail

Every state change, visit event, correction, consent withdrawal and purge appends a record to a SHA-256 hash chain (each record holds the previous hash). `verifyAuditChain` finds edits and deletions. This is tamper evidence inside the record, not a substitute for write-once storage.

## Role-based access

`view(id, role)` returns a fixed field list per role. Citizens see their own reference, state and appointment. Field staff do not see the contact hint or note. No role receives the contact hash. The auditor view has no free-text note. Enforcing who may call which function is the job of the surrounding API layer; the engine enforces who may take each workflow step.

## Threat model

| Threat | Control |
| --- | --- |
| Biometric or identity data pushed into the record | Forbidden-field scan at any depth, free-text digit and markup checks |
| Forged or replayed visit confirmation | HMAC signature, event id replay set, window and staff checks, human review on any problem |
| Automation denying a service | No automated path to `declined`; scores are ordering-only |
| Insider edits to history | Hash-chained audit, `verifyAuditChain` |
| Identity leak through notifications or status page | Notifications carry only reference, state and language; status view has no identity fields |
| Prototype pollution / oversize input | Own-key reads only, list caps, text caps |

## Failure modes and fallback

- Notifier unavailable: the case still advances. Messages wait in `outbox`, retry on `flushNotifications`, and after 5 attempts are marked `gave_up_use_counter_or_phone`.
- No signing key: visit events cannot be verified and always go to human review.
- Offline or counter-assisted capture: `applyOfflineBatch` accepts operations with a client `opId` (idempotent re-send), orders them by `clientSeq`, stores `capturedAt` as provenance, and reports each rejected op with a code instead of dropping it.
- Locale missing or incomplete: the status view falls back to English.

## Status tracking and languages

`statusView(ref, language)` returns short strings (headline at most 40 characters, next step at most 120), the appointment window, whether appeal or cancel is possible, the non-digital options and the three source citations. `STATUS_MESSAGES` ships English and an ASCII pseudo-locale (`x-pseudo`) that proves every state has a translation slot. `missingLocaleKeys` checks any added table. No real translation is shipped: translations must be written and reviewed by native speakers.

## Retention

`retentionDaysAfterClose` (default 365, a placeholder). `retentionDue` lists closed cases past that age; `purgeDue` removes the applicant details, note and correction/appeal text, keeps the age band, state history and audit chain, and records the purge. Consent withdrawal cancels a still-cancellable request.

## Accessibility notes

Status text is short, plain and screen-reader friendly; access needs are captured as free tags; every path has a counter, phone or paper equivalent; proxies are supported with the resident's confirmation. UI work (large type, contrast, focus order) is not part of this module.

## Limits

In-memory only; one process; no clock-zone handling (appointment hours are evaluated in the time zone of the timestamps passed in, treated as UTC); the age and hours defaults are placeholders; the priority score is a hand-weighted sum with no validation against real outcomes.

## Rollout and rollback

The module is additive and unused by existing pages. Suggested rollout: wire behind a feature flag in one ward, counter staff only, shadow-run the eligibility output next to manual decisions, then enable resident self-service. Rollback is turning the flag off; the engine holds no migration state of its own.

## Not covered here

UI and mobile screens, real translations, persistence, a deployed notifier, key management, verified official-source references, and legal or policy review of the scheme rules.
