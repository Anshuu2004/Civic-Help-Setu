# Encroachment and right-of-way inspection evidence manager (#2786)

Module: `src/services/encroachmentInspectionEvidenceService.js`. Tests: `src/services/encroachmentInspectionEvidenceService.test.js`.

A pure, dependency-free core for an authorised inspection workflow. It organises field captures, checks image quality, routes detections with fixed rules, clusters duplicates, compares before and after captures, plans retention, controls access and builds an escalation request. It has no storage, network, OpenCV or UI and nothing imports it yet. It reuses the audit log, review queue and evaluation helpers from `roadSignInventoryService.js` (#2730) instead of copying them.

## Scope and honesty
- No vision or OCR model is included. A replaceable detector supplies detections; this module validates and routes them.
- OpenCV is not added. Blur, brightness, contrast, glare, size and tilt are inputs that an upstream image step computes.
- The object taxonomy, thresholds, role names and retention periods are placeholders for tests. The authority must set them and have them reviewed locally.
- All fixtures are synthetic. No real locations, notices or survey records are used.
- A model never decides legality, ownership or occupancy. Output is advisory and a human decides.

## Data flow
```
field capture (photo is not handled here; metadata + detector output only)
  -> validateCapture (allowlist, privacy gate, legal-outcome rejection)
  -> assessImageQuality -> captureGuidance (retake hints)
  -> routeCapture (retake | manual_inspection | human_review | human_review_priority)
  -> buildDisplay (confidence, uncertainty, limitations, override)
  -> clusterDuplicates / compareBeforeAfter
  -> review queue (human decide, correct, appeal) -> buildEscalation (inspection request only)
  -> planRetention (what to delete and when; caller performs it)
```

## Data model
Capture asset (schema version 1): `assetId`, `inspectionId`, `jurisdictionId`, `capturedBy` (pseudonymous id), `capturedAt`, `location { lat, lng, accuracyM }`, `cameraHeadingDeg`, `cameraAngleDeg` and its band, `deviceClass`, `weather`, `lighting`, `surveyRef`, `noticeRef` (short reference codes only), `perceptualHash`, `modelVersion` (`none` when no model), `quality`, `detections[]` (`detectionId`, `objectClass`, `confidence`, normalised `bbox`), `redaction` (`not_needed`, `pending`, `applied`, `failed`), `evidenceHold`, `mediaRef`.
Reviewer decision, time and actor are stored by the review queue. Unknown keys are dropped; personal-looking keys are dropped and counted.

## Rules enforced in code
1. Any field whose name suggests a legal outcome or an identity (fine, violation, illegal, owner, occupant, notice outcome, and similar) rejects the whole capture with `prohibited_outcome`. Reviewer corrections are checked the same way.
2. Person, face, vehicle and plate classes are removed and never recorded. The capture is marked `redaction: pending` and staff cannot view media until redaction is `applied`.
3. Image quality is graded `ok`, `retake_recommended`, `unusable` or `unknown`. Missing numbers mean `unknown` and route to manual inspection, never to a guess.
4. Routing: unusable image gives `retake`; no model, unavailable inference or unknown quality gives `manual_inspection`; confidence 0.8 and up on an `ok` image gives `human_review_priority`; 0.5 to 0.8, or weaker quality, gives `human_review`; below 0.5 is discarded. Every route still needs a human.
5. Display always carries confidence, uncertainty (1 minus confidence), the model version, the limitation list and the override actions (approve, reject, correct, appeal). Manual inspection mode is always available.
6. Duplicates: same place (25 m), within 24 hours, and either a perceptual-hash distance of at most 8 or a burst within 30 seconds. Union-find over a time-sorted list, so the result does not depend on input order. The earliest capture represents the cluster.
7. Before and after: needs a later "after" (at least one hour), the same place (30 m) and a similar viewpoint (45 degrees). Differences in lighting, weather, device, angle or quality are listed as caveats and reduce trust. The result describes what was flagged, not what is lawful.
8. Permissions: `field_inspector` captures and views its own raw capture; `reviewer` and `supervisor` view redacted media and decide; only `supervisor` resolves appeals, escalates, sets an evidence hold and reads the audit; `auditor` reads the audit and metadata. Only human actors count and every action is scoped to the actor's jurisdictions.
9. Escalation needs a human `approved` or `corrected` item and no open appeal. The result is `request_site_inspection` and states that no notice, fine, removal or legal finding is created.

## Robustness evaluation
`evaluateRobustness` slices samples by weather, lighting, device class and camera-angle band and reports macro recall per slice. `checkRobustness` fails closed: a required slice that is missing or thin, a slice below the recall target, or a recall gap above the limit across a dimension is listed as a problem. Numbers describe only the samples supplied. The tests use synthetic samples; no real benchmark dataset exists in this change.

## Human review, appeal and audit
Decisions need a human in the right role and a written reason. A decided item can be appealed and a different person resolves the appeal. The audit log is a hash chain that drops personal-looking keys, never stores free text, coordinates or image content, and can be verified. Pass `sign` for a real signature in production.

## Threat model
| Threat | Mitigation |
| --- | --- |
| Identifying or tracking people | People, faces, vehicles and plates are removed; redaction gate before staff view; no identity fields accepted |
| Automated legal action | Legal-outcome keys rejected; escalation is an inspection request only; human decision required |
| Model error or drift | Confidence only picks a queue; quality gate; robustness gate; manual mode |
| Spoofed or stale captures | Time window, location accuracy flag, duplicate clustering, before/after caveats |
| Over-retention of raw media | 30 day raw media (7 days after a rejection), pause only by a human evidence hold |
| Insider access | Role matrix, jurisdiction scope, own-raw-only rule, audit chain |
| Injection through references | Short reference codes only, strict patterns, no free text stored |

## Failure and fallback
Detector unavailable: `manual_inspection` with reason `inference_unavailable`. Bad image: retake guidance. Invalid capture: only issue codes are returned. Redaction failed: media stays blocked.

## Privacy and retention
Keep derived metadata and the audit trail; delete raw media after 30 days (7 days after a rejection) unless a human evidence hold applies; delete records after about three years. Periods are placeholders and need local legal review.

## Accessibility and languages
The module returns step codes, reason codes and short text keys for a UI to render in plain language and in the user's language. No UI or translations are included. A mobile capture flow needs large touch targets, screen-reader labels for the guidance steps and a manual path that does not need the camera analysis.

## Limits
Image numbers are trusted as supplied. Perceptual-hash comparison is a coarse hint. The location check uses straight-line distance and the reported accuracy. Weather and lighting labels come from the device user.

## Rollout and rollback
Additive and unused. Run in shadow on past inspections and compare with the inspector's own notes, tune thresholds with the authority, then enable behind a flag. Rollback is turning the flag off; there is no migration.

## Not covered here
A trained and benchmarked detector or OCR model, OpenCV preprocessing and face and plate redaction, image upload and storage, mobile capture screens, reviewer interfaces, translations, a real robustness dataset, and legal review of the taxonomy, retention and escalation levels.
