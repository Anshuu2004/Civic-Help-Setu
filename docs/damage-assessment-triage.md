# Disaster damage assessment triage with satellite and field evidence fusion (#2837)

Module: `src/services/damageAssessmentTriageService.js`. Tests: `src/services/damageAssessmentTriageService.test.js`.

The module ranks zones for inspection after a disaster by combining authorized satellite-derived change scores with field observations. For every zone it shows a confidence band, an uncertainty range, the dates of each source and whether a human has validated it. It never determines compensation or any benefit for a person or household: every output carries `compensationDecision: 'never_automated'` and nothing in the module can change that.

It is a pure in-process library. It processes no imagery and ships no model: satellite input is a per-zone change score that an authorized pipeline has already produced, and field input is a severity class plus photo digests. It adds no UI or storage and changes no existing code.

## Architecture
`createDamageTriage({ event, now, config })` creates a workspace for one event. It holds zones, authorized sources, satellite layers, field evidence, inspector validations, reassessment requests, versioned fusion settings, counters and the audit chain.

## Data model (schema `damage-triage/1`)
- Zone: `zoneId`, `cell` (location rounded to 0.01 degrees), `exposure` { `criticalFacilities` 0-100, `populationBand` 0-3, `vulnerableGroupsPresent` }. A zone is an area. No person, household or address is stored.
- Source: `sourceId`, `licenseRef` (the authorization reference), allowed `kinds` (`optical_change`, `sar_change`, `flood_extent`), `authorizedBy`.
- Satellite layer: `layerId`, `sourceId`, `kind`, `zoneId`, `capturedAt`, `changeScore` 0-1, `cloudCover` 0-1, `resolutionM`.
- Field evidence: `evidenceId`, `zoneId`, `severity` (`none|minor|moderate|severe|destroyed`), `capturedAt`, `geoAccuracyM`, `photoDigests` (hex hashes only), short masked `note`, collector id.
- Zone result: `status` (`unassessed|estimated|validated`), `priority` 0-100, `confidence`, `confidenceBand`, `severityEstimate`, `severityRange` { low, high }, `exposure`, `sources` (every layer with its date, field counts and newest date), `components`, `flags`, `validation`, `needsHumanValidation`, `explanation`, `configVersion`.

## Ingest rules
- Satellite: the source must be authorized for that kind; the zone must exist; the capture date must be on or after the event start and not in the future; scores, cloud cover and resolution must be in range; duplicates are refused; optical or flood layers above 90 percent cloud are refused (SAR is exempt). Rejections return a reason and are counted.
- Field: severity must be a known class; photos are accepted only as 8 to 64 character hex digests (at most 10); raw media fields and `data:` strings are refused; dates follow the same rules; an evidence cap per zone applies.

## Fusion (synthetic starting weights)
1. Satellite strength per layer is `freshness x resolution quality x cloud quality`. Freshness halves every 7 days, resolution quality falls from 1 (10 m or better) to 0.3 (100 m or coarser), cloud quality is `1 - cloudCover`. The satellite score is the quality-weighted mean of change scores; the strength is the summed quality capped at 1.
2. Field observations decay with a 3-day half-life and are halved when GPS accuracy is worse than 20 m. Only the strongest observation per collector counts, so one reporter cannot dominate; two good observations saturate the strength.
3. `fused = (0.4 x satStrength x satScore + 0.6 x fieldStrength x fieldScore) / (0.4 x satStrength + 0.6 x fieldStrength)`.
4. `confidence = evidenceStrength x (0.5 + 0.5 x agreement)`, where agreement is `1 - |sat - field|` when both exist and 0.5 otherwise. Bands: high at 0.6, medium at 0.35.
5. The range is the estimate plus or minus `(1 - confidence) / 2`, clipped to 0-1.
6. `sources_conflict` is flagged when the two scores differ by more than 0.4; `field_only`, `satellite_only` and `single_collector` are flagged too.

All weights are SYNTHETIC. They are settings (`setConfig`, versioned, with `rollbackConfig`), not trained values. A deployment must tune and validate them against surveyed events before relying on the ranking.

## Priority
`priority = 100 x (0.7 x upperBound + 0.3 x exposure)`, where `upperBound` is the top of the severity range and `exposure = min(1, 0.25 x criticalFacilities + 0.25 if vulnerable groups + 0.15 x populationBand)`. Using the upper bound is deliberate: an uncertain zone is not pushed down the list because evidence is thin. Zones with no evidence are listed as `unassessed` with a small exposure-only priority so they are visible and flagged for a survey.

## Human validation, correction and appeal
- An `inspector` validates a zone with a severity and a rationale. A person who submitted field evidence for that zone cannot validate it. A validated zone has `status: validated`, no uncertainty range and the inspector's name in the record.
- A `resident` can ask for a zone to be re-assessed with a reason (no personal details are collected; numbers and emails in text are masked). A `supervisor` either closes the request or schedules a re-inspection, which clears the earlier validation. A validation closes pending requests for that zone.
- Output is a ranking for scheduling inspections. Any assistance, compensation or eligibility decision is made by people under the relevant scheme, outside this module. The explanation text and the response notice say so.

## Roles
| Role | Can |
| --- | --- |
| `gateway` | ingest satellite layers |
| `field_collector` | add field evidence |
| `inspector` | validate zones, view |
| `supervisor` | resolve reassessment requests, view |
| `planner` | view the ranking |
| `resident` | request reassessment |
| `admin` | register zones, authorize sources, change settings, purge, view |
| `auditor` | export the audit history |

No role can both submit evidence and validate; the one who ingests layers cannot change settings. Denied calls are audited.

## Threat model
- **Unauthorized or stale data.** Only sources with a license reference and listed kinds are accepted; pre-event and future-dated layers are refused; freshness decay reduces old data.
- **Manipulated field reports.** Collector independence limits one reporter's influence; conflicts with satellite data are flagged and raise the need for validation; validation is by a different person.
- **Privacy.** Zones are areas; locations are rounded to about 1 km; photos are never stored, only digests; notes are masked and capped; residents' requests carry a pseudonymous id and a reason only.
- **Misuse for individual decisions.** Output has no per-person fields, is labelled inspection-only and carries `compensationDecision: 'never_automated'`.
- **Tampering.** Hash-chained audit events with `verifyChain()`. The digest is a non-cryptographic checksum; a deployment should keep the chain in append-only storage and sign it.
- **Resource abuse.** Zone, evidence and text caps; bounded listing size.

## Failure and fallback
| Situation | Behaviour |
| --- | --- |
| Cloud cover blocks optical layers | Layer refused or down-weighted; SAR layers still count; field evidence carries the zone. |
| No satellite or no field data | `field_only` or `satellite_only` flag, lower confidence. |
| No evidence at all | `unassessed`, listed for a survey. |
| Sources disagree | `sources_conflict`; a person should look first. |
| Bad settings applied | `rollbackConfig` restores an earlier version (a new version number is recorded). |

## Retention and deletion
`purgeOldEvidence` removes field evidence, including photo digests, older than `retentionDays` (default 180) and records the count. Satellite layers hold no personal data. Re-inspection and validation records are kept for the audit period the operator sets.

## Accessibility
The module returns plain-language `explanation` text and codes. A UI should present confidence and the range as text next to the rank, not by colour alone, and give the reassessment request the same prominence as the ranking. No UI is part of this change.

## Evaluation and limits
Tests use invented zones and scores to check ingest rules, that agreeing fresh evidence gives high confidence, that conflict, staleness, cloud and single-reporter cases lower it, precautionary ranking, validation, separation of duties and a 2000-zone run. There is no validation against a real event, so the weights and bands are unproven. The module does not process imagery, estimate damage from photos, map zones to administrative areas or model spatial spread between zones.

## Operational runbook
1. Before an event: register zones with exposure counts, authorize sources with their license references, review settings.
2. During: gateways and collectors submit; planners review the ranking; inspectors validate from the top down, starting with `sources_conflict` and `unassessed` high-exposure zones.
3. Monitor: rejection counts by reason, the share of validated zones, and how often inspectors change the estimated severity. A large gap means the settings need review.
4. Incident: if a source is wrong, remove its authorization for new data and re-run; roll back settings if a change made things worse.
5. After: purge evidence at the retention date and export the audit history.

## Not covered here
Real imagery processing and change-detection pipelines, source licensing and procurement, storage, a field-collection app and photo upload, administrative-boundary mapping, a planner and inspector UI with accessibility checks, calibration of weights on past events, and the separate legal process for any compensation.
