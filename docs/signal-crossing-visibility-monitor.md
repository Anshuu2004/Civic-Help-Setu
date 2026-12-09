# Traffic-signal outage and pedestrian-crossing visibility monitor (#2723)

Status: core module. `src/services/signalCrossingMonitorService.js` is a pure, dependency-free library
with tests. Since #2743 it is used by an end-to-end citizen and municipal workflow (page, API, storage,
review, status and escalation) described in `docs/signal-outage-workflow.md`. That workflow uses the rules,
review queue and audit chain from this module but not its image, model or calibration parts: citizens
report without a photo. Last verified: 2026-12-09.

## What is and is not included

Included: report schema and strict validation, privacy attestation, a deterministic image quality gate
and exposure stretch, a replaceable inference contract with fallback, isotonic confidence calibration,
threshold bands, deterministic priority and SLA escalation rules, municipal asset linkage,
de-duplication, incident history, a human review queue with correction and appeal, a hash-chained audit
log, a retention schedule helper, a message catalog and an evaluation harness.

Not included in this module (see "Remaining work"): a camera or upload pipeline, OpenCV itself, any
trained model or weights, real face and plate masking. Persistence, HTTP routes, in-app notifications and a
UI now exist in the #2743 workflow (`docs/signal-outage-workflow.md`); e-mail, SMS or push delivery do not.

Additive options used by that workflow (all default to the previous behaviour):

- `createAuditLog({ head })` and `verifyAuditChain(list, { startSeq, prevHash })` continue a chain from a
  stored head, so the audit log can be persisted in windows.
- `createReviewQueue({ initialItems })`, `createIncidentStore({ initialIncidents, newId })` and the matching
  `createSignalCrossingMonitor` options (`auditHead`, `initialIncidents`, `initialReviewItems`,
  `newIncidentId`) rebuild the engine from stored state for one request.
- `validateReport(raw, { imageOptional: true })` and `createSignalCrossingMonitor({ imageOptional: true })`
  accept a report without an image; image fields are then null. Without the option an image is still
  required.

## Data flow

```
client (masks faces and plates on device or in an upload worker)
  -> validateReport            reject unknown fields, unmasked images, PII, embedded media
  -> assessImageQuality        deterministic metrics: exposure, contrast, focus, clipping
  -> inferFn (replaceable)     returns { modelVersion, condition, score } or fails
  -> runInferenceSafely        timeout, throw, malformed output -> manual fallback
  -> buildTriage               calibrate, apply thresholds, ADVISORY result
  -> linkAsset                 nearest municipal asset of the same type, or "ambiguous"
  -> incident store            merge duplicates, count distinct reporters, compute priority
  -> review queue              a person confirms, corrects or dismisses
  -> escalation rules          SLA clocks start only after human verification
  -> audit log                 every step, hash chained, no personal data
```

Probabilistic and deterministic parts are separate. The model only proposes a `condition`. Priority,
tiers, SLA targets and escalation come from `computePriority` and `evaluateEscalation`, which use no
model output other than the human-confirmed condition. Every result carries `modelVersion`,
`ruleVersion` and `modelContractVersion`.

## Data model

Report (input): `reportId`, `assetType` (`traffic_signal`, `zebra_crossing`, `road_sign`), `roadClass`,
`location {lat, lon}`, `capturedAt` (UTC ISO-8601), optional `declaredCondition` and `reporterBucket`,
and `image { sha256, widthPx, heightPx, privacy { facesMasked, platesMasked, maskVersion } }`.
Stored report: location rounded to 4 decimals, image hash only, no pixels.

Incident: `id`, `assetType`, `assetId` or null, `condition`, `status` (`open_unverified`, `verified`,
`dismissed`, `resolved`), `distinctReports`, `priorityScore`, `tier`, `priorityFactors`, `modelVersion`,
`ruleVersion`, `history[]`.

Audit entry: `seq`, `at`, `type`, `actorId` (opaque), `actorRole`, `subjectId`, `data`, `prevHash`, `hash`.

## Privacy and the no-recognition rule

- No facial recognition and no identification of road users. The module has no image decoder and never
  receives pixels in a report. It receives a hash plus an attestation that faces and number plates were
  masked upstream. Reports without the attestation are rejected and the rejection is audited without the
  payload.
- `findForbiddenContent` rejects keys and values that look like biometrics, embeddings, plates, names,
  phone numbers, e-mail addresses, data URIs or oversized blobs, in reports, audit data and review items.
- Locations are coarsened to 4 decimals (about 11 m) on the way in. Assets are public street furniture,
  not homes.
- `reporterBucket` is an opaque pseudonymous bucket chosen by the caller. It is used only to avoid counting
  one reporter many times.
- Nothing is written to a blockchain. If an integrity anchor is wanted later, anchor `audit.head()`, a
  non-identifying SHA-256, or a signed record.

## Preprocessing (OpenCV-equivalent, deterministic)

`assessImageQuality` computes mean luma, contrast (standard deviation), Laplacian variance (the same
focus measure as `cv2.Laplacian(img, CV_64F).var()` with a 4-neighbour kernel) and clipped fraction,
and flags `too_dark`, `too_bright`, `low_contrast`, `blurry`, `clipped`, `too_small`. `stretchContrast`
does a percentile stretch. Limits are placeholders and overridable. Low quality never blocks a report. It
lowers the confidence band and adds a reason so a reviewer knows to look harder. A production pipeline
can run real OpenCV and pass the same numbers.

## Confidence and thresholds

`fitCalibration` fits a monotone step calibration (pool adjacent violators) from labelled
`{score, correct}` samples and returns ECE. `buildTriage` maps a raw score to a calibrated value. Bands:
`high` at or above `suggestMin` (0.85), `medium` at or above `reviewMin` (0.5), otherwise `low` and the
suggestion is dropped. With no calibration the suggestion is dropped too. Every band still needs human
confirmation. These numbers are placeholders to be set from a real evaluation.

## Rules and escalation

Priority = base severity of the confirmed or suggested condition x road class weight x night multiplier
(signals and crossings) x peak multiplier (signals) x repeat factor (distinct reporters, capped). Night and
peak bands, and the UTC offset, are supplied by the jurisdiction; nothing is assumed. Tiers: urgent,
priority, routine. SLA targets (4, 24, 72 hours) are placeholders. After human verification, exceeding the
SLA escalates to a supervisor and exceeding twice the SLA escalates to the department head. An unverified
incident older than the verification SLA notifies the review lead. This is a work-routing aid. Nothing here
issues a penalty, fine, enforcement action or emergency decision.

## Asset linkage, de-duplication, history

`linkAsset` matches the nearest same-type asset within 40 m. Two near-equal candidates give `ambiguous`
and the candidates, so a person picks. Reports for the same asset (or the same 30 m area when no asset is
known) inside 6 hours merge into one incident. Identical image hashes and repeated reporter buckets count
once, so repeating a report cannot inflate priority. `historyForAsset` gives the incident history.

## Human review, override and appeal

`createReviewQueue` provides role-based permissions (`reviewer`, `supervisor`, `maintenance`, `reporter`,
`auditor`), claim and decide steps, correction with a final label, and an appeal path with a four-eyes
rule (the appeal reviewer must differ from the original reviewer). Denied actions are audited. Incidents
change status only through `applyReview` with a decided review item. `explainTriage` produces a plain
explanation with the model and rule versions.

## Threat model (summary)

| Threat | Mitigation in this module | Left to deployment |
| --- | --- | --- |
| Smuggled identifying data | strict schema, forbidden-content scan, no pixels | upload scanning, size limits |
| Brigading or spam | distinct-reporter counting, capped repeat factor, de-duplication | rate limits, abuse detection |
| Model failure or poisoning | safe fallback, calibration, human confirmation, model version in every result | model supply chain, drift monitoring |
| Audit tampering | hash chain, verify() | external anchoring of the head hash |
| Privilege misuse | role map, denied actions audited, four-eyes on appeal | authentication, real identities |
| Over-reliance on ML | advisory flag, no automated escalation before verification | training, policy |

## Failure and fallback

Inference timeout, exception, malformed output or no model configured: the report is still accepted, the
mode is `manual_fallback`, the declared condition is carried as context, and a review item is created with
reason `manual_fallback`. A missing calibration, a low-confidence score or a low-quality image all route to
review. Nothing is silently dropped.

## Retention

`retentionDecision` and `applyRetention` implement a configurable schedule with legal hold, a safe default
for unknown classes (retain) and tombstones that keep only an id, a class and a content hash. Defaults
(30 days for unverified or dismissed reports, 1095 days for verified incidents and audit events) are
placeholders and need local legal review.

## Accessibility and language

Messages live in a catalog with an English base, a `register` hook for other locales, fallback to English
and `missingKeys` so translation gaps are visible. All shipped strings are plain ASCII and written to be
read by a screen reader. The user journey itself (mobile capture, forms, screen reader labels) is UI work
that is not part of this module. No claim of accuracy is made in any message.

## Limits

The module itself is in-memory (store capped at 100000 incidents); the #2743 workflow persists its
state and rebuilds the engine per request. No timezone database, so the
jurisdiction supplies a fixed UTC offset. Evaluation tests use seeded synthetic data and prove the harness
is correct and reproducible, not that any real model is accurate.

## Rollout and rollback

Ship behind a feature flag with the module unused. Roll out in order: shadow mode (model suggestions
logged, review only), one pilot area with manual verification of every incident, then wider use. Roll back
by switching the flag off. The module holds no persistent state of its own, so rollback leaves no
migration.

## Remaining work before production

Upload and masking pipeline, an actual OpenCV and model service with an evaluated dataset, e-mail, SMS or
push notification delivery, a scheduled escalation job, a retention purge job, multilingual UI and
accessibility testing with real users, real municipal asset registry integration, and legal and
data-protection review. Persistence, authentication, a mobile-friendly English UI and in-app notifications
were added in #2743 (`docs/signal-outage-workflow.md`).
