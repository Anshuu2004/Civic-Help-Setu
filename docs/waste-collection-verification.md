# Waste overflow and missed-collection verification (#2739)

Engine: `src/services/wasteCollectionVerificationService.js`. Tests: `src/services/wasteCollectionVerificationService.test.js`.

This is a pure, dependency-free, in-process library. It adds no UI, no storage, no network access and does not change existing code. It is built so the stages can be wired to a real OpenCV worker, a real model, a database and a notification channel later. See "What is not here" for exactly what is missing.

## Purpose

Redacted photos of bins and collection points are checked for overflow, scattered waste and possible missed pickups. Repeat observations over time separate persistent hotspots from one-off events, a pickup schedule is compared with later photos, and ward rules route an inspection task to the right team and contractor. Staff validate every finding before any contractor penalty is even considered.

Every output is advisory. No code path creates a work order, penalty, eligibility denial or emergency action from model output alone.

## Architecture and data flow

```
citizen media + metadata
  -> ingestion        validateSubmission        minimised record, forbidden fields rejected
  -> redaction gate   isMediaReviewable         faces/plates redacted copy only
  -> preprocessing    assessQuality             verdict over metrics supplied by the OpenCV worker
  -> inference        runInference              replaceable adapter, timeout, offline fallback
  -> policy/routing   decideRoute               deterministic thresholds, advisory
  -> domain step      refineDecision            ward inspection team and contractor routing (routeInspection)
  -> human review     createReviewTask / applyReviewAction
  -> escalation       checkSla / sweepEscalations
  -> audit            appendAudit               hash chain, ids and codes only
```

`processSubmission(input, metrics, deps)` runs the stages in order. Only the routes `manual_triage`, `standard_review` and `priority_review` create a review task. `blocked_redaction` and `retake_request` return no task.

### Stages

- Ingestion: media type allow-list, byte and video-length caps, ISO timestamp window (30 days back, 5 minutes forward), coordinates rounded to 5 decimals, consent flag required, unknown fields dropped. Raw bytes, embeddings, biometrics and direct identifiers (`bytes`, `base64`, `embedding`, `biometric`, `plateText`, `phone`, `email`, `name`, `aadhaar`) are rejected, not stored. Free-text notes are stripped of markup, e-mail addresses and phone-like numbers and capped at 500 characters.
- Preprocessing: `assessQuality` turns worker metrics (blur variance, mean luma, clipped fractions, resolution, optional rain and fog scores) into `usable`, a 0 to 1 score, flags, retake advice keys and a condition list (`low_light`, `glare`, `rain`, `fog`, `normal`). It does not read pixels. Missing or non-finite metrics fail closed.
- Inference: the adapter contract is `{ isAvailable?(), classify({ submissionId, redactedMediaRef }) }` returning `{ modelId, modelVersion, detections: [{ label, confidence, box? }], limitations? }`. Output is validated (known labels, 0 to 1 confidence, normalised boxes, at most 50 detections). Model id, version and limitations travel with every decision.
- Calibration: `calibrateConfidence` applies a monotone piecewise-linear table. `fitCalibrationTable` fits one from labelled validation samples with pool-adjacent-violators, and `expectedCalibrationError` measures it. The default is the identity map, which is not calibrated. A real table must be fitted on real validation data.
- Policy: deterministic thresholds, see below.
- Duplicates: `clusterReports` links same-label reports within `radiusM` (30 m) or `sameSegmentRadiusM` (60 m, same road segment id) and `windowHours` (72 h), transitively. Ids and order do not depend on input order. Capped at 5000 reports per call.
- Human review: state machine below.
- Notification: only message keys and plain-text summaries are produced here (`translate`, `describeForScreenReader`). Sending is the caller's job.

## Confidence thresholds and fallback

All values are placeholder defaults in `DEFAULT_THRESHOLDS` and can be overridden per call. The operating department must set them after evaluating a real model.

| Rule | Default |
| --- | --- |
| Calibrated confidence at or above `highConfidence` | 0.85, band `high` |
| At or above `reviewConfidence` and below high | 0.50, band `medium`, priority one step lower |
| Below `reviewConfidence` | `manual_triage`, no suggested label |
| Difficult conditions (rain, fog, low light, glare) | `highConfidence` raised by 0.05 |
| Location accuracy worse than 100 m | `needsLocationConfirmation`, reason `location_uncertain` |

| Situation | Route |
| --- | --- |
| Redaction pending or failed | `blocked_redaction`, no task, model not called |
| Photo unusable (blur, dark, glare, small) | `retake_request` with advice keys, no task |
| Model offline, timed out, threw, or returned invalid output | `manual_triage` with reason `inference_unavailable:<code>` |
| No confident detection | `manual_triage` |
| Detection with priority 1 or 2 | `priority_review` |
| Otherwise | `standard_review` |

Failure details from the model or adapter are never copied into results; only reason codes are.

## Human review, correction, escalation and appeal

States: `queued`, `in_review`, `escalated`, `confirmed`, `corrected`, `rejected`, `appealed`, `appeal_overturned`, `appeal_upheld`, `work_order_authorised`.

| Action | Who | From -> to |
| --- | --- | --- |
| claim | reviewer, supervisor | queued or escalated -> in_review (escalated: supervisor only) |
| release | assigned reviewer | in_review -> queued |
| confirm / correct / reject | assigned reviewer or supervisor | in_review -> confirmed / corrected / rejected |
| escalate | reviewer, supervisor | queued or in_review -> escalated |
| appeal | the original reporter, within 30 days of the decision | rejected -> appealed |
| resolve_appeal | supervisor who did not make the original decision | appealed -> appeal_overturned or appeal_upheld |
| authorise_work_order | supervisor, not the person who confirmed (four-eyes) | confirmed, corrected or appeal_overturned -> work_order_authorised |

- A work order can only be authorised after a human confirmation is recorded (`humanConfirmedBy`). A task straight from the model is `queued` and cannot reach `work_order_authorised`.
- Corrections can change label, location (at most 2 km from the report) and severity (1 to 4). `reject` needs a reason code from `REASON_CODES`; free text is not accepted.
- Every call is pure and returns a new frozen task plus a new audit chain. A denied call returns `ok: false`, the unchanged task and a chain with the denial recorded.
- SLA: `dueAt` comes from the priority (`SLA_HOURS`). `checkSla` gives the escalation level and target role from `ESCALATION_LADDER`; `sweepEscalations` lists tasks that should move up. It only suggests, a human applies `escalate`.

## Roles and access

| Role | Can |
| --- | --- |
| citizen | submit, see the status of their own reports, appeal |
| reviewer | claim, review, escalate, see the redacted media reference |
| supervisor | reviewer rights, resolve appeals, authorise work orders |
| auditor, admin | see process data and audit trail with coarse location, no media reference and no reporter id; admin configures and purges |
| system | the pipeline itself; it can append audit events but cannot act on tasks |

`can(role, action)` uses a closed table and ignores prototype keys. `projectTask` returns the view for a role. These checks are library functions; enforcing them on a server endpoint is the integrating service's job.

## Audit events

`appendAudit` builds a hash chain: sequence number, time, actor role and reference, action, task id, from and to state, outcome (`allowed` or `denied`), reason code, policy version and the previous hash. Actor references must match a safe id pattern, reasons must be in the code list, and nothing else is stored, so no free text or personal data enters the log. `verifyAuditChain` detects edits, removals and reordering. The built-in digest is a 106-bit non-cryptographic hash for in-process tamper evidence; deployments inject SHA-256 through the `hash` option and store the chain head somewhere append-only.

## Privacy, safety and threat model

| Threat | Control |
| --- | --- |
| Faces or plates reach a reviewer or the model | `isMediaReviewable` gates the model and the review queue; only a redacted media reference is accepted |
| Identity or behaviour inferred from imagery | the model contract has defect labels only; no person, plate or behaviour label is accepted by `normalizeModelOutput` |
| Raw media or biometrics stored | forbidden fields are rejected; the record keeps ids, rounded coordinates and codes |
| Contact details leak through notes | notes are scrubbed of e-mail and phone-like text |
| Model output acted on without a human | `advisory`, `requiresHumanConfirmation`, `automatedActions: []`, and the authorise guard |
| Penalty, denial or emergency from model alone | no such action exists in the library |
| Forged or edited audit trail | hash chain verification |
| Privilege misuse | closed permission table, four-eyes on authorisation, original reviewer cannot resolve the appeal |
| Malformed or hostile model output | strict validation; any failure becomes `manual_triage` |
| Prototype pollution through action or role names | `Object.hasOwn` lookups |
| Location precision | coordinates rounded to about 1 m; auditors and admins see about 100 m |

This is not an emergency channel. A citizen-facing UI must show that urgent danger goes to the emergency services, and nothing here replaces that.

## Retention

`sweepRetention(records, now, policy)` returns delete actions without deleting anything. Defaults in `DEFAULT_RETENTION` are placeholders for the operator to set: raw media is deleted as soon as redaction completes and at the latest after 7 days; redacted media after 90 days; unconfirmed records after 180 days; confirmed records after 730 days; audit events after 1825 days. Redacted media and records are kept until the 30-day appeal window has closed. A legal hold skips everything for that record.

## Evaluation

`evaluateDetections(samples)` computes per-class precision, recall and F1 with counts, plus macro averages and accuracy, overall and per slice (`lighting`, `weather`, `quality` or any dimension in `sample.slice`). Ratios with no support are `null`, never zero. Slices below `minSupport` (default 20) are marked `insufficient`. `checkSliceRobustness` flags slices whose macro recall trails the overall figure by more than 0.15 and slices with too little data. `meetsTargets` compares a report with minimum targets.

The tests use seeded synthetic predictions with a deliberate weakness in low light and rain to prove that the checks catch it. They say nothing about a real model. The evaluation of a real model needs a labelled, locally collected test set that covers night, glare, rain, fog, blur and low-resolution photos, and the report must be reviewed by the department before any threshold is accepted.

## Accessibility and languages

Only English message text ships (`MESSAGES.en`), as plain ASCII with message keys for every label, state, route, severity and retake advice. `translate` falls back from region to language to English and never injects markup or braces from parameters. `describeForScreenReader` builds a sentence that states the label, severity word, status and the advisory notice, without relying on colour or icons. Translations must come from translators, not machine output; add them as extra catalogs. The mobile, multilingual UI itself is not part of this change.

## Limits

- 5000 reports per clustering call (O(n log n) plus local pair checks).
- 25 MB per media file, 30 seconds of video, 50 detections per model response, 500 characters of note.
- Digest is non-cryptographic unless an injected hash is used.
- Combined confidence in any aggregate assumes independent reports, which is optimistic.

## Waste-collection specifics

- Labels: `overflow`, `scattered_waste`, `missed_pickup` and `clean`. `clean` is a non-defect label: it never creates a suggestion and is used as evidence that a pickup happened. Base severities (3, 2, 2) and SLA hours (12, 48, 96, 240) are placeholders for the solid-waste department.
- Persistence: `analysePersistence` counts distinct UTC days with a defect at or above `minConfidence` (0.6) in a 14-day window. 3 days make a `persistent_hotspot`, 2 are `recurring`, otherwise `isolated`. A burst of photos on one day counts once, so repeated uploads cannot manufacture a hotspot. Output is for staff validation.
- Missed collection: `verifyMissedCollection` compares a pickup window with later photos. A photo before the window ends is ignored, a defect photo at least 120 minutes after the window end is a `candidate_missed`, a clean photo gives `collection_apparent`, otherwise `no_evidence`. It never states that a pickup was missed; `needsStaffValidation` is always true.
- Routing: `routeInspection(wardId, wardRules)` maps a ward to an inspection team and contractor from caller-supplied rules. Unknown wards give `manual_assignment` and a `ward_unrouted` reason. No ward data is bundled.
- Penalty guard: `penaltyReferralEligibility` can at most permit a referral to the contract manager, and only when a staff-confirmed task, a supervisor actor, a recorded contractor reply and at least 3 staff-validated incidents for that contractor in 30 days all exist. It always returns `penaltyDecision: not_automated`. Contract terms, notice periods and penalty amounts are outside the library and need the contract manager and legal review.
- Photos of collection points can include people and vehicles. Redaction completes before the model or reviewers see anything, and the model has no person or behaviour labels.

## Rollout and rollback

1. Ship the module unused. It has no side effects at import time.
2. Run the OpenCV worker and a candidate model in shadow mode: log decisions to the audit chain only, with every report still handled by staff as today.
3. Fit a calibration table and fill in an evaluation report on a real labelled set. Set thresholds, SLA hours and retention with the department.
4. Enable the review queue for a small ward or zone with staff confirmation on every item.
5. Rollback: stop calling `processSubmission`. Because the library makes no writes and no decision is automatic, the existing manual process is unaffected. Delete any queued tasks with `sweepRetention` rules or by id.

## What is not here

- Decoding images, the OpenCV worker, the detection or segmentation model and its weights, and real face and plate redaction.
- Storage, queues, authentication, the endpoints that enforce roles, and notification delivery.
- The mobile, multilingual, accessible UI and its tests.
- Real calibration data, a real evaluation set and department-approved thresholds.
- Legal and data-protection review of retention periods and of the appeal process.
# Waste overflow and missed-collection verification (#2719)

Module: `src/services/wasteCollectionVerificationService.js`. Tests: `src/services/wasteCollectionVerificationService.test.js`.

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

## Waste-collection rules

- Classes and starting thresholds: overflowing bin or collection point 0.60, scattered waste 0.55, missed collection 0.60.
- **Reference data.** The caller supplies wards (bounding box and ULB desk) and registered collection points (location, ward, contractor desk); `validateWasteReference` checks the shape. No real ward, contractor or point data is shipped.
- **Geotag validation** (`validateGeotag`): a missing location, an accuracy worse than 50 m, a location outside every ward or inside two wards, an unknown point id, and a location farther than 100 m (plus accuracy credit, capped at 100 m) from the named point are each flagged. A named point that does not match the geotag is not used: the report goes to the ward's ULB desk, so a wrong or faked point id cannot send a complaint to a contractor. Without a named point, the nearest registered point within 100 m is used.
- **Routing.** Matched collection point: its sanitation contractor desk. Ward known but no point: the ward's ULB desk. Location missing or outside the wards: routing left empty with a flag for a reviewer.
- **Severity** (automatic, capped at 3): base 2, +1 for a large affected area (0.3 of the frame or more), +1 when overflow and scattered waste are both suggested. Rules that fired are listed for the explanation.
- **Temporal comparison** (`temporalAssessment`): reports for one point are ordered by capture time; a staff-dismissed report is a "clear" snapshot that resets the run. At least 2 reports in the latest run spread over at least 12 hours count as `persistent`; fewer is a `single_snapshot`. Both numbers are placeholders.
- **Service-level timers** (`slaStatus`): the clock starts when staff confirm the record, not at upload. Response hours by class are placeholders (24, 48, 24). `within` below 75 percent of the limit, `due_soon` until the limit, then `overdue` with escalation levels at 0, 24 and 72 hours past due (contractor supervisor, ULB ward officer, ULB head).
- **Escalation dashboard** (`buildEscalationDashboard`): counts by level and desk and an overdue list, worst first. A UI for it is not part of this change.
- **No automatic penalty.** `penaltyReviewGate` returns whether a case may be shown to authorised staff for a penalty decision (staff validated, persistent, overdue, registered contractor). It always returns `penaltyIssued: false`; the decision and its legal basis stay with staff.
- **Privacy.** Only blurred media is stored. `storagePlan` keeps an original only when a legal requirement or hold is set, with supervisor-only access.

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
