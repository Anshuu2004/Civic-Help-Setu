# Accessible-footpath obstruction and broken-ramp audit (#2722)

Module: `src/services/footpathAccessAuditService.js`. Tests: `src/services/footpathAccessAuditService.test.js`.

This is a pure, dependency-free decision core. It sits between an upload and inference step and a human review queue. It contains no image processing, no model weights, no network or storage access and no UI. It is not imported by any existing page; wiring it into routes, a review queue screen and a map view is follow-up work (see "Not covered here").

All results are advisory. A model suggestion never becomes a decision, a work order or a penalty without a person confirming it.

## Data flow

```
citizen upload ---> [upload/API]  validateUpload, validateSubmission, rate limit
                        |
                        v
              [OpenCV preprocessing, outside this module]
              blur, brightness, rain-streak metrics, face/plate blurring
                        |
                        v
              [inference, outside this module]  replaceable model, returns class scores
                        |
                        v
   triageReport:  redaction gate -> quality gate -> model gate -> calibrate and
                  threshold -> deterministic domain rules (routing, severity)
                        |
                        v
              [human review queue]  applyReview (confirm / correct / dismiss)
                        |
                        +--> createWorkOrder (only after a human decision)
                        +--> submitAppeal / resolveAppeal (four-eyes)
                        |
              every step appends to the hash-chained audit log
```

Probabilistic output (the model) and deterministic policy (routing tables, severity rubric, timers) are separate: the model only supplies class scores, and the rules in the module only read the suggestions plus caller-supplied reference data.

## Versioning

Every record carries `versions: { module, ruleset, schema, model: { id, version } }`. Audit events carry the ruleset and model version. `SCHEMA_VERSION` is 1. A model is used only if its model card passes `validateModelCard`: a valid id and version, `evaluated: true` and an `evaluationRef`. If the inference result names a different model version than the card, the record goes to manual review.

## Record states

| Status | Meaning |
| --- | --- |
| `blocked_pending_redaction` | Faces or vehicle plates are not marked as blurred or absent. Nothing is classified or stored for review. |
| `rejected_quality` | The photo is unusable (too blurry, too dark, overexposed, too small) or was taken unsafely (moving fast, hazardous position). The reporter is told how to retake it. |
| `needs_manual_review` | No usable model result (inference down, unevaluated model, version mismatch, nothing above threshold). A person chooses the class. |
| `pending_review` | Suggestions exist and wait for a person. |
| `confirmed`, `corrected`, `dismissed` | A person decided. `corrected` records a human override of the model. |
| `appeal_pending` | The reporter appealed a dismissal or correction. |

## Image quality and conditions (night, rain, low quality)

`assessQuality` works on metrics supplied by the OpenCV step: width, height, variance of the Laplacian, mean luma, over-exposed fraction and a rain-streak score. Hard limits reject. Soft problems (low light or night, rain, glare, mild blur) keep the photo but subtract from confidence (capped at 0.5 in total), add `quality_degraded` and always leave the decision to a person. The numeric limits are in `QUALITY_POLICY` and are starting values to be tuned on real data.

## Calibration and thresholds

Raw scores are calibrated with Platt scaling (`applyCalibration`), reduced by the quality penalty and compared with a per-class threshold. `fitPlatt` fits the two parameters deterministically on labelled samples and `expectedCalibrationError` measures the result. Parameters live in the model card, per class with a default. The thresholds in `DOMAIN.classes` are starting values; they must be set from an evaluation on real, labelled local data.

## Evaluation

`evaluatePredictions` gives precision and recall per class and the same figures for slices (lighting, weather, any caller-defined subgroup, and low-quality versus normal input). A slice whose macro recall is more than `maxGap` (default 0.1) below the overall figure is listed in `biasFlags`. A slice with fewer than `minSupport` samples is listed in `insufficientSupport` and no conclusion is drawn. Tests run this on synthetic, seeded data only. No real evaluation dataset or measured model quality is included, and none is claimed.

## Privacy

- Allow-list schema: unknown fields are refused; identity-like field names (face, plate, biometric, embedding, phone, email, person, and similar) are refused by name.
- Reporter is an opaque reference. Location is optional and rounded to 5 decimals. Free text is capped at 280 characters and stripped of email addresses, phone-like numbers and markup.
- Media is referenced only by a SHA-256 of the redacted file. Pixels, faces, plates and biometric templates are never stored in a record, an audit event or a work order.
- Classes outside the domain list are dropped, so a person or vehicle detection can never become a suggestion. The module never infers identity from imagery.
- Public map output carries no evidence hash and no reporter reference, and rounds the position.
- Nothing here writes to a blockchain. If an integrity anchor is wanted, publish only the audit log head hash (`log.head()`), which contains no personal data.
- Retention (`retentionDecision`): rejected or blocked records are deleted after a short window, closed cases lose media first and the record later, open cases and open appeals are kept, and a legal hold stops deletion. The day counts in `DOMAIN.retention` are placeholders for the owning authority to set after legal review.

## Safe upload handling

`validateUpload` checks the file signature (first 12 bytes) against the declared type, caps sizes (10 MiB photos, 50 MiB video), requires a SHA-256 and derives the storage name from the hash, never from the client file name. Antivirus scanning, EXIF stripping and transcoding belong to the upload service.

## Human review, override, appeal

- Roles: `citizen`, `reviewer`, `supervisor`, `auditor`, `system`, with a permission table (`ROLE_PERMISSIONS`). Actors need an opaque id.
- A reporter cannot review their own report. Dismissing or correcting needs a written reason. Manual-review records need the reviewer to choose a class.
- A correction can change class, severity (including above the automatic cap) or the routing destination.
- A work order needs a confirmed or corrected record and a routing destination. It carries only the evidence hash, class, severity, destination and a rounded location.
- The reporter can appeal a dismissed or corrected record within 30 days. A supervisor who is neither the original reviewer nor the reporter resolves it (uphold or overturn).

## Audit trail

`createAuditLog` is append-only and hash-chained (each entry hashes the previous one). `verifyAuditChain` detects edits, deletions and reordering. Details are short scalar values; identity-like keys and long text are refused. Anchoring the head hash in an external system is optional and out of scope.

## Explanation and accessibility

`explainRecord` returns plain-language lines (model and rule versions, confidence and the class threshold, quality notes, fallback reason, review outcome, the appeal route and the limits of the tool). `statusTimeline` returns four steps with a state and a ready-made ARIA label. Only English text is included; a locale that is not supported falls back to English and the result says so (`localeFallback`). Translations, a mobile layout and screen reader testing belong to the UI work.

## Footpath audit rules

- Classes and starting thresholds: obstruction 0.60, missing or broken tactile paving 0.55, steep or broken curb ramp 0.55, encroachment 0.60.
- **Configurable accessibility profile.** This module ships no accessibility standard and no numeric limits. The deploying authority supplies a profile (`validateStandardProfile`): id, version, name, the source of its limits and numeric limits for ramp slope, clear width, curb lip height and tactile coverage. Every checklist result names the profile and source it was checked against. Without a valid profile the checklist is skipped and `standard_profile_missing` is flagged.
- **Checklist** (`evaluateChecklist`): a manual measurement decides `pass` or `fail` against the profile limit. A model-estimated value can only make an item `review_suggested` (never pass, never fail). The visual classes (obstruction, encroachment, missing tactile paving) can only ask for a check on site. Items without data are `unknown`; items the profile does not cover are `not_in_profile`. Every checklist carries `legalFinding: false`.
- **Manual measurements.** A submission can carry measurements (`rampSlopePct`, `clearWidthMm`, `curbLipMm`, `tactileCoveragePct`, method tape, inclinometer or app_assisted); `validateMeasurements` refuses unknown keys and out-of-range numbers. A submitter counts as a trained auditor only if the reporter reference is in the caller-supplied registry. Measurements from anyone else are kept but flagged and do not raise severity. The module cannot check that a measurement was taken honestly; a reviewer decides.
- **Confidence and explanation.** Suggestions show calibrated confidence and the class threshold through `explainRecord`; `explainChecklist` writes one plain sentence per item (measured by hand or estimated, the limit, the shortfall, or "not checked yet").
- **Severity** ranks remediation work, it does not rate compliance: ramp defect 3, other classes 2, +1 when a verified manual measurement is outside its limit, capped at 3 for automatic output (4 only from a reviewer).
- **Ward routing.** The caller supplies wards (bounding box and office). A location outside the wards, in two wards or missing leaves routing empty with a flag for the reviewer.
- **Remediation ticket** (`buildRemediationTicket`): only after a human confirmed or corrected the record. It lists measured shortfalls, items to verify on site, the profile used, the ward office, the evidence hash and a rounded location, and states that it is not a legal finding. No personal data or media.
- **Duplicate grouping.** `clusterAccessReports` groups the same class in the same ward within 15 m (plus location uncertainty) and 30 days.
- **Accessibility testing.** Wheelchair-user testing, screen reader testing and field validation of the rules with trained auditors have not been done. The record, explanation and timeline outputs are structured so a UI can meet accessibility requirements, but that UI does not exist yet.

## Threat model

| Threat | Mitigation in this module |
| --- | --- |
| Identity inferred from imagery or smuggled in fields | Allow-list schema, identity key refusal, class allow-list, no pixels stored |
| Malicious upload | Signature versus declared type, size caps, hash-derived storage name |
| Spoofed or replayed evidence | Evidence hash duplicate check, capture time window, location accuracy handling |
| Report flooding | `checkSubmissionRate`, duplicate grouping |
| Model overreach | Advisory flag, human confirmation required for every work order, automatic severity cap, calibrated and thresholded scores |
| Reviewer misuse | Role permissions, no self-review, mandatory reasons, four-eyes appeal resolution, tamper-evident audit log |
| Prototype pollution through input keys | Own-property lookups and allow-lists only |
| Log leakage | Audit details restricted to short scalars with an allowed key pattern |

A deployment still needs transport security, authentication, authorisation of the real people behind the roles, and rate limits at the edge. None of that is here.

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| Inference service down, timing out or returning bad output | `safeInfer` yields "unavailable"; the record goes to manual review with the reason |
| Model not evaluated or version mismatch | Manual review |
| No class above threshold | Manual review, `no_confident_suggestion` |
| Redaction not complete | Blocked, nothing is classified |
| Reference data missing for routing | Routing left empty with a flag; a reviewer sets the destination before a work order exists |
| Missing location | Flag `location_missing`; clustering treats the report on its own |

## Limits and model limitations

- The module cannot tell whether a model is good. It enforces that an evaluation reference exists and offers metrics to compute it.
- Calibration needs at least 20 labelled samples and in practice many more. Thresholds are untuned defaults.
- Quality limits and day counts are placeholders.
- Night, rain, glare and motion blur reduce model accuracy. The module lowers confidence and requires review, it cannot repair a bad photo.
- Duplicate grouping is distance and time based; it can merge two nearby real problems or split one problem seen from far apart.
- Legal review, accessibility audit and a data protection assessment are required before any production use.

## Rollout and rollback

The module is additive and unused by existing pages, so merging it changes no behaviour. Suggested adoption: run it in shadow mode behind a flag, compare its suggestions with staff decisions, tune thresholds from the metrics, then enable the review queue for a pilot area. Rollback is switching the flag off; records and the audit log are separate data that can be exported or deleted under the retention rules.

## Not covered here

Upload endpoints, a deployed OpenCV worker and model, a real labelled evaluation dataset and its measured precision and recall, the review queue and map screens, multilingual strings beyond English, mobile and screen reader testing, persistence and notification delivery. The acceptance items that depend on these are not claimed.
