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
