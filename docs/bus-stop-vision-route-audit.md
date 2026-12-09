# Bus-stop accessibility and route-information audit workflow (#2779)

Engine: `src/services/busStopVisionAuditService.js`. Tests: `src/services/busStopVisionAuditService.test.js`.

Last verified: 2026-12-08. This is a pure, dependency-free, in-process library. It adds no UI, storage, network access, OpenCV code or model, and changes no existing code. Nothing imports it yet; it is meant to be wired later.

## Relationship to the existing bus-stop audit

`src/services/busStopAccessibilityService.js` (see `docs/bus-stop-accessibility-audit.md`) scores shelter, seating, lighting, kerb access, tactile paving and signage from official records and moderated citizen observations, and leaves routes and timetables out of scope. This module does not repeat that scoring. It adds the inspection workflow in front of it: photo analysis through a replaceable model, route-board checking against the asset record, manual measurements, duplicate and corroboration handling, human review with appeals, and before and after comparison. `toObservations` converts reviewer-confirmed findings into the observation shape the existing module reads, so the two can be wired together. A test feeds the converted observations into `assessStop` to prove the shapes agree.

## What the workflow does

1. The asset record (`validateStop`) lists the routes the board should show and whether a shelter and tactile paving are expected.
2. `buildCaptureChecklist` gives the inspector ordered, plain steps for a phone: wide view, route board straight on, boarding zone, and three measurements. It tells them not to include people or plates.
3. A capture (`validateCapture`) carries only the image hash, quality metrics, model labels with confidences, OCR route tokens, measurements and a redaction attestation. The image itself is never part of the schema. Any field that looks like personal data or image content is rejected as `forbidden_content`.
4. `assessQuality` checks blur, exposure and resolution over the metrics and returns guidance codes for a retake.
5. A model adapter (`runInference`) is replaceable and has a timeout. Timeout, error or malformed output falls back to `manual_inspection`.
6. `deriveFindings` suggests findings, `decideRoute` routes them, and a human decides.

## Findings

`missing_route_board`, `damaged_route_board`, `route_info_mismatch`, `damaged_shelter`, `missing_shelter`, `obstructed_boarding_zone`, `tactile_paving_missing`, `kerb_height_out_of_range`, `platform_gap_too_large`, `clear_width_too_small`.

- Vision labels need at least the review confidence (0.5) to produce a finding and the high confidence (0.8) to avoid a manual check. Contradicting labels (for example shelter intact and shelter damaged) give a `conflict` that goes to manual inspection.
- Shelter and tactile findings apply only when the asset record expects them. A missing board is flagged only when routes are expected.
- Route comparison normalises tokens, ignores OCR tokens under the confidence floor, treats a one-character slip on tokens of three or more characters as uncertain rather than a mismatch, and returns `unreadable` (manual check) when no tokens could be read. It reports missing and unexpected routes.
- Measurements outrank vision. A value outside the reference gives `measured_fail`; a value within the instrument tolerance of a limit (tape 5 mm, level 3 mm, laser 2 mm) gives `borderline` and a manual check, never a pass or fail.
- Reference numbers in `DEFAULT_POLICY` (kerb height range, platform gap, clear width) are SYNTHETIC placeholders. An operator must set them from the applicable accessibility standard. No law or standard is quoted here.

## Routing (deterministic, advisory)

Order of checks: redaction not attested gives `blocked_redaction`; unusable quality gives `retake_request`; any measured failure gives `priority_review`; a failed adapter, conflict, unreadable board or borderline measurement gives `manual_inspection`; any other suspicion gives `standard_review`; no finding gives `no_issue_suggested`, which says it is not a statement that the stop is accessible. Every route that carries a finding ends with a human. No route creates an order, fine, penalty or certificate.

## Human review, override and appeals

- `createReviewDesk` makes tasks for the three review routes. A reviewer or supervisor confirms, corrects (to another valid finding code), rejects or escalates each finding with a reason code. A finding is decided once, except that an escalated one can be decided later.
- The stop authority can appeal a confirmed or corrected finding. A supervisor who is not the original reviewer resolves it. An overturned finding becomes a rejection with the reason `appeal_overturned`.
- Everything is written to a hash-chained audit trail with salted pseudonymous actors.

## Duplicates, corroboration and before and after

`clusterFindings` groups findings by stop and code over a 30 day window. A finding is corroborated by a failed measurement, or by two different devices with different image hashes. Repeated uploads from one device, or the same image from two devices, do not corroborate. `compareAudits` reports which codes resolved, persisted or appeared between two audits.

## Status wording

`buildStopReport` gives `insufficient_evidence`, `issues_suspected`, `issues_confirmed_by_reviewer` or `no_issue_found_advisory`. It never says compliant or certified, and the text states that it is advisory and not a compliance certificate or legal finding.

## Evaluation

`evaluateDetector` takes reviewer-labelled captures with slices for lighting, weather, angle and device. It reports precision, recall and accuracy with Wilson intervals per slice, a gate that needs enough positives in every required slice, recall at or above a floor in each, and a small recall gap, and compares with an "always no issue" baseline so a detector that only matches the base rate cannot pass. Tests use synthetic labels. No real model is evaluated.

## Access control, privacy, retention

- Roles: `public`, `inspector`, `reviewer`, `supervisor`, `stop_authority`, `privacy_officer`, `auditor`, `admin`, each with a short action list.
- No raw image, face, plate or personal field is accepted. Locations are a distance from the stop, not coordinates. Capture time, distance and location accuracy are bounded.
- `sweepRetention` drops capture metrics and tasks after 730 days and states the image deletion periods (raw 7 days, redacted 90 days) for the storage layer to enforce.

## Threat model

- Personal data in uploads: strict schema, forbidden-content detection, redaction attestation required before any analysis.
- Fake or recycled evidence: image hashes, corroboration needs distinct images and devices, distance-from-stop limit, capture age limit.
- Model error: low-confidence and conflict paths go to people; adapter failure falls back to manual inspection.
- Over-reading the result: advisory wording, no certification, measurement tolerance shown as borderline.

## Failure modes, rollout and rollback

Adapter down: manual inspection mode with the same checklist. Missing asset record: the capture is not analysed. Roll out with inspectors only, compare model suggestions with reviewer decisions using the evaluation, then widen. Rollback is switching the adapter off; manual mode still works.

## What is not here

The mobile capture screens, OpenCV preprocessing, the vision and OCR model, redaction of images, storage, API routes, real evaluation data, standards-based reference values and legal review.
