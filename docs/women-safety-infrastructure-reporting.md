# Women-safety infrastructure reporting with privacy-safe evidence (#2814)

Engine: `src/services/womenSafetyInfrastructureReportService.js`. Tests: `src/services/womenSafetyInfrastructureReportService.test.js`.

A pure, dependency-free, in-memory library for reporting INFRASTRUCTURE faults that affect safety and access (lights out, dark stretches, blocked or damaged footpaths, missing ramps, overgrown sightlines). It adds no UI, storage or network code and changes no existing file.

## Scope boundary

The module is deliberately narrow. It does not take reports about people or incidents:

- There is no field for a person, suspect, victim, vehicle or exact location. Such keys (and `riskScore`, `dangerScore`, raw `photo` or `image` data) are rejected at any depth.
- Free text that reads like a personal incident (a short, editable list in `INCIDENT_TERMS`) is NOT stored. The caller gets error code `incident_redirect` and a message pointing to the incident or emergency route. The deployer must supply that route and its contact details; none are invented here. The word list is a safety net, not a classifier, and will miss some wording; the form UI must also state the scope up front.
- There is no individual risk score and no area "danger" score anywhere.

## Official sources

`sources` (`workflow`, `routing`, `review`) ship as `unverified-placeholder` entries with `url: null` and `lastVerified: "2026-12-08"`. Department keys in `CATEGORIES` and SLA hours are placeholders for the local team to set. No law, scheme, helpline number or statistic is asserted.

## Workflow

States: `received, triage, verified, assigned, in_progress, resolved, not_actionable, review_requested, merged, closed`.

```
received -> triage (system or counter staff) | verified | merged
triage -> verified | not_actionable | merged            (triage officer)
verified -> assigned (system or officer) | merged
assigned -> in_progress (field crew) | verified (officer)
in_progress -> resolved (needs a work order reference) | assigned
resolved -> closed | review_requested (reporter or counter staff)
not_actionable -> review_requested | closed
review_requested -> verified | closed (a different officer than the one who decided)
merged -> closed
```

`TRANSITIONS` is exported. The `system` role cannot reach `not_actionable`. Only a triage officer can, with a reason code and plain reason; the record notes that the review route and non-digital alternative were shown.

## Routing and eligibility

Every category is accepted: there is no eligibility test that can turn a report away. Routing uses the category default department. An optional injectable `lookupDepartment(cellId, category)` may refine it (for example by ward). If it throws or returns a malformed value, routing falls back to the category default, sets `routing.degraded`, adds a `routing_lookup_failed` flag and the report still moves on.

## Data model (schema version 1)

`id`, `ref` (`SAF-XXXXXXXX`), `state`, `category`, `channel`, timestamps, `site {id, la, ln}` (a cell of about 110 m, the exact point is discarded), `description`, `details {lightsOutCount, nearTransitOrCrossing, affectsAccessibleRoute}`, `reporter {anonymous, secretHash, language}`, `evidence[]`, `urgency`, `routing {department, degraded, dueAt, source}`, `duplicates[]`, `flags[]`, `decisions[]`, `reviews[]`, `resolution`, `outbox[]`, `audit[]`.

## Evidence and provenance

Evidence items are metadata about a photo of infrastructure: `kind: infrastructure_photo`, a SHA-256 `contentHash`, `capturedAt`, `receivedAt` (set by the engine), `source` (`reporter_device` or `counter_scan`). The reporter or counter must declare `noPeopleVisible: true`. Raw images never enter this module; the deployer must store them separately, strip EXIF location data and have a reviewer check for people or vehicle plates, because a declaration is not a detector. Capture times missing, in the future, or older than `evidenceMaxAgeDays` (14) add flags for the reviewer; they never reject the report.

## Duplicate detection

Same category, open state, same or neighbouring cell (3 x 3), within `duplicateWindowDays` (45). The report is linked and flagged; a triage officer decides whether to merge (`mergeInto`). Merging adds to the target's count and re-evaluates its urgency.

## Urgency (advisory, ordering only)

`assessUrgency` is a transparent sum of points: category base, near transit or crossing, three or more lights out, affects an accessible route, corroborated by two or more reports. Points map to `routine`, `soon`, `urgent` (4 points or more). Each factor is listed, `confidence` reflects how many details were given, and `urgent` sets `reviewRequired`. The tier only sets the SLA and the order of work; it never refuses anything. It is a hand-weighted rule set, not a trained model, and the weights are placeholders for the local team to agree.

## Infrastructure-only trend map

`trendMap` returns counts of open and resolved reports per coarse cell (about 1.1 km) and category, with `confidence` and an explanation string. Cells with fewer than `trendMinReports` (3) reports are hidden and counted in `suppressedCells`. The output has no report ids, references, reporter data, times of day, ranking or danger label, and carries a notice that it is not a safety score. Small-number suppression reduces, but does not remove, re-identification risk in very sparse areas; publish at the coarser cell size or a higher minimum if needed.

## Reporter identity protection

Reports are anonymous. The reporter gets a reference and a follow-up secret once (a generated secret, or one they choose). Only a salted SHA-256 hash is kept. Status, review requests and corrections need both reference and secret; every miss gives the same error and does the same comparison work. The salt (at least 16 characters) is supplied by the deployer. Notifications carry only reference, state and language. Phone numbers, names and addresses are never stored; a counter clerk who writes them down on paper must follow local rules outside this module.

## Human review, correction and non-digital routes

Review of a `not_actionable` or `resolved` report is requested by the reporter or counter staff and decided by a different officer than the original decider. Corrections are recorded without changing state. `nonDigitalOptions()` (counter, phone, paper) is part of every status view. Offline or counter capture uses `applyOfflineBatch`: client `opId` makes re-sends safe, `clientSeq` orders operations, `capturedAt` is kept as provenance, and each rejected operation (including incident redirects) is reported with its code.

## Audit trail and roles

Every state change, routing decision, merge, correction and purge appends to a SHA-256 hash chain; `verifyAuditChain` detects edits and deletions. This is tamper evidence, not write-once storage. `view(id, role)` gives fixed field lists per role; reporters see reference, state and category only; the `analyst` role has no per-report access and uses `trendMap`.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Routing lookup down or malformed | Category default, `degraded`, flagged |
| Notifier down | Report proceeds; outbox retries; after 5 attempts `gave_up_use_counter_or_phone` |
| Locale missing or incomplete | English |
| Evidence problems | Flag for reviewer, report kept |
| Resolved but never confirmed | Listed by `staleResolved`; never auto-closed |
| Overdue work | Listed by `overdue` with hours late |

## Status tracking and languages

`statusView(ref, secret, language)` returns short strings (headline up to 40 characters, next step up to 120), the expected-by time, whether review can be requested, non-digital options and three source citations. English and an ASCII pseudo-locale (`x-pseudo`) ship; `missingLocaleKeys` checks any added table. No real translation is included; they need native-speaker review.

## Retention

`retentionDaysAfterClose` (365, placeholder). `purgeDue` clears description, evidence hashes, reporter data and review text on closed reports, and keeps counts and the audit chain.

## Accessibility notes

Plain short status text, non-digital channels for every step, no requirement to supply a photo or any identity. UI accessibility (contrast, focus order, screen reader testing) is not part of this module.

## Limits

In memory, single process; coordinates are rounded in degrees (cell width shrinks toward the poles); hours and SLA values are placeholders; the incident word list is English only.

## Rollout and rollback

Additive and unused by existing pages. Suggested rollout: counter-assisted reports in one ward first, then public form behind a flag, with the incident redirect text and route agreed with the responsible team before launch. Rollback is turning the flag off; the engine has no migration state.

## Not covered here

UI and mobile screens, real translations, persistence, an image store with EXIF stripping and reviewer workflow, a deployed notifier, verified official-source references, the incident or emergency redirect route, and legal or policy review.
