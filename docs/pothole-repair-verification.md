# Pothole repair quality verification with before-after image alignment (#2780)

Engine: `src/services/potholeRepairVerificationService.js`. Tests: `src/services/potholeRepairVerificationService.test.js`.

Last verified: 2026-12-08. This is a pure, dependency-free, in-process library. It adds no UI, storage, network access, OpenCV code or model, and changes no existing code. Nothing imports it yet; it is meant to be wired later.

## Relationship to the existing pothole triage

`src/services/potholeDetectionService.js` (#2738, `docs/pothole-road-surface-triage.md`) triages new defect reports from citizens: quality check, model suggestion, duplicate clustering, review and escalation. This module starts later, from a completed repair job, and compares two captures of the same spot. It shares no code with the triage module. A job carries the triage defect id as an opaque `defectRef`.

## What it does

An OpenCV worker (not included) registers the before and after photographs and segments the defect in each. This module takes the worker's numbers and decides how far they can be trusted:

1. Validate the job, both captures and the worker output with strict whitelists. No raw image, face, plate or personal field is accepted; such keys are rejected as `forbidden_content`. Captures carry hashes, quality metrics, camera pose, conditions and a redaction attestation, not pictures.
2. Check evidence integrity: redaction attested, different pictures (identical hash or a near-identical 64-bit perceptual hash is treated as reuse), after later than before and not before the claimed repair, within 30 m of the job location, not older than 14 days, and usable quality.
3. Check registration quality: inlier ratio, reprojection error, scale, rotation and region overlap. A failure gives `inconclusive_registration`; no residual figure is computed from a bad alignment.
4. Check mismatch of lighting (night against day), weather, wet against dry surface and camera angle. Any open mismatch gives `inconclusive_conditions` until an inspector accepts it with a reason.
5. Compute the residual defect area as a fraction of the original with interval arithmetic over each side's uncertainty. `repair_likely_complete` needs the whole interval under the limit (default 0.1); `residual_defect_likely` needs the whole interval above it; an interval that spans the limit is `inconclusive_segmentation`. Low segmentation confidence or an invisible before defect is also inconclusive.

The verdict is advisory and always needs an inspector sign-off. `paymentDecisionAllowed` and `penaltyAllowed` are false in every result.

## Human sign-off, override, escalation, appeal

- `createVerificationDesk` holds cases. Contractors, inspectors and supervisors can submit evidence. Only an inspector or supervisor signs off (`accept_repair`, `reject_repair`, `request_reinspection`) with a reason code, and never the person who submitted the case.
- Contractor-supplied after photos are labelled `contractor_supplied`, lower the confidence, and cannot be accepted without an inspector attesting an independent check. Rejected evidence can never be accepted; reinspection is requested instead.
- Weather, lighting, surface and angle mismatch can be overridden by an inspector with a reason. The override is shown in the case and in the verdict. The model's verdict at sign-off and whether the inspector agreed are recorded.
- Escalation path: two rejections on the same job escalate to a supervisor. A reinspection request has a due time (72 hours by default) and `overdue()` lists cases that waited too long.
- A contractor can appeal a rejection. A supervisor who is not the original inspector resolves it; an overturned rejection becomes a reinspection request.
- Every step is written to a hash-chained audit trail with salted pseudonymous actors.

## Stored record

Per case: defect reference, road segment id, before and after times, worker name and version, confidence and the reviewer decision. Distances from the job location are checked but exact coordinates are not stored. Image hashes stay inside the desk and are not returned in views.

## Image reuse across jobs

`detectImageReuse` flags the same or near-identical picture used for different jobs, a common way to fake a completed repair.

## Evaluation against a baseline

`evaluateVerification` compares verdicts with inspector ground truth by lighting, weather, surface, angle and device. The costly error is a false accept, so each slice is judged on the upper Wilson bound of its false-accept rate and on its inconclusive rate. The gate needs enough not-repaired cases in every required slice. The baseline skips registration and thresholds the after-photo defect area alone. A seeded bootstrap gives an interval on how much verification reduces false accepts. Tests use synthetic labels; no real worker or road is evaluated.

## Capture guidance and accessibility

`buildCaptureGuidance` gives plain steps for a phone: stand about 1.5 m away with two fixed reference points in frame, keep people and plates out, hold the same height and tilt, repeat the before view for the after photo, avoid a wet surface, and have someone other than the contractor take or confirm the after photo. `describeForScreenReader` gives one plain sentence per verdict. The mobile screens are not included. If the worker cannot align the photos, the inspector inspects on site and records the decision, which is the manual mode.

## Threat model

- Fake repair evidence: reuse detection, ordering and time checks, location distance, contractor-supplied labelling and the independent check rule.
- A weather or wet-surface artefact read as a defect: mismatch detection, inconclusive verdicts and a visible override.
- Misalignment giving a false pass: registration gate and interval arithmetic.
- Personal data in uploads: strict schema, forbidden-content detection, redaction attestation.
- Over-reliance on the model: sign-off required, verdict and decision both recorded, payment and penalty flags fixed to false.

## Retention and privacy

Raw images should be deleted by the storage layer after 7 days; metrics and case records are kept for 730 days (`sweepRetention`). No faces, plates or people are analysed, and the module has no path to name a person.

## Failure modes, rollout and rollback

Worker down or unreliable: cases are inconclusive and go to on-site inspection. Roll out with inspectors only, compare verdicts with their decisions using the evaluation, then widen to other submitters. Rollback is turning the worker off; sign-off by inspection still works.

## What is not here

The OpenCV registration and segmentation worker, mobile capture and review screens, image storage and redaction, API routes, real robustness data across weather, lighting, device and angle, real thresholds from the department's specification, and legal review of how verdicts relate to contracts.
