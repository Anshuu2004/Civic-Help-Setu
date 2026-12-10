# Public transport crowding estimation from edge vision, without identity tracking (#2778)

Engine: `src/services/transitCrowdingEdgeEstimationService.js`. Tests: `src/services/transitCrowdingEdgeEstimationService.test.js`.

Last verified: 2026-12-08. This is a pure, dependency-free, in-process library for the server side of an edge design. It adds no UI, storage, network access, camera code or model, and changes no existing code. Nothing imports it yet; it is meant to be wired later. It is distinct from `officeCrowdForecaster`, which predicts office queues from a fixed weekly pattern and uses no sensor data.

## Design in one paragraph

A camera device on an authorised transit feed counts people on the device, throws every frame away, and sends only an aggregate count with quality metrics and a few condition labels. This module accepts those aggregate reports, refuses anything that could identify or track a person, turns counts into an occupancy estimate with an uncertainty interval, and keeps a human override and a manual mode. No frame, face, embedding, track, plate, per-person box or identity field is ever accepted, stored or returned.

## What is prohibited, and how it is enforced

- Prohibited purposes: face recognition, passenger tracking, identity matching, fare enforcement, legal findings, fines, safety certification, behaviour scoring (`PROHIBITED_USES`). A feed that lists any of them cannot be registered. Allowed purposes: occupancy planning, service frequency review, public crowding information.
- A feed needs an opaque authorisation reference, an expiry, a declared model version and an attestation hash. An expired, revoked or manual-mode feed has its reports rejected.
- Report schema is a strict whitelist at the top level and inside `quality` and `slice`. Any extra key is rejected; keys that look like identity, tracking or image content (face, embedding, track, plate, image, bbox, passenger, gait, photo, video, mac, and similar) are reported as `forbidden_content` and each such batch is written to the audit trail. `frameDiscarded` must be `true`, and the attestation hash and model version must match the registered feed.
- Counts are bounded integers. A flood is limited by a minimum interval per feed and duplicate report ids are dropped.

## Data schema (`crowd-edge/1`)

Report: `reportId`, `feedId`, `capturedAt`, `personCount`, `modelVersion`, `modelConfidence`, `quality` (blur variance, mean luma, under and over exposed fractions, width, height, tilt, occluded fraction), `slice` (lighting, weather, camera angle, device id), `frameDiscarded`, `attestation`.
Feed: `feedId`, `kind` (`stop` or `vehicle`), `assetId`, `operatorRef`, `authorisationRef`, `authorisedUntil`, `purposes`, `capacity` (seated, standing), `modelVersion`, `attestationHash`, optional `tiltRangeDeg`.

## Capture guidance and quality checks

`assessQuality` turns the device's metrics into a verdict and installer guidance: `lens_blocked`, `blurry`, `too_dark`, `too_bright`, `low_resolution`, `angle_out_of_range`, each with a guidance code (for example `adjust_camera_tilt`). Reports that fail are excluded from the estimate and counted in `qualityDropped`. The OpenCV or on-device code that computes the metrics is not part of this module.

## Estimation, confidence and uncertainty

- Usable reports in a window (default 10 minutes) are adjusted by a per-slice calibration (bias and relative spread by lighting, weather and camera angle), outliers are dropped by median absolute deviation when there are at least 4, and the median is taken.
- The interval combines the slice spreads and a small count quantisation term. The level (`light`, `busy`, `crowded`, `overcrowded`, from occupancy ratio against seated plus standing capacity) is `uncertain` with both ends shown when the interval crosses a band edge.
- With no usable report the result is `no_estimate` and the next step is a manual count. The module never fills a gap with a guess.
- Default calibration values and bands are SYNTHETIC placeholders. `fitCalibration` computes real values from human-counted samples and lists slices that have too few samples.
- Every estimate carries `advisory.safetyCertification = false` and text saying it is not a safety certification, legal finding or basis for a fine.

## Human override and manual mode

- A field observer records a count (a number and a time only). A newer manual count overrides the edge value, is marked `source: manual` with `overridesEdge`, and the edge value stays visible beside it.
- An operator can switch a feed to manual mode with a reason code. Edge reports are then rejected and only manual counts are used.
- A privacy officer or admin can revoke a feed with a reason code.

## Escalation

If `overcrowded` holds for at least 3 consecutive estimates spanning at least 15 minutes, one advisory ticket goes to transit control. An operator must acknowledge it with a reason code; an unacknowledged ticket moves to a supervisor after 30 minutes. The ticket says it is not a safety finding.

## Robustness evaluation

`evaluateRobustness` takes samples of human count against estimate with slice labels and reports mean absolute error, mean relative error, bias and a within-20-percent rate with Wilson intervals for each lighting, weather, camera angle and device value. The gate passes only when every required slice (all lighting, weather and angle values) has enough samples, each passes the error limit, and the gap between best and worst slice is small. It compares against a constant-mean baseline with a seeded bootstrap interval. Tests use synthetic samples. Real evaluation needs counted footage or live counts on the operator's own devices; nothing here is evidence about any real camera.

## Access control, audit and retention

- Roles: `public`, `edge_device`, `operator`, `transit_analyst`, `field_observer`, `privacy_officer`, `auditor`, `admin`, each with a short action list. Unknown roles have no access.
- Hash-chained audit trail with salted pseudonymous actors; entries hold ids and reason codes only.
- Retention: raw aggregate reports are folded into hourly medians after 30 days, aggregates are kept 730 days, manual counts 90 days (`sweepRetention`). There are no frames to retain.

## Public view

The public sees a level band, a range when uncertain, a time rounded to 5 minutes, whether the data is current and a notice. No counts, feed ids, device ids, model versions or authorisation references. `describeForScreenReader` gives one plain sentence so the state does not depend on colour. The visual page is not included.

## Threat model

- Re-identification: no identity or image fields accepted; counts hidden from the public; time rounded.
- A device that quietly keeps frames: cannot be proven here. The attestation hash and `frameDiscarded` flag are a declaration, and the doc for deployment must require signed firmware and an independent audit.
- Spoofed or replayed reports: feed, model version and attestation must match; duplicate ids and over-frequent reports are dropped.
- Function creep: prohibited purposes cannot be registered; revocation is available and audited.
- Mistaken reliance: advisory flags, uncertain levels and a manual route.

## Failure modes and fallback

Device offline or all frames poor: estimate falls to manual count or `no_estimate`, with freshness shown. Wrong calibration: use the evaluation gate before enabling a feed publicly. Stale data is labelled out of date.

## Rollout and rollback

Start with planning use only (no public view) on a few authorised feeds, run the robustness evaluation on the operator's own devices, then consider the public band. Rollback is revoking the feeds; the module keeps no state.

## What is not here

On-device detection or OpenCV code, signed firmware and attestation verification, storage, API routes, a mobile page for observers and passengers, real calibration and evaluation data, and legal and privacy impact review.
