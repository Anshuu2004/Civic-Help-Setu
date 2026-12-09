# Government hospital facility fault and accessibility reporting (#2784)

Module: `src/services/hospitalFacilityFaultService.js`. Tests: `src/services/hospitalFacilityFaultService.test.js`. Last verified: 2026-12-08.

A pure, dependency-free core for reporting and triaging faults in a hospital building: lifts, ramps, toilets, signage and waiting areas. It is about the building and its equipment only. It has no field for a patient, a diagnosis, a bed or a medical record, and it refuses such data. It adds no UI, storage, HTTP route or camera code and changes no existing file, so nothing imports it yet.

## What exists already and how this fits

- `toiletInspectionService.js` (#2726) is a full inspection assistant for public toilets. This module reuses its generic parts by import (hash, audit chain, calibration, review queue, retention, redaction, message catalog) instead of copying them. Removing or changing those exports would affect this module.
- `floodDepthEstimationService.js` supplies the Laplacian blur metric.
- `publicAssetDamageService.js` (#2729) covers benches, bus stops and shelters. `publicHospitalGrievanceNavigatorService.js` guides patient grievances and does not track building faults. `buildingAccessibilityWalkthroughService.js` is a scheduled audit walkthrough, not a fault reporting and repair workflow. No existing module covers hospital lifts, ramps, toilets, signage and waiting areas.

## Scope and honesty

- No image model and no OpenCV are included. A replaceable `inferFn` can supply `{ modelVersion, defects: [{ code, score }] }`. Its output is advisory. The deterministic part works without it.
- Image-quality checks run on metadata (`assessPhotoQuality`) or on a gray buffer (`measureGrayImage`, Laplacian variance, mean luma, clipped fraction). A browser or device worker (for example OpenCV.js) can produce the same numbers.
- Thresholds, SLA hours, role names and the escalation ladder are placeholders for tests. All fixtures are synthetic. No law, standard, helpline number or statistic is asserted.
- Outputs are advisory. They are not legal findings, fines, accreditation, or safety or accessibility certification. A person confirms every priority before a work order exists.

## Data flow

```
capture screen (captureGuidance, retake guidance, manual mode)
  device masks faces, people and plates; photo is kept only as a hash plus metadata
  -> report { reportId, facilityId, zoneId, category, declaredDefects[], capturedAt, photos[], manualMode? }
  -> validateReport    closed schema, patient data and emergency guards, privacy attestation
  -> assessPhotoQuality   fail -> retake_required with plain guidance, nothing stored
  -> inferFn (optional)   fail/timeout/invalid -> manual_fallback; never throws
  -> prioritize (rules)   provisional priority from the DECLARED defects and the zone profile
  -> review queue         human confirms, corrects or dismisses; overrides are recorded
  -> work order           only after confirmation; duplicates link to the open order
  -> maintenance repaired -> reviewer verifyRepair -> done
```

## Data model (schema `hospital-fault/1`)

Report (closed schema, unknown fields rejected): `reportId` (opaque), `facilityId`, `zoneId` (from the facility registry the deployer supplies: `{ zoneId, kind, alternateStepFreeRoute }`), `category` (`lift|ramp|toilet|signage|waiting_area`), `declaredDefects` (codes valid for the category), `capturedAt` (UTC ISO-8601), `photos[]` (`sha256`, size, quality numbers, `angle`, `personDetectedBeforeMask`, `privacy` attestation), `manualMode`, optional short `note`.

Stored record adds: provisional priority with reasons, the suggestion (mode, model version, per-defect band, confidence and uncertainty, limitations), `additionalModelDefects`, duplicate cluster, and after review the confirmed defects, final priority, who confirmed, and `overrides` (removed by reviewer, added by reviewer, model suggestions accepted and rejected).

No image bytes, no face, plate or person data, no reporter name or contact, no patient data. Location is a zone id, not a bed or a room occupant.

## Rules enforced in code

1. A model suggestion never sets a defect or a priority. The provisional priority uses the reporter's declared defects. A model defect that the reporter did not declare is flagged for the reviewer.
2. Priority (`prioritize`): base per defect (`DEFECT_RULES`); an access fault where the zone has no step-free alternative becomes `P1_urgent`; a high-priority fault in an emergency or critical-care access zone is raised one level; repeat reports from at least 3 distinct reporters raise routine faults to `P2_high` at most. Reasons are returned with every result.
3. Human confirmation: the reporter cannot review their own report; confirm needs `decide`; an empty list dismisses; every override of the reporter or model is audited.
4. Appeal: the reporter can contest a decision; a different `lead_reviewer` resolves it (four-eyes enforced by the review queue). A work order created before an upheld appeal is not changed automatically; staff must update it.
5. Work orders need a confirmed report. Closing needs maintenance to report a repair and a reviewer to verify it.
6. Idempotency: the same `reportId` and content is a no-op; the same id with different content is a `conflict`.
7. Escalation: `escalationLevel` gives level 0 to 3 from the age of an open work order and the SLA of its priority (1x, 2x, 4x). Targets are `facility_supervisor`, `hospital_administrator`, `external_grievance_officer` (placeholders).

## Threat model

| Threat | Control |
| --- | --- |
| Patient data entered in a note or field | key and text checks (`findPatientData`) reject the report with `patient_data`; the content is not logged |
| Emergency typed into the form | `emergency_redirect`, report not stored, user told to call the hospital emergency number |
| People or faces in photos | on-device masking attestation required; `personDetectedBeforeMask` required; reviewer must confirm no people (flag on each photo); `too_much_masked` retake |
| Raw media or biometrics | keys such as `imageData`, `base64`, `face*`, data URIs are rejected; only hashes stored |
| Inflated priority by spam | priority depends on distinct reporters per cluster, bounded at `P2_high`; the same person does not count twice |
| Model error or bias | advisory only; confidence, uncertainty and limitations shown; robustness report by weather, lighting, device and angle; manual mode always available |
| Prototype pollution, oversized input | closed schemas; unknown keys rejected; bounded counts and string lengths |
| Audit tampering | hash-chained audit log, verifiable with `verifyAuditChain` (anchor the head off-box in production) |

Free text is stored as a plain string. A UI must render it as text (no HTML) and escape it.

## Failure and fallback

Model absent, throwing, timing out or returning invalid output: `manual_fallback`, the reviewer inspects by hand, an `inference.fallback` event is audited. Poor photo: `retake_required` with guidance. Offline: `syncBatch` is idempotent per report with a result for each report.

## Privacy and retention

Raw media must be deleted upstream within `rawMediaMaxDays` (7 days, placeholder). Reports are kept 730 days, work orders 1095 days (placeholders). `purgeExpired` removes expired finished reports and leaves a hash tombstone; reports with an open work order or still in review are kept. Retention values need review by the hospital's data protection lead.

## Accessibility

`describeResult` returns a headline, details and next steps as plain text for a screen-reader live region. Messages live in a catalog with English as base and fallback; translators add locales. Capture guidance is ordered steps with manual mode as a first-class option. Mobile layout and focus handling belong to the UI that is not part of this change.

## Robustness evaluation

`evaluateRobustness(samples)` reports accuracy and per-label precision and recall per `weather`, `lighting`, `device` and `angle` group, flags groups with too little data or an accuracy gap, and recommends `ok`, `limited` or `block`. The tests run it on seeded synthetic data only. A real evaluation needs consented, masked photos from the hospital.

## Limits

No real model, no OpenCV pipeline, no UI, no storage, no auth, no notification delivery, no deployed escalation. The English-only emergency and patient-data word lists are a safety net, not a classifier.

## Rollout and rollback

Wire behind a feature flag, start in manual mode with reviewers only, then enable model suggestions per group that passed the robustness report. Rollback: turn off the flag; no existing code depends on this module.
