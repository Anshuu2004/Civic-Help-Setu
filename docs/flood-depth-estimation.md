# Flood-depth estimation from calibrated street imagery (#2728)

Module: `src/services/floodDepthEstimationService.js`. Tests: `src/services/floodDepthEstimationService.test.js`.

This is a pure, dependency-free core. It turns calibrated camera observations, gauge readings, rainfall and elevation into a graded, advisory flood alert that carries a depth range, sources, times and uncertainty. It has no storage, network access or UI. It is written so an API and a UI can be wired to it later. Nothing in the existing app imports it.

## Scope and honesty
- The "estimator" is reference-object geometry (visible fraction of an object of known height). There are no learned weights in this change. A machine-learning model can be injected as `infer`; it is recorded and compared with the geometry but cannot change the level.
- "OpenCV preprocessing" is represented by a deterministic quality gate (`laplacianVariance`, `assessImageQuality`) that works on pixel arrays and metadata. OpenCV itself is not added as a dependency.
- All thresholds in `DEFAULT_POLICY` are placeholders for tests. A jurisdiction must set and legally review its own values.
- All test fixtures are synthetic. No real camera, gauge or place is described.

## Data flow
```
upload/API (not built)  ->  quality gate  ->  geometry estimate (needs valid calibration)
                                                      |
 gauge, rain, elevation, uncalibrated reports  ->  fuseEvidence  ->  gradeAdvisory (rules)
                                                      |                       |
                                      optional infer() suggestion       publishState
                                                      |                       |
                                         review queue + audit log  <---------+
                                                      |
                                   publishAdvisory  ->  renderAlert (accessible text)
```
Every result carries `versions: { model, rules, schema }`.

## Data model
- Calibration: `cameraId`, `referenceObjects[{ id, heightCm }]`, `residualErrorFraction` (0 to 0.5), `validForDays`, `version`, `calibratedBy`, `calibratedAt`. Status is `valid`, `expired` or `invalid`.
- Camera observation: `cameraId`, `referenceObjectId`, `fullHeightPx`, `visibleHeightPx`, `pixelErrorPx`, `capturedAt`, `quality { widthPx, heightPx, blurVariance, meanLuma }`. No image bytes are handled by this module.
- Advisory: `level` (`none`, `info`, `watch`, `warning`, `emergency_candidate`), `possibleLevel`, `depthRangeCm { lowCm, highCm, lowerBoundOnly }`, `publishState`, `requiredApproverRole`, `reasons`, `reviewFlags`, `issuedAt`, `validUntil`, `sources`, `excludedSources`, `versions`.

## Rules that are enforced in code
1. No valid calibration means no depth. Expired, invalid or mismatched calibrations are reported, not used.
2. Depth is always a range, rounded outward to 5 cm. A fully submerged reference gives a lower bound only.
3. A single uncalibrated photo never produces a depth and never exceeds `watch`. Many uncalibrated photos still cap at `watch` and go to review.
4. The level uses the lower end of the fused range. If the upper end reaches a higher level, `possibleLevel` says so.
5. `emergency_candidate` needs a calibrated depth source plus a second independent kind of evidence (for example heavy rain). Otherwise it is held at `warning`.
6. `info` and `watch` can auto-publish. `warning` and `emergency_candidate` need a human `emergency_officer`. Anything with review flags needs a human.
7. Stale inputs (per-kind maximum age) are excluded, listed in `excludedSources`, and flagged.
8. Disagreeing sources are widened to their hull and flagged `sources_disagree`.
9. If `infer` throws or returns junk, rules still run and the result says `inference: 'unavailable'` and carries a review flag.
10. The module never produces an evacuation instruction; alert text says evacuation orders come from the disaster authority.

## Human review, override and appeal
`createReviewQueue` accepts only `type: 'human'` actors in the required role. A system actor cannot approve. A written reason is required. Decisions are `approve`, `reject` or `downgrade`. A decided item can be appealed (the appeal text is stored as a length only) and resolved by a different person (four-eyes). Overturning flips the decision and is audited.

## Audit
`createAuditLog` is an append-only hash chain (`prevHash`, `hash`). The default hash is a non-cryptographic 53-bit hash; pass `sign` to use a real HMAC or signature. Detail keys that look personal (name, email, phone, address, image, photo, face, plate, token, gps, lat, lng) are dropped, strings are truncated, and only primitives are kept. Only non-identifying hashes may ever leave the system; nothing here is meant for a blockchain.

## Accessible alerts
`renderAlert` names the level in words (never colour alone), always includes range, sources, time and uncertainty, uses `role="alert"` with `aria-live="assertive"` only for warning and above, strips markup characters from the place label, and falls back to English with `localeFallback: true` for an unknown locale. `registerLocale` accepts only complete catalogs, so a half-translated alert cannot be shown. Only English is shipped. Hindi and other languages need reviewed translations and are not included.

## Evaluation harness
`evaluateEstimates` computes precision, recall and F1 for the "warning and above" class overall, per subgroup, and for the low-quality slice, reports the abstain rate, and refuses to give numbers for groups below a minimum support. The tests run it on synthetic samples only. No real evaluation dataset exists in this change.

## Threat model
| Threat | Mitigation in this module |
| --- | --- |
| Fake or staged photo used to trigger a major alert | Uncalibrated photos cannot produce depth or exceed `watch`; emergency needs calibrated source plus independent evidence plus human approval |
| Spoofed or faulty gauge | Range check, tolerance, conflict detection (`sources_disagree`), human review |
| Replay of old data | Per-kind maximum age; stale data excluded and reported; advisory expires |
| ML model gives a confident wrong answer | Model output cannot change the level; disagreement raises a review flag |
| Reviewer impersonation or automation | Human-actor and role checks; reasons required; audit chain |
| Personal data in logs | Audit key filter and truncation; module takes no image bytes or identities |
| Markup injection through place labels | Label is reduced to letters, digits and basic punctuation |

## Failure and fallback
| Failure | Behaviour |
| --- | --- |
| Inference down or invalid output | Rules-only result, flag `inference_unavailable_rules_only`, routed to a human |
| Calibration missing or expired | Camera input excluded with reason; other sources still used |
| All inputs stale | `none` with reason `no_fresh_depth_data`; stale list reported |
| Unknown locale | English with `localeFallback: true` |
| Approval not given or expired | `publishAdvisory` throws; nothing is published |

## Privacy and retention
The module handles numbers and ids only. A deployment must redact faces and number plates before any image is stored, keep original images only as long as the review needs (suggested: delete within 30 days, shorter if not needed), keep audit events without image content, and publish only the range and level. Retention values here are suggestions that need local legal review.

## Accessibility notes
Use the rendered `text` in a live region, show the level as text plus an icon, make the review queue keyboard operable, and keep the alert short enough to read aloud. The UI journey is not built here.

## Limits
Geometry assumes the reference object is vertical, in the water plane and well measured; camera angle and waves widen error that the `pixelErrorPx` and `residualErrorFraction` inputs must capture. Rain and elevation only raise concern; they do not estimate depth. Placeholder thresholds are not validated against any real event.

## Rollout and rollback
The module is additive and unused, so merging changes no behaviour. Suggested rollout: run in shadow beside existing manual reports, compare, calibrate thresholds with the local authority, then enable `info` and `watch` only, with human approval for everything higher. Rollback is turning the feature flag off; no data migration exists.

## Not covered here
Upload API and storage, face and plate redaction of images, real OpenCV pipeline, a trained and evaluated model with a real dataset, deployed notification channels, translated alert text, the user interface, and legal review of thresholds.
