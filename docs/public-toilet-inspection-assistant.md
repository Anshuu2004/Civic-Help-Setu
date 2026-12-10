# Public toilet cleanliness and facility-condition inspection assistant (#2726)

Status: core module. `src/services/toiletInspectionService.js` is a pure, dependency-free library with
tests. Since #2746 its scoring, roles, validation, audit and offline-queue helpers are used by a
checklist-only workflow with a page, an API and Firestore storage: see
[toilet-inspection-workflow.md](toilet-inspection-workflow.md). The photo and vision parts of this module are
still not wired. Last verified: 2026-12-09.

## What is and is not included

Included: capture-safety rules and data for a capture screen, a deterministic redaction helper, a closed
inspection-draft schema, a replaceable per-item vision contract with fallback and calibration, a validated
and hashed scoring configuration with a transparent breakdown, role-based access, staff confirmation with
recorded overrides, maintenance tickets that exist only after confirmation, offline batch sync with
idempotency and conflict detection, a client-side offline queue with a retry schedule, a hash-chained audit
log, retention helpers and a message catalog.

Not included: the capture app or any UI, a trained vision model, a real person or face detector, storage,
HTTP routes, authentication, notification delivery.

## Data flow

```
capture screen (shows captureChecklist warnings first)
  device detector masks people and faces; photo is kept only if no person was detected
  -> draft { inspectionId, facilityId, startedAt, items{ photos[ hash, area, privacy ] } }   (may sit offline)
  -> syncOfflineBatch / submit  validate, dedupe by inspectionId + content hash, detect conflicts
  -> inferFn (replaceable)      per item { modelVersion, state, score }, advisory only
  -> confirm (supervisor)       final state for EVERY item, overrides recorded
  -> computeScore               transparent score from confirmed states and the scoring config
  -> createTickets (supervisor) tickets for items at or below the configured level
  -> updateTicket (maintenance)
```

## Safe capture and privacy

- The photo schema is closed. Each photo carries a SHA-256, size, an `area`, a `personDetectedBeforeMask`
  flag and a masking attestation. Pixels never enter the module.
- Allowed areas are entrance, washbasin, common fixtures, corridor, signage and exterior, and each checklist
  item allows only some of them. `stall_interior` is rejected by name and is not in the allowed list.
- A photo is rejected, even when masked, if `personDetectedBeforeMask` is not exactly `false`. The user is
  told to retake it with nobody in view. A detector that fails to report is treated the same way.
- `redactRegions` is a deterministic blackout of detector-supplied boxes with bounds checks. It does not
  detect anything. Detection quality is the deployment's responsibility, which is why the person rule exists
  as a second line.
- The upload warnings are shown first by `captureChecklist` and are written in plain ASCII text.
- Forbidden keys and values (biometrics, plates, contact details, data URIs, oversized strings) are
  rejected in drafts, notes and audit data. The module records no information about facility users.
- Nothing is written to a blockchain. Anchor `audit.head()` if an integrity anchor is wanted.

## Scoring

`DEFAULT_SCORING` is a placeholder configuration. `validateScoringConfig` checks the item names, that
weights are within 0..1 and sum to 1, state values are within 0..1, critical states exist, grades are
ordered and the ticket level is below 1. `computeScore` uses only confirmed states: each item contributes
weight x state value, and the result lists every contribution. An inspection with a missing state is
`incomplete` and gets no score. Critical states (for example no water, not accessible) force the grade
`critical_attention` whatever the number says, and are listed explicitly. The result carries the config
version and a SHA-256 of the config, so a later reader can tell which rules produced a score.

## Roles and access

| Role | Can do |
| --- | --- |
| inspector | submit inspections, read their own |
| supervisor | submit, read all, confirm, create tickets |
| maintenance | read and update tickets |
| auditor | read all inspections, read the audit log |

Everything else is denied and the denial is audited. Staff confirmation is the only way a state becomes
final, and tickets are the only consequence of a score: there is no penalty path.

## Offline inspection

A draft has a client-generated `inspectionId`. `syncOfflineBatch` handles up to 50 drafts per call, each with
its own result: `accepted`, `duplicate` (same content, safe to resend), `conflict` (same id, different
content, never overwritten silently, a supervisor decides), `rejected` or `forbidden`. A device clock offset
field is excluded from the content hash. Drafts older than 14 days or dated in the future are rejected.
`createOfflineQueue` holds drafts on the client and `nextRetryDelaySeconds` gives a deterministic
exponential backoff (30 s doubling to 1 h).

## Threat model (summary)

| Threat | Mitigation here | Left to deployment |
| --- | --- | --- |
| Photographing users | person rule, stall-interior ban, warnings, masking attestation | on-device detector quality |
| Identifying data smuggled in | closed schema, scan, no pixels | upload scanning, size limits |
| Fake or replayed inspections | idempotent ids, content hash, conflict detection, staff confirmation | authentication, device attestation |
| Model error driving work orders | suggestions are advisory, tickets need confirmation | training |
| Score gaming through config | validation, config hash in every score and audit event | change control for configs |
| Audit tampering | hash chain | external anchoring |

## Failure and fallback

If the model times out, throws, returns malformed output or is not configured, the item gets a manual
suggestion record (`manual_fallback`, no state) and staff choose the state. Uncalibrated or low-confidence
scores give no suggested state either.

## Retention

Configurable schedule with legal hold, safe default (retain) for unknown classes and tombstones for purged
records. Placeholder defaults: drafts 30 days, confirmed inspections 730, tickets and audit events 1095.
They need local legal review.

## Accessibility and language

English message catalog with a locale hook, English fallback and `missingKeys`. Messages are ASCII, short
and say what to do next. The capture UI, screen-reader labels, large-touch targets and translations are UI
work not covered here.

## Limits

In memory, single process. The service stores the first photo hash per item for model input and keeps all
photo hashes as evidence. No facility registry is bundled: the caller supplies facility ids. Evaluation of a
real model is not included.

## Rollout and rollback

Feature flag, unused by default. Start in shadow mode with staff confirming every item, run a pilot with a
few facilities, then widen. Rollback is turning the flag off; the module holds no persistent state.

## Remaining work before production

Done in #2746 ([toilet-inspection-workflow.md](toilet-inspection-workflow.md)): a checklist UI without
photos, persistence, authentication, staff review, tickets with status tracking and in-app notifications.

Still open: capture UI with on-device masking and person detection, an evaluated vision model, a real
facility registry, translations, and legal and data-protection review.
