# Civic construction progress estimation from dated site images (#2785)

Module: `src/services/constructionProgressEstimationService.js`. Tests: `src/services/constructionProgressEstimationService.test.js`. Last verified: 2026-12-08.

A pure, dependency-free core that turns dated observations from an authorized fixed camera into a visible-progress estimate per milestone, with an uncertainty range, a time series that flags regressions and implausible jumps, and a comparison with the planned schedule. It adds no UI, storage, HTTP route or camera code and changes no existing file, so nothing imports it yet.

The estimate is a visual aid. It is not a measurement of quantity or quality, not a certification and not a payment decision. Every result carries `paymentDecision: 'never_automated'`. A payment-relevant milestone needs an engineer's measurement and a second person's approval. The module records those two steps and never acts on them.

## What exists already and how this fits

- `publicWorksInspectionLedgerService.js` (#2759) is a hash-linked ledger of human inspections, measurements and decisions. `publicWorksMilestoneEvidenceService.js` and its V2 are milestone workflow state machines. `verifiable-milestone-attestation-trail` anchors approved reports. None of them estimates progress from images, tracks a fixed camera view, or produces an uncertainty range. This module can feed or be compared with them later; it does not import or change them.
- Generic parts (hash, audit chain, calibration, review queue, retention, message catalog) are imported from `toiletInspectionService.js`, and the blur metric from `floodDepthEstimationService.js`, instead of being copied.

## Scope and honesty

- No image model and no OpenCV are included. A replaceable `inferFn` supplies `{ modelVersion, milestones: [{ milestoneId, fraction, score }] }`. Its output is advisory. Without it the module runs in manual mode.
- The fixed-view check uses a coarse 8x8 luma signature (`computeViewSignature`) compared with the signature registered for the camera (`viewDrift`). A device or worker may compute the same signature. It catches a moved camera, not every change of scene.
- Thresholds, weights, roles, retention and uncertainty constants are placeholders for tests. Fixtures are synthetic. No real data, law or statistic is used.

## Data flow

```
authorized camera (registered view signature, authorizedFrom/Until)
  device masks faces, people and plates; only a hash plus metadata is sent
  -> observation { observationId, siteId, cameraId, capturedAt, photo{...}, manualMode? }
  -> validateObservation   closed schema, camera authorization window, privacy attestation
  -> assessCapture         quality + view drift -> retake_required with guidance, nothing stored
  -> inferFn (optional)    fail/timeout/invalid -> manual_fallback
  -> estimateObservation   per-milestone fraction + interval, weighted overall, sequence flags
  -> reviewer              accept, correct (values stored beside model values) or dismiss
  -> progressReport        monotone series, flags, schedule comparison, payment guard
  engineer measurement -> second person approves (fact recorded, no payment action)
```

## Data model (schema `construction-progress/1`)

Site registry (supplied by the deployer): `siteId`, optional `projectId`, `plan`, `cameras[] { cameraId, viewSignature(64 numbers), authorizedFrom, authorizedUntil }`, optional `uploaderIds`.

Plan: `planId`, `version`, `milestones[] { id, name, weight (sum 1), plannedStart, plannedEnd, requires? }`.

Stored observation: site, project, camera, capture time, uploader, photo hash, view drift, model version, per-milestone fraction, interval, confidence and band, flags, limitations, near-duplicate link, review (`by`, `at`, final values, `overrides`), status. No image bytes, no person data, no biometrics.

## How the numbers are made

- Interval half-width per milestone: `0.05 + (1 - confidence) * 0.3 + viewDrift * 1 + 0.03 * (number of soft quality flags)`. Confidence is the calibrated score (`fitCalibration` from the imported helpers). Milestones below the review threshold, or missing, are left unknown and count as the full range in the overall interval. The overall estimate is `null` until every milestone is known.
- The series is smoothed with weighted isotonic regression (built work does not un-build). A raw drop of more than 0.05 below the running maximum is `regression_needs_review`; a gain faster than 0.08 per day is `implausible_jump_needs_review`; two readings at the same time that disagree are `same_time_disagreement`. Nothing is silently corrected; reviewers see the flags.
- Schedule: each milestone ramps linearly between its planned dates. The comparison says `consistent_with_plan`, `visually_behind_plan` or `visually_ahead_of_plan`, using the interval. It is not a delay finding.
- Before/after: per-milestone change; `significant` only when the two intervals do not overlap; same camera required for comparable views.
- Duplicates: observations from one camera within 30 minutes, or with the same photo hash, form a cluster; later members are skipped in the series. If the first one of a cluster is dismissed, the others stay skipped; a reviewer should re-submit the best one.

## Rules enforced in code

1. A camera must be registered and authorized at capture time, and the uploader must be assigned when the site lists uploaders.
2. Faces, people and plates must all be masked before upload (attested); `personDetectedBeforeMask` is required; the reviewer must confirm no people (flag on every record).
3. A model result never becomes a reviewed value by itself. The public report uses reviewed observations only unless `includeUnreviewed` is requested and says so.
4. The uploader cannot review their own observation. A different lead settles an appeal (four-eyes).
5. An engineer records a measurement; a different person approves it. Approval is a recorded fact, not a payment instruction.
6. Idempotent submit by `observationId` and content; same id with different content is a `conflict`; a re-used photo hash is `duplicate_photo`.

## Threat model

| Threat | Control |
| --- | --- |
| Unauthorized camera or uploader | registered camera with authorization window; optional uploader list; denied attempts audited |
| Tracking or identifying people | masking attestation, no person fields, forbidden-key and embedded-media rejection, reviewer confirmation flag |
| Camera moved, spoofed or reused photo | view signature drift check, duplicate photo rejection, near-duplicate clustering |
| Model error, weather or light bias | uncertainty range, view and quality penalties, limitations on every output, estimator evaluation by weather, lighting, device and angle, manual mode |
| Estimate used to pay or penalise | `paymentDecision: never_automated` everywhere, report text, engineer measurement and second-person approval required, schedule wording is visual only |
| Tampering | hash-chained audit log, verifiable; anchor the head off-box in production |
| Injection or oversized input | closed schemas, bounded sizes, prototype-pollution payload rejected |

Free text is stored as a plain string. A UI must render it as text and escape it.

## Failure and fallback

Model absent, throwing, timing out or invalid: `manual_fallback`, a reviewer supplies values (`values_required` if they try to accept nothing). Poor photo or moved view: `retake_required` with guidance. Unsure milestone: unknown, and the range widens.

## Privacy and retention

Raw media must be deleted upstream within `rawMediaMaxDays` (7, placeholder). Observations are kept 1825 days and measurements 3650 days (placeholders). `purgeExpired` removes expired reviewed or dismissed observations and leaves a hash tombstone. Retention values need review by the project authority's data protection lead.

## Accessibility

`describeEstimate` returns a headline, details and flags as plain text for a screen-reader live region; messages sit in a catalog with English fallback. Capture guidance is ordered steps with a manual mode and safety first. Mobile layout and focus handling belong to the UI, which is not part of this change.

## Estimator evaluation

`evaluateEstimator(samples)` takes engineer-measured truth and estimates with intervals and reports mean absolute error, bias and interval coverage overall and per weather, lighting, device and angle group, flags thin groups, error gaps and under-coverage, and recommends `ok`, `limited` or `block`. `service.evaluationPairs` pairs approved measurements with the nearest estimate for that loop. Tests use seeded synthetic data only.

## Limits

No real model, no OpenCV pipeline, no UI, no storage, no authentication, no deployed enforcement. The view signature is coarse. Estimates cannot see hidden work or quality.

## Rollout and rollback

Start in manual mode with reviewers only, collect engineer measurements, run the evaluation, then enable model suggestions per group that passed. Rollback: turn off the feature flag; no existing code depends on this module.
