# Illegal-dumping hotspot discovery with human-reviewed evidence (#2725)

Status: core module. `src/services/dumpingHotspotService.js` is a pure, dependency-free library with
tests. Since #2745 it is used by the citizen reporting and inspection workflow (page `/illegal-dumping`,
API `/api/illegal-dumping-hotspots`, Firestore store); see `docs/illegal-dumping-hotspot-workflow.md`.
Last verified: 2026-12-09.

## Additions for #2745 (additive)

- `validateCitizenReport` and `submitCitizenReport`: a form report (ward, location, waste category, date
  seen, description) with no image. It goes through manual triage, so it is never strong evidence until a
  reviewer marks it as dumping.
- State hooks for persistence: `createAuditLog({ head })` and `verifyAuditChain(list, start)` continue a
  stored chain; the queue and registry accept initial items; `exportState()` returns new audit entries and
  the current records.
- Inspection tracking: `updateTaskStatus` with `INSPECTION_STATUS_FLOW` (open, scheduled, in_progress,
  completed, cancelled) and `INSPECTION_OUTCOMES`. New `inspector` role (task updates only); supervisors
  can also update tasks.
- `createInspectionTask` re-checks the rule on the hotspot's current members before creating a task.
- Fix: a hotspot key could contain a run of 10 or more digits, which the phone-number check then refused
  in audit data. `safeHexKey` picks a hex window without such a run; the `hs-` plus 12 hex format is
  unchanged.

## What is and is not included

Included: report schema and validation, masking attestation, a replaceable vision-classification contract
with fallback and calibration, evidence provenance trail, deterministic DBSCAN clustering and a convex-hull
boundary suggestion, threshold rules, a human review queue for hotspots and reports, false-positive
tracking, boundary correction, appeal, auditable inspection-task creation, a ward heatmap with small-cell
suppression, retention helpers, a message catalog and a metrics fingerprint for reproducible evaluation.

Not included: a camera or upload pipeline, a trained vision model or weights, real face and plate masking.
Persistence, HTTP routes, a ward overview and in-app notifications are added by #2745 outside this module.

## Data flow

```
client masks faces and plates, sends hash + attestation + waste type + ward id
  -> validateReport            strict schema, forbidden-content scan, location coarsened to 3 decimals
  -> inferFn (replaceable)     { modelVersion, label, score }: dumping | clean | not_waste | unclear
  -> buildTriage               calibrate, thresholds; "strong" = high-band dumping. ADVISORY.
  -> provenance trail          captured_masked, received, triaged, human_reviewed, used_in_hotspot, used_in_task
  -> reviewReport (optional)   a reviewer spot-checks evidence: dumping or not_dumping
  -> eligibleReports           time window (30 days), human-rejected and model-clean reports removed
  -> dbscan + convexBoundary   deterministic clusters and a suggested boundary
  -> evaluateHotspotRule       distinct reporters, distinct days, strong reports
  -> hotspot PROPOSED          review item created
  -> human review              confirmed or false_positive, with appeal and four-eyes
  -> createTask (supervisor)   inspection task only, on a confirmed hotspot, with audit inputs
```

## Rules

- A hotspot is proposed only if a cluster has at least 3 distinct reporters, 2 distinct days and 2 strong
  reports (high-confidence model dumping or a human-confirmed report). Placeholders, overridable.
- Repeating a report does not help: identical images and repeated reporter buckets count once.
- The task path: the hotspot must be human-confirmed, the actor must be a supervisor, the task type must be
  on the allow list (`site_inspection` only) and the rule must still be met. There is no fine, penalty or
  identification path. The task stores the rule inputs, rule version and a SHA-256 snapshot hash of the
  hotspot (boundary, rule result, member ids) so the decision can be audited later.
- A later analysis does not overwrite a supervisor-corrected boundary.

## Human review, false positives and appeal

Reports and hotspots both go through people. `reviewReport` marks a report dumping or not_dumping and
records whether the model disagreed. Dismissing a hotspot makes it a `false_positive`; `reviewStats` gives the
false-positive rate, a quality signal for tuning thresholds, not a target. Appeals use the review queue
with a four-eyes rule: the resolver must differ from the original reviewer. An upheld appeal can turn a
false positive back into a confirmed hotspot. Boundary corrections are supervisor-only, validated (3 to 12
vertices, valid coordinates, bounded area) and audited.

## Privacy

No face, plate, biometric or personal data is accepted: the schema is closed, a forbidden-content scan runs
on reports, audit data and review items, and images are represented by a hash plus an attestation. The
model receives a hash and the declared waste type, never pixels. Locations are coarsened to 3 decimals
(about 110 m) on intake and boundary vertices to 4 decimals. The module never tries to find who dumped
waste. Heatmap cells with fewer than 3 distinct reporters are withheld and counted as suppressed, and the
heatmap carries no report ids. Nothing is written to a blockchain; anchor `audit.head()` if needed.

## Evidence provenance

Each report id has a hash-chained trail in the audit log. `provenanceFor(id)` returns the trail and whether
the chain verifies. Purging evidence under the retention schedule leaves a tombstone with an id, a class
and a content hash.

## Reproducible model metrics

`evaluateClassifier` reports per-label precision and recall overall, per subgroup (for example street,
vacant lot, drain edge) and for low-quality inputs, and withholds numbers for groups that are too small.
`metricsFingerprint` hashes the report together with the dataset descriptor and rule and contract
versions, so two runs can be compared exactly. The tests run it on seeded synthetic data. That proves the
harness is reproducible, not that any real model is accurate.

## Threat model (summary)

| Threat | Mitigation here | Left to deployment |
| --- | --- | --- |
| Identifying data smuggled in | closed schema, scan, no pixels | upload scanning, size limits |
| Brigading to create a fake hotspot | distinct-reporter and distinct-day rules, strong-evidence rule, human confirmation | rate limits, account controls |
| Targeting a person or business | no identification path, inspection tasks only, human review, appeal | policy, training |
| Model failure or drift | fallback, calibration, spot checks, false-positive tracking | monitoring, retraining |
| Audit tampering | hash chain | external anchoring |
| Re-identification from heatmap | coarse cells, suppression | publication review |

## Failure and fallback

Model timeout, error or malformed output: the report is accepted with mode `manual_fallback`, it is not
strong evidence, and a person must confirm it before it can count towards a hotspot threshold.

## Retention

Configurable schedule, legal hold, safe default for unknown classes (retain), tombstones for purged
records. Placeholder defaults: raw reports 60 days, dismissed 30, hotspot records 365, tasks and audit
events 1095. They need local legal review.

## Accessibility and language

English message catalog with a locale hook, English fallback and `missingKeys`. Messages are ASCII and state
that a hotspot is a suggestion about a place, not a finding about a person. The map and capture UI are not
included.

## Limits

In memory, single process. DBSCAN is O(n squared) and capped at 5000 points per run. No ward boundaries are
bundled: the caller supplies the valid ward ids. Hull boundaries are suggestions, not legal boundaries.

## Rollout and rollback

Feature flag, unused by default. Shadow mode first (hotspots proposed and reviewed, no tasks), then one
pilot ward, then wider use. Rollback is turning the flag off; the module holds no persistent state.

## Remaining work before production

Upload and masking pipeline, a real evaluated vision model and dataset, ward boundary data and map UI,
persistence, authentication, notification delivery, multilingual accessible UI, and legal and
data-protection review.
