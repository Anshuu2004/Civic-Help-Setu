# Citizen-reported sensor network calibration and trust scoring (#2835)

Module: `src/services/citizenSensorTrustService.js`. Tests: `src/services/citizenSensorTrustService.test.js`.

The module takes readings from approved low-cost environmental sensors, applies a reviewed calibration, detects outliers, flat-lining, spikes and drift against a reference, and scores data quality with an uncertainty range. Official advisories need calibrated, trusted sensors and a named human approver. The module only produces a draft; it never publishes (`officialAdvisoryIssued: false`).

It is a pure in-process library with no storage, network call, UI or learned model, and it changes no existing code. Wiring it to an ingest gateway and a dashboard is a follow-up.

## Architecture
`createSensorNetwork(options)` returns one object with: sensor registry, reading ingest, calibration proposal and approval, quality assessment, advisory drafting and approval, disputes, retention, audit chain and counters. Time is injectable (`options.now`) so every result is reproducible.

## Data model
- Sensor (schema `sensor-trust/1`): `sensorId`, `type` (`pm25|temperature|humidity|noise`), `ownerRef` (a pseudonymous id, never a name, phone or email), `cell` (location rounded to 0.01 degrees, about 1 km), `status` (`pending_calibration|calibrated|suspended`), `calibration` (`gain`, `offset`, `rmse`, `r2`, `n`, `referenceStationId`, `calibratedAt`, `validUntil`, `previous`).
- Reading: `{ sensorId, value, unit, ts }`. Stored as time, raw value and calibrated value.
- Assessment: `score` 0-100, `grade` (`high|medium|low|unusable`), `flags`, `components`, `metrics`, `medianValue`, `uncertainty` with a note saying how it was derived, `calibration`, `scoringVersion`, `explanation`.
- Advisory draft: `status` (`insufficient_trusted_sensors|draft_pending_approval|approved_for_publication|rejected`), `indicativeValue`, `range`, `uncertainty`, `usedSensors`, `excluded` with reasons.

## Ingest rules
Only registered, non-suspended sensors are accepted. A reading is rejected with a stated reason for: unknown sensor, wrong unit, non-number, outside the physical range for the type, bad or future timestamp, duplicate, out of order, or arriving faster than the minimum interval. Rejections are counted in `metrics()`. Readings per sensor are capped (oldest dropped).

## Calibration
A linear model `calibrated = gain * raw + offset` is fitted by least squares from at least 8 paired raw and reference values. The fit is refused if r2 is below 0.8, the raw values do not vary or the gain is outside 0.2-5. A proposal has no effect until a different person with the reviewer role approves it. A calibration is valid for 90 days by default. `rollbackCalibration` restores the previous calibration or returns the sensor to `pending_calibration`.

## Quality checks and the trust score
Over a rolling window (default 24 h):
- completeness against the expected reading interval;
- outliers by the modified z-score from the median absolute deviation (threshold 3.5);
- spikes (jumps above a per-type limit between readings 15 minutes apart or less) and flat-lining (6 or more identical values in a row);
- bias and drift against reference readings from a nearby or collocated official instrument: paired within 10 minutes, bias is the mean residual, drift is the slope of the residual per day;
- calibration validity and age.

The score is a weighted mean: calibration 0.30, accuracy against reference 0.30, completeness 0.15, outliers 0.15, stability 0.10. Without at least 5 reference pairs, accuracy is unknown, its weight is dropped and the score is capped at 69. An uncalibrated sensor is capped at 39. A suspended sensor scores 0. Grades: 80+ high, 60+ medium, 40+ low, below that unusable.

Uncertainty is `sqrt(rmse^2 + bias^2 + base^2)` when reference data exist, and `3 x base` as a labelled heuristic when they do not. The per-type tolerances in `SENSOR_TYPES` are SYNTHETIC placeholders. A deployment must set them from sensor datasheets and the reference method.

## Calibration required before advisories
`draftAdvisory` uses only sensors of the requested type that have a valid calibration and a score of at least 70 (which needs reference data). At least 3 such sensors are needed; otherwise the status is `insufficient_trusted_sensors` and no value is given. Excluded sensors are listed with a reason (`needs_calibration`, `trust_below_threshold`, `no_data`, `unknown_or_wrong_type`). The draft value is the median of per-sensor medians with the spread and a combined uncertainty, and is labelled indicative. An `air_officer` must approve it with a rationale; approval sets `approved_for_publication` and nothing else happens in this module.

## Roles and separation of duties
| Role | Can |
| --- | --- |
| `gateway` | ingest readings only |
| `network_admin` | register, suspend, purge, view |
| `calibration_engineer` | propose calibrations |
| `calibration_reviewer` | approve calibrations (not their own), resolve disputes |
| `analyst` | view assessments, draft advisories |
| `air_officer` | approve or reject advisory drafts |
| `owner` | dispute a suspension of their sensor, delete their sensor and data |
| `auditor` | export the audit history |

No role can both ingest and approve a calibration. Denied calls are written to the audit chain.

## Human oversight, correction and appeal
Calibration and advisories each need a named person. A sensor owner can dispute a suspension; a reviewer upholds (sensor reinstated) or rejects it with a written rationale. Assessment `explanation` text gives each reason in plain language and says it is a guide for staff and not a verdict on the owner.

## Threat model
- **Poisoned data.** Only approved sensors are accepted; physical-range, rate, duplicate and ordering checks; robust outlier detection; one sensor cannot move an advisory because at least 3 trusted sensors are needed and the median is used.
- **Calibration abuse.** Fit quality gates, gain limits, a second approver, rollback and a validity period.
- **Premature advisories.** Uncalibrated or unreferenced sensors cannot support a draft; a human approval step is mandatory.
- **Privacy.** Owner is a pseudonym, location is about 1 km, long digit runs in free text are masked, owners can delete their sensor and data.
- **Audit tampering.** Hash-chained events with `verifyChain()`. The digest is a non-cryptographic checksum; a deployment should store the chain in append-only storage and sign it.
- **Resource abuse.** Readings per sensor and text lengths are capped.

## Failure and fallback
| Situation | Behaviour |
| --- | --- |
| No reference data | Score capped at 69, heuristic uncertainty, cannot support an advisory. |
| Calibration expired | Flag, lower score, excluded from drafts. |
| Bad calibration approved | Roll back to the previous one. |
| Too few trusted sensors | No area value is produced. |
| Reading rejected | Reason returned and counted; nothing stored. |

## Retention and deletion
`purgeOldReadings` removes readings older than `retentionDays` (default 90) and records the count. Owners can delete their sensor and its readings. The audit chain holds ids and codes, not free text.

## Accessibility
Outputs are text and codes. A dashboard built on it should show the grade and flags as text, give the uncertainty next to every value, and offer the dispute route as a normal form. No UI is part of this change.

## Evaluation and limits
Tests use synthetic signals with known bias, drift, spikes, flat-lining and gaps, and check that each is detected and that a clean series scores high. That shows the rules do what they say; it is not a measure of accuracy on real sensors. Limits: linear calibration only, no humidity or temperature cross-correction for PM sensors, no peer-to-peer agreement check, and no spatial model.

## Operational runbook
1. Onboard: `network_admin` registers a sensor, an engineer collocates it with a reference and proposes a calibration, a reviewer approves.
2. Monitor: rejection counts, share of sensors by grade, sensors with `drift_high` or `calibration_expired`. Recalibrate or suspend.
3. Incident (bad advisory input): reject the draft, suspend suspect sensors, roll back calibrations, review the audit export.
4. Rollback of the module: it is unused by existing pages; stop calling it.

## Not covered here
Ingest transport, persistent storage, signed audit storage, a real reference-station feed, validated per-sensor tolerances, the dashboard and dispute UI with accessibility checks, and publication of approved advisories.
