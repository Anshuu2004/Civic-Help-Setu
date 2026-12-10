# Public tap uptime and water-quality complaint correlation (#2776)

Engine: `src/services/tapUptimeWaterQualityCorrelationService.js`. Tests: `src/services/tapUptimeWaterQualityCorrelationService.test.js`.

Last verified: 2026-12-08. This is a pure, dependency-free, in-process library. It adds no UI, storage, network access or learned model and changes no existing code. Nothing imports it yet; it is meant to be wired later. The existing water-quality register (`waterQualityService`, `waterQualityRulesEngine`) records lab results against a standard. This module is different: it looks for patterns across outage reports, complaints and sensors and suggests where an official sample is worth taking.

## Purpose and limits

For each ward it answers "is there a pattern that deserves an official sample?" The answer is advisory. The module never says water is safe or unsafe, never issues a notice and never changes service. Only official sampling and a named human can support a safety notice. The output has `advisory.automaticActions = []` and `safetyNoticeIssued = false` at every tier.

## Data schema (`tap-quality-corr/1`)

All records use a strict whitelist. Any extra field rejects the record, so names, phone numbers, addresses and free text cannot enter.

| Kind | Required | Optional |
| --- | --- | --- |
| outage | id, wardId, assetId, startedAt, source (`citizen`, `utility`, `sensor`) | endedAt (open means ongoing) |
| complaint | id, wardId, category, reportedAt, reporterKey | assetId |
| reading | id, wardId, assetId, parameter, value, unit, observedAt | sensorStatus (`ok`, `faulty`, `uncalibrated`) |
| sample | id, wardId, collectedAt, outcome (`pass`, `fail`, `pending`) | assetId |

- Timestamps are strict UTC ISO strings. Impossible dates, future records (more than 5 minutes ahead) and records older than the retention window (60 days) are quarantined.
- Complaint categories are codes: `taste_odour`, `colour`, `turbidity`, `sediment`, `suspected_contamination`.
- `reporterKey` is an opaque key made by the intake service. The module never sees who it is. It is used only to count distinct reporters.
- Bad records go to a quarantine list holding the id and reason codes only. A repeated id is dropped.

## Provenance and freshness

Each ward finding carries a freshness state per source (`fresh`, `stale`, `missing`) with the last timestamp and age in hours. Defaults are 48 h for outages and complaints and 6 h for sensors. Findings carry `ruleVersion` and the analysis carries `schemaVersion`, the window and the full effective configuration, so any result can be reproduced.

## Rules (deterministic, configurable, explained)

| Rule | Fires when |
| --- | --- |
| R1 post-outage complaints | at least `minDistinctReporters` (3) distinct reporters complain within `lagHours` (48) after an outage of at least `outageMinHours` (2) ends |
| R2 sensor limit exceedance | at least `minExceedReadings` (3) fresh readings from sensors with status `ok` are outside the configured limits on at least `minExceedingAssets` (1) assets |
| R3 complaint surge | the recent complaint rate (last 3 days) is at least `surgeRatio` (2) times the earlier baseline, with a floor, and enough complaints |

Tier: no rule fired is `no_signal`, one is `watch`, two or more is `sampling_recommended`. Every rule returns an `explanation` string and its evidence counts. A rule that cannot be evaluated (no trusted readings, baseline too short) says so and does not fire.

Sensor limits in `PARAMETERS` are SYNTHETIC placeholders. An operator must set them from the applicable official standard before real use. Faulty or uncalibrated sensors are excluded from R2 and counted in the evidence.

One complaint counts per reporter, category and UTC day, so a flooding reporter cannot fire a rule.

## Uptime

Uptime per tap or zone is `1 - union(outage intervals) / window`, with overlapping reports counted once and open outages counted until the analysis time. Ward uptime is the mean over the ward's assets in the inventory. Without an inventory the uptime is `null` (unknown), never 100%. Outages on assets outside the inventory are counted and reported.

## Correlation and confidence

- Spearman rank correlation between daily mean downtime and complaints the next day (`correlationLagDays`), with a Fisher-z 95% interval. It needs at least 6 days and non-constant series; otherwise it returns a reason instead of a number. It is labelled "not causation and not source attribution".
- Confidence is a heuristic evidence score (fired rules, distinct reporters, exceeding readings) reduced for stale sources, with an uncertainty band that narrows with more evidence. It is not a calibrated probability and says so in the output.

## Evaluation against a baseline

`evaluateAgainstBaseline` compares the rule tier with a naive baseline (complaint count at or above a threshold) using precision, recall and F1 with Wilson intervals, and a seeded bootstrap interval on the F1 difference. The verdict is `rules_better`, `baseline_better`, `inconclusive` or `too_few_samples`. The tests use synthetic labels only. Real evaluation needs labels from official sampling. No learned model is included; the issue's "ML identifies clusters" part is not implemented, and the deterministic layer is the baseline to beat when one is added.

## Access control, audit, overrides, corrections

- Roles: `public`, `ward_officer`, `analyst`, `lab_officer`, `supervisor`, `auditor`, `admin`, each with a short list of actions (`can(role, action)`). Unknown roles have no access.
- The audit log is hash chained. Actors are stored as salted pseudonyms, subjects are ids and reason codes only. `verifyAuditChain` finds tampering.
- A supervisor can override a ward tier (`dismiss`, `escalate`, `downgrade`) with a reason code. The computed tier stays in the finding beside the override.
- Corrections: a permitted role opens a correction (void a record, set an outage end, set a sensor status). A supervisor who is not the requester resolves it. Accepted corrections are applied as a view over the data (`applyCorrections`); the original records are not changed.
- A notice draft exists only after an official failed sample, only for a supervisor, and is marked `draft_pending_human_approval`. Correlation alone cannot produce one.

## Reports and export

- The public report has no ids, no tier, no reporter data and no complaint counts below `publicMinCell` (5, shown as "fewer than 5"). It shows an uptime band, data currency and the official sample status. It does not show tiers, to avoid implying contamination from unverified reports.
- The officer report adds tier, confidence, fired rules and freshness, and needs `view_ward_detail`.
- Ward filter on analysis and report. CSV export needs `export_report`, escapes cells starting with `=`, `+`, `-`, `@`, tab or carriage return, quotes commas and quotes, and writes an audit entry.
- `describeForScreenReader` gives a caption and one plain sentence per ward so no state depends on colour. The visual dashboard is not part of this module.

## Failure modes and fallback

`loadFeeds` wraps each feed in a timeout. A failing, slow or malformed feed falls back to its last-known snapshot, marked `stale_fallback` with its age, or `unavailable` if none exists. One failure does not block the others. Stale data lowers confidence and is shown in freshness.

## Threat model

- Complainant identification: strict schema, opaque keys, minimum cell size on public output.
- Flooding or brigading: one count per reporter, category and day; distinct reporters needed.
- False alarm from faulty sensors: status filtering and exclusion counts.
- Formula injection in exports: cell escaping.
- Tampering with history: hash-chained audit and non-destructive corrections.
- Over-reading the output: advisory flags, no notice path without an official sample and a human.

## Retention and privacy

Raw complaints and readings are not kept by this module. A caller should keep complaint records for the retention window only and delete or aggregate after it. Audit entries hold pseudonyms and codes, not personal data.

## Rollout and rollback

Wire behind a feature flag, first in officer-only mode for a few wards, compare against official sampling, then consider a public summary. Rollback is removing the flag; the module holds no state.

## What is not here

A dashboard UI, API routes, storage, a learned clustering model, real sensor or outage feeds, real standards-based limits and legal review of notice wording. Evaluation numbers come from synthetic fixtures only.
