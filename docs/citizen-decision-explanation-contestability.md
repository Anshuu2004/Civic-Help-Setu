# Civic AI decision explanation and citizen contestability (#2828)

Module: `src/services/citizenDecisionExplanationService.js`. Tests: `src/services/citizenDecisionExplanationService.test.js`.

This is a pure, in-memory core with an injectable clock. It has no UI, no network and no storage. It is written so a portal page and an API can call it later. Wiring is not part of this change.

## What it does

1. Records a service-route suggestion with its provenance: source kind (`rule` or `model`), source id, source version, input categories, confidence and a plain-language explanation.
2. Treats every suggestion as advisory. A human confirmation is required when the route is on the configured consequential list, when confidence is low, or when the source version is not supported (safe fallback to "manual review").
3. Lets the citizen who owns the record contest it with a reason code and optional free text, with an acknowledgement and a response deadline.
4. Moves the contest through a small state machine run by reviewers and supervisors. A correction appends a new explanation version.
5. Appends a hash-chained audit event for every state change and every denied access, and exports a redacted history for auditors.
6. Applies retention (free text redaction) and deletion (tombstone).

## Data model (schema version 1)

Decision record: `id`, `schema`, `subjectRef` (opaque id, never shown back to the citizen view), `createdBy {id, role}`, `requiresHumanConfirmation`, `humanConfirmation {status, by, at}`, `versions[]`, `contestIds[]`, `deleted`.

Version: `number`, `createdAt`, `route {id, label}`, `source {kind, id, version}`, `confidence` (0 to 1, 3 decimals), `confidenceBand` (`low`, `medium`, `high`), `inputs[] {key, summary, weight}`, `fallback`, `note`. Versions are append-only.

Contest: `id`, `decisionId`, `reasonCode`, `priority` (`standard`, `urgent`), `statement` (sanitised, max 1000 characters), `requestedRoute`, `state`, `ackDueAt`, `respondDueAt`, `history[]`, `resolution {outcome, reason, at, newVersion}`.

Audit event: `seq`, `schema`, `at`, `type`, `actorRole`, `actorRef` (12 hex characters of a hash, not the id), `targetId`, `data`, `prevHash`, `hash`.

Contest states: `open -> acknowledged -> under_review -> resolved_upheld | resolved_corrected`, with `escalated` reachable from `acknowledged` or `under_review` (by a reviewer, or automatically after the deadline plus grace) and `withdrawn` reachable by the owner from any open state.

## Architecture

```
router / rule engine (system role) --record--> store --versions--> citizen view (own subject only)
citizen --contest--> store --state machine--> reviewer / supervisor --uphold | correct--> new version
scheduler (system role) --sweep / retention--> store
every call --> audit chain --> auditor export
```

Everything is a function of the inputs and the injected `now()`. Two stores that receive the same calls with the same clock produce the same audit chain.

## Roles and separation of duties

| Role | Allowed |
| --- | --- |
| citizen | view and contest own records, withdraw, delete own |
| reviewer | view any, record, acknowledge, review, resolve, confirm, roll back |
| supervisor | view any, resolve (including escalated), confirm, roll back, delete |
| auditor | view any, export audit |
| system | record, sweep, retention |

- The actor who recorded a decision cannot confirm it or resolve a contest against it (`separation_of_duties`).
- Escalated contests can only be resolved by a supervisor.
- Unknown roles, prototype-key roles and missing actors are denied and the denial is audited.

## Threat model

| Threat | Control |
| --- | --- |
| Citizen reads another citizen's record | ownership check on `subjectRef`; denied and audited |
| Reviewer resolves their own decision | separation of duties check |
| Audit log edited or events dropped | SHA-256 chain with sequence numbers; `verifyAuditChain` reports the first broken sequence |
| Personal data stored in explanations | input summaries are checked for email, phone and id shapes and rejected; raw documents are not accepted at all |
| Script or control characters in free text | stripped by `sanitizeText`; output is text only |
| Prototype keys as action, role or input key | own-property lookups only; input keys must match a strict pattern |
| Model drift or an unknown source version | `supportedVersions` allow list; unsupported versions become manual review with zero confidence |
| Missed deadline | `sweep` flags overdue contests and escalates after the grace period |
| Over-retention of free text | `applyRetention` redacts closed contests older than `retentionDays` |
| Auditor export leaks citizen words | export carries reason codes and text lengths only |

Not covered here: authentication (the caller supplies the actor), transport security, database access control, and tamper resistance against someone who can replace the whole in-memory chain. A real deployment should anchor the chain head in separate storage.

## Failure modes and fallback

- Invalid input returns `{ ok: false, error }` and never throws. A rejected record writes a `record_rejected` audit event.
- Unsupported source version: manual review route, confidence 0, human confirmation required.
- Observer (`onEvent`) errors are swallowed so monitoring cannot break the store.
- Rollback: `rollback(actor, id, toVersion, reason)` appends a copy of an earlier version. Nothing is overwritten.

## Privacy and retention

- The citizen view contains the route, the input keys, the band and the explanation text. It does not contain the subject reference, actor ids or the audit.
- Audit events hold an actor role and a short hash of the actor id, plus reason codes and lengths.
- `retentionDays` (default 90, an operator setting, not a legal statement) controls redaction of closed contests. Open contests are never redacted.
- `deleteDecision` blanks routes, inputs and free text, replaces the subject reference, withdraws open contests and keeps a `decision_deleted` event so the deletion itself is auditable.
- No biometrics, documents or personal data are stored or put on any ledger.

## Accessibility

- `renderExplanation` returns ordered plain-text headings and short sentences. `checkAccessibleText` flags non-ASCII symbols, markup and sentences over 25 words; the tests run it on the generated text.
- Meaning never depends on colour. The appeal route and a statement of limits are always included.
- A reason code `accessibility_need` and an `urgent` priority exist so a citizen can ask for faster or assisted handling. Screen-reader and keyboard testing of a real page is not done because there is no page yet.

## Operational runbook

- Dashboards (to be built from `metrics()` and `onEvent`): recorded, contested, resolved, escalated, overdue, denied, open contests.
- Alert suggestions: any `contest_overdue`; `denied` rising quickly (probe); `verifyAudit().ok === false` (page immediately).
- Run `sweep` at least hourly and `applyRetention` daily from a system actor.
- Corrupt chain: stop writes, export the last good prefix, restore from the anchored head, record the incident.
- Wrong rule shipped: remove the version from `supportedVersions` (new records fall back to manual review), then use `rollback` on affected records after review.
- Rollout: ship dark, run in shadow beside the current routing, enable explanations for one route, then widen. Rollback is removing the call sites; no data migration is needed because the module owns no storage.

## Limits

- In memory only; persistence, indexing and multi-process locking are not provided.
- Defaults (SLA hours, retention days, thresholds) are placeholders for the operator to set. They are not commitments or legal advice.
- Confidence comes from the caller. This module does not evaluate or train any model, so there is no model evaluation here.
- Suggestions stay advisory. This module cannot make a final decision.
