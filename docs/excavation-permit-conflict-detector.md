# Roadwork excavation permit conflict detector (#2773)

Engine: `src/services/excavationPermitConflictService.js`. Tests: `src/services/excavationPermitConflictService.test.js`.

A pure, in-process library with no storage, network or UI. Nothing imports it yet. The clock, the actors and the external plan feeds are passed in, so results are deterministic and testable. Wiring it to a permit form, a map and a database is a follow-up (see "Not in this change").

## What exists already and how this fits

- `utilityOutageAssistanceService.js` and the Kerala building-permit status module help citizens understand outages and a building permit. Neither compares excavation footprints or dates.
- `geoShardedDiscoveryService.js` indexes offices for nearby search. This module has its own small grid index for footprints.
- `publicWorksInspectionLedgerService.js` records inspections of a works project. It does not detect clashes between works.

## Data model

Permit (strict allow-list; there is no free-text field, so no personal data can enter): `utilityType`, `workType`, `ward`, `roadId`, `footprint` (GeoJSON `Point` or `LineString`, up to 100 points, at most 0.2 degrees across), `widthM`, optional `depthM`, inclusive `startDate` and `endDate`, and `isEmergency` with a reason of 10 to 200 characters. Duration is limited (`maxDurationDays`, default 180) and the start may not be in the past or more than a year ahead. The applicant organisation comes from the actor, not the payload.

Other record kinds: `planned_work` (registered by an authority or imported from an external feed) and `resurfacing` (a completed resurfacing with its date). Permit states: `submitted`, `under_review`, `needs_changes`, `approved`, `completed`, `rejected`, `cancelled`.

## Conflict rules (`epc-rules-1`)

| Type | Fires when | Severity |
| --- | --- | --- |
| `spatiotemporal_overlap` | footprints (including width) touch and date ranges overlap | `block` against an approved permit or planned work, `review` against a pending permit |
| `utility_clearance` | different utility types that are configured as incompatible are closer than `clearanceM` and overlap or fall within `coordinationWindowDays` | `review` |
| `resurfacing_moratorium` | a cut (not itself a resurfacing) touches a road resurfaced within `moratoriumDays` | `block`, or `review` for emergency works |
| `duplicate_application` | same applicant and utility, touching, overlapping dates | `review` (replaces the overlap conflict for that pair) |
| `coordination_opportunity` | nearby works within `opportunityWindowDays` of each other, no overlap | `info` |

Rejected, cancelled and completed records are ignored (except resurfacing records for the moratorium). Distances use a flat-earth approximation around each pair, which is accurate to well under a metre at city scale. Coordinates are rounded to 6 decimals (about 0.1 m).

The clearance distance, the incompatible-utility pairs and the moratorium length in `DEFAULT_CONFIG` are placeholders for tests. They are not a statement of any local code. A deployment must set them from the authority's own rules.

A uniform grid index limits candidate pairs; a test compares its results with a brute-force scan on 160 seeded random works and requires identical conflict sets.

## Review workflow

The detector never approves. Any conflict above `info` sets `requiresAuthorityReview`. To approve, a reviewer must put the permit under review, acknowledge every non-overridden `review` or `block` conflict by id, and give a reason. A `block` conflict also needs an authority head and a written override reason of 20 to 300 characters. A reviewer cannot decide a permit they submitted. Amending a permit creates a new revision and new conflict ids, so old acknowledgements do not carry over.

## Disputes and corrections

An applicant can dispute a conflict on their own permit. A reviewer accepts or rejects it with a note. An accepted dispute marks the conflict `overridden` (it stays visible in the record); disputes about `block` conflicts need an authority head.

## Rescheduling and evaluation

`earliestFeasibleStart` searches day by day (up to `rescheduleHorizonDays`) for the first start with no `block` or `review` conflict, keeping the duration. `baselineStart` is the naive alternative: start the day after the latest conflicting end. `evaluateRescheduling` reports mean delay for each, how often the baseline start still conflicts, and a seeded bootstrap interval for the difference. The tests use synthetic cases, so they show the harness and the maths work, not real-world benefit. The suggestion is advisory and a new application is checked again.

## Access control and privacy

| Role | Can |
| --- | --- |
| `applicant` | submit, amend, cancel and dispute its own permits; see conflicts with the other work's utility, kind and dates but not its id or organisation |
| `ward_officer` | read records in its wards, with ids |
| `reviewer` | review and decide, register planned works and resurfacing, resolve disputes, export, sync feeds |
| `authority_head` | reviewer plus override `block` conflicts |
| `auditor` | read everything, read the audit log, export |
| `admin` | all of the above |
| `public` | notices only |

Public notices list ward, road, utility type, dates and `scheduled` or `in_progress`. They carry no organisation, conflict or reviewer information. Every action, including denials, goes to a hash-chained audit log that holds ids and codes, not free text. CSV export neutralises leading `=`, `+`, `-`, `@`, and ids cannot contain those characters anyway.

## Freshness and failure handling

Imported plans record when they were fetched. A conflict that depends on data older than `staleDays` carries the `stale_source` flag. `syncExternalPlans` takes an injected adapter, enforces a timeout, validates every row, and replaces that source's previous plans only after the new batch parsed. On failure the last good plans stay in place, the source is marked `degraded` and the result says `servingLastGood`.

## Threat model

| Threat | Control |
| --- | --- |
| Applicant learns a competitor's plans | applicants see only utility, kind and dates of conflicting work |
| Approval by accident or automation | no code path approves; acknowledgement and head override are explicit and audited |
| Poisoned feed | strict row validation, atomic replacement, timeout, last-good fallback |
| Huge geometries slowing the index | point and extent limits, capacity limit |
| Audit tampering | hash chain, `verifyAuditChain` |

## Retention

Not implemented here. Suggested defaults: keep permit records for 7 years after completion, keep audit entries for 36 months, and keep the resurfacing records for as long as the moratorium rule is in force.

## Accessibility

No UI in this change. Results are plain rows with a text type, a text severity and a text detail sentence, so a table-first page can show them without relying on colour. Dates are ISO strings.

## Limits

In-memory. Defaults: 20,000 records. The grid index keeps conflict search near linear in the number of nearby records. Time handling is in whole days in UTC.

## Rollout and rollback

Run in shadow mode first: compute conflicts for new permits and show them to reviewers only. Then show applicants their own summaries. Rollback is turning the flag off; the module keeps no state outside the process.

## Not in this change

- A permit form, map or review page, API routes, persistence, authentication and role assignment (the module trusts the actor it is given).
- Real permit, utility and resurfacing data and the real clearance and moratorium rules; the defaults are placeholders.
- Depth-based utility separation (depth is stored but not used in rules), polygon footprints, and notification delivery.
- A legal review of the review and override process.
