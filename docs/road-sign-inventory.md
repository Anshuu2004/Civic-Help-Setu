# Road-sign readability and missing-sign inventory (#2730)

Module: `src/services/roadSignInventoryService.js`. Tests: `src/services/roadSignInventoryService.test.js`.

A pure, dependency-free core for an inspection mode. It takes sign detections from a replaceable detector, scores readability and occlusion deterministically, matches detections to a geospatial sign inventory, flags signs that are likely missing, damaged or hard to read, and ranks them for human inspection. It has no storage, network access or UI of its own. The manual inspection workflow from #2750 uses it; see `docs/road-sign-inspection-workflow.md`.

## Scope and honesty
- No detector or model weights are included. A detector supplies detections; this module validates and uses them. Readability uses measured visibility values (occlusion fraction, contrast, blur variance, tilt, apparent size), not detector confidence.
- OpenCV is not added. Blur and light values are inputs that an OpenCV step can compute upstream.
- The sign taxonomy is a generic test list. A real deployment uses the national sign code and legal review.
- Weights, thresholds and zone names are placeholders. Fixtures are synthetic.

## Data flow
```
detector (not built) -> validateDetection (privacy gate, confidence disposition)
  -> scoreReadability -> planCrop -> matchDetection (class, distance, facing)
  -> findMissingSigns (survey coverage) -> prioritiseFinding (rules)
  -> review queue (human) -> buildInspectionTask (inspection request only)
```

## Data model
Detection: `detectionId`, `signClass`, `confidence`, normalised `bbox`, `location`, `locationAccuracyM`, `cameraHeadingDeg`, `capturedAt`, `visibility { occlusionFraction, contrast, blurVariance, tiltDeg }`, `modelVersion`. Inventory asset: `assetId`, `signClass`, `lat`, `lng`, `facingDeg`, `zone` (`school_zone`, `intersection`, `high_risk`, `standard`), `lastInspectedAt`, `status`. Survey frame: `location`, `headingDeg`, `quality`.

## Rules enforced in code
1. Only taxonomy classes are accepted. Person, face, pedestrian, vehicle and plate classes are rejected and nothing else about them is recorded; the survey result only counts them.
2. Confidence decides only the disposition: accept (0.8 and up), human review (0.5 to 0.8), discard.
3. Readability bands are readable, degraded, poor, unreadable; more than half occluded can never be `readable`.
4. Only a padded tight crop around the sign can be kept, only when a human needs it, never a full frame, never when the crop is large enough to hold a person or plate, and staff view requires redaction first.
5. Matching uses class, distance (radius grows with GPS accuracy, capped) and facing direction. Close calls are `ambiguous`; no match is `unmatched_detection` for a human to add. Nothing is added to the inventory automatically.
6. A sign is `likely_missing` only if enough good-quality frames looked at it from close range and no detection matched. Poor coverage gives `not_assessed`, never "missing". It is a hint for inspection.
7. Priority = zone weight + sign class weight + finding weight + overdue-inspection bonus. Confidence is not an input and no automatic action is ever taken.
8. An inspection task needs a human-approved review item and states that it is an inspection request only.

## Human review, appeal and audit
The shared review queue accepts only human actors in the allowed role (inspector or supervisor), needs a written reason, supports approve, reject and correct, and lets an appeal be resolved by a different person. The audit log is a hash chain that drops personal-looking keys and never stores free text. Pass `sign` for a real signature in production. Nothing here is meant for a blockchain.

## Benchmark
`evaluatePredictions` reports precision, recall and F1 per class, per subgroup (for example day and night) and for the low-quality slice, and withholds numbers below minimum support. `checkBenchmark` fails closed: any class or slice that is thin or below target is listed. The tests run it on synthetic samples only; no real benchmark dataset exists in this change.

## Threat model
| Threat | Mitigation |
| --- | --- |
| People, faces or plates captured by the survey | Prohibited classes rejected; tight crops only; redaction before staff view; short retention |
| False "missing" claims | Coverage and quality requirements; hint only; human approval |
| Detector error or drift | Readability independent of confidence; review band; benchmark check |
| Spoofed GPS or frames | Accuracy-bounded radius; ambiguity outcome; human review |
| Automatic enforcement | None exists; tasks are inspection requests only |
| Tampered history | Hash-chained audit log |

## Failure and fallback
Detector unavailable: survey result is flagged as possibly incomplete. Low-quality or thin coverage: `not_assessed`. Bad inventory rows: skipped and counted. Ambiguous match: shown to a human.

## Privacy and retention
Keep only needed crops, delete after 30 days (suggested, needs local legal review), keep the audit trail without image content, and keep no personal data.

## Accessibility and languages
The module returns structured codes for a UI to render in plain language and in the user's language. The inspection workspace from #2750 renders them in English, Hindi, Bengali and Tamil.

## Limits
Missing-sign inference uses straight-line geometry and a simple coverage model; it can miss signs hidden by terrain or buildings and cannot tell a removed sign from a stolen one. Facing checks assume the inventory heading is accurate.

## Rollout and rollback
Additive. The manual inspection workflow (#2750) uses the scoring, matching, priority, review and task rules; the detector and survey path is still unused. Run in shadow on past surveys, compare with manual inspection, tune weights with the authority, then enable behind a flag. Rollback is turning the flag off; there is no migration.

## Not covered here
A trained and benchmarked detector, OpenCV preprocessing and redaction, image upload and storage, real inventory data, and legal review of the sign taxonomy. Manual inspection records, inspector and supervisor screens, storage and translations are in #2750 (`docs/road-sign-inspection-workflow.md`).
