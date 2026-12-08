# Accessible-footpath obstruction and broken-ramp audit (#2742)

Engine: `src/services/footpathAccessibilityAuditService.js`. Tests: `src/services/footpathAccessibilityAuditService.test.js`.

This is a pure, dependency-free, in-process library. It adds no UI, no storage, no network access and does not change existing code. It is built so the stages can be wired to a real OpenCV worker, a real model, a database and a notification channel later. See "What is not here" for exactly what is missing.

## Purpose

Citizen or surveyor photos of footpaths, curb ramps, tactile paving and crossings produce vision suggestions, which are combined with manual measurements against a configurable accessibility checklist. The result is a reviewable remediation ticket draft. Measurements and checklist thresholds, not the model, decide whether an item passes.

Every output is advisory. No code path creates a work order, penalty, eligibility denial or emergency action from model output alone.

## Architecture and data flow

```
citizen media + metadata
  -> ingestion        validateSubmission        minimised record, forbidden fields rejected
  -> redaction gate   isMediaReviewable         faces/plates redacted copy only
  -> preprocessing    assessQuality             verdict over metrics supplied by the OpenCV worker
  -> inference        runInference              replaceable adapter, timeout, offline fallback
  -> policy/routing   decideRoute               deterministic thresholds, advisory
  -> domain step      refineDecision            checklist evaluation and evidence combination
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

## Accessibility-audit specifics

- Labels: `obstruction`, `missing_tactile_paving`, `curb_ramp_defect`, `inaccessible_crossing`. Base severities (2, 3, 3, 3) and SLA hours (24, 72, 168, 336) are placeholders for the department.
- Checklist: no accessibility threshold is built in. `validateChecklist` accepts a department-supplied list of items `{ id, label, measure, op, threshold, unit, source }` (`op` is one of `gte`, `lte`, `gt`, `lt`, `eq`) and requires a `source` naming the standard the department adopted. `EXAMPLE_CHECKLIST` is illustrative only, its values are synthetic and every item says so; it is meant for tests and demos, not for audits.
- Measurements: `evaluateChecklist(checklist, measurements)` compares manual measurements with each item and reports `pass`, `fail` or `unknown` (missing or non-finite value) with exact boundary behaviour. Measurement names are matched with `Object.hasOwn`.
- Evidence: `combineEvidence(label, evaluation)` gives `consistent_defect`, `conflict_needs_review`, `vision_only_unconfirmed`, `measurement_defect` or `no_defect_evidence` per label. Conflicts and missing measurements add routing reasons (`measurement_conflict`, `measurement_missing`, `measurement_defect_without_vision`) and never block the report. A reviewer decides in every case.
- Ticket drafts: `buildRemediationTicket(task, evaluation)` returns a `draft_pending_review` ticket with `autoSubmit: false`, the failing or unknown checklist items, the rounded location and the evidence level (`staff_confirmed` or `unconfirmed`). Rejected tasks cannot produce a draft. The ticket carries no reporter reference.
- Photos of public footpaths often include pedestrians, including people using mobility aids. Redaction completes first, the model has no person or behaviour labels, and nothing in the library infers anything about a person.
- A passing checklist is not a legal compliance statement, and the library makes none.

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
