# Public service outage prediction and citizen fallback recommender (#2832)

Module: `src/services/serviceOutageForecastService.js`. Tests: `src/services/serviceOutageForecastService.test.js`.

A pure, dependency-free core with an injectable clock. It has no UI, network or storage, and it never probes any system: it only reads health samples that a collector hands to it.

## Relation to existing code

`src/services/civicServiceOutageDirectoryService.js` is a directory of reported incidents and official alternative channels, and `issue1454IntegrationHealthFreshnessService.js` covers integration health freshness. This module does not change them. It adds what they lack: a forecast from health metrics, an alert state machine, and a verification workflow for fallback channels with expiry. Wiring it to those services is a follow-up.

## Part 1: forecast

### Model (transparent, not machine learning)

For a service with samples `{ at, successRate, p95LatencyMs }`:

1. Window = last 12 samples. Baseline = up to 96 samples before the window.
2. `zErr`: robust z-score of the exponentially weighted error rate (1 - success rate) against the baseline (median and MAD, with a floor), clipped to 0..8.
3. `zLat`: the same for the median of the last three latency values.
4. `trend`: least-squares slope of the error rate over the window, scaled and clipped to 0..1.
5. `breaches`: share of the last 6 samples under the success target (default 0.95).
6. `score = sigmoid(bias + a*zErr + b*zLat + c*trend + d*breaches)` with defaults `-4, 0.45, 0.2, 1.0, 2.0`.

The weights are hand-set and NOT fitted to any real outage. The score is a ranking signal, not a calibrated probability. `fitCalibration` can fit a monotone bin map (pool-adjacent-violators) once real labelled history exists, and `applyCalibration` uses it. Levels: `low` below 0.4, `elevated` from 0.4, `high` from 0.7 (all configurable).

### Uncertainty and safe defaults

- Fewer than 12 samples, or a newest sample older than 30 minutes, gives `insufficient` and the public status `unknown`. Missing data is never shown as "normal".
- With less than 8 baseline samples the baseline comes from the early part of the window and the result is flagged `lowBaseline` with a wider heuristic spread. The spread is `min(0.5, 1/sqrt(n))` (times 1.5 without a baseline) and is labelled as not a statistical interval.
- Samples must be valid (success rate 0..1, bounded latency), strictly increasing in time, and not from the future.

### Alert state machine

A warning is raised when the score reaches the enter threshold (0.7). It clears only after the score stays under the exit threshold (0.5) for `exitHoldSamples` (3) consecutive evaluations, so it does not flap. An operator can acknowledge a warning with a note. An operator records the outcome (`outage_occurred` or `no_outage`) and can record a miss, which feeds live precision and recall.

### Human control

Only an operator can declare or resolve an outage, with a reason. A confirmed outage overrides any prediction in the public status. Public text separates `predicted_disruption` ("a prediction, not a confirmed outage") from `confirmed_outage`.

### Evaluation

`evaluateForecaster` returns confusion counts, precision, recall, Brier score and a 5-bin reliability table; insufficient-data cases count as "no alarm" and are reported separately. `syntheticSeries` is a seeded generator for tests. On 30 degrading and 30 healthy synthetic series the shipped test run gives precision 1.0, recall 1.0, Brier about 0.0003, and all 30 degrading series are already at 0.4 or above halfway through the ramp. These numbers only show that the code separates two simple synthetic patterns. They say nothing about real services: real outages are messier, so the weights and thresholds must be evaluated and calibrated on real labelled history, with the false alarm rate reviewed, before any public use.

## Part 2: fallback recommender

### Channels

A channel has a kind (`offline_office`, `phone_helpline`, `alternate_portal`, `paper_form`), a label, a locator (`phone`, an `https` URL on a public host without credentials, or an `office_ref` id), supported needs (`no_internet`, `assistive`, `local_language`, `in_person`) and an optional coarse region id. No contact details are bundled; tests use made-up values and the reserved `.invalid` domain.

### Validation before anything is called official

1. An editor submits a channel: status `unverified`.
2. A verifier who is not the submitter verifies it with an evidence reference and an expiry (default 90 days, maximum 180). Self-verification is refused.
3. Editing a channel resets it to `unverified`. A verifier can revoke it with a reason. When the expiry passes, the channel stops being called verified at that instant.
4. `recommend` returns only currently verified channels by default. With `showUnverified` on, unverified ones appear after verified ones with the text "Not verified as official. Please confirm with the department before relying on it." If nothing can be shown, it returns generic guidance to use the department's published contact details and invents no contact.

Ranking is deterministic: verified first, then the number of stated needs the channel meets, then id. Unmet needs are listed so the page can say so.

## Roles

| Role | Allowed |
| --- | --- |
| collector | ingest samples |
| operator | acknowledge warnings, record outcomes and misses, declare and resolve outages, purge samples, view details |
| editor | submit and update channels, view details |
| verifier | verify and revoke channels, view details |
| auditor | export audit, view details |
| public | request a recommendation |

## Audit

SHA-256 hash chain with sequence numbers: warnings, acknowledgements, outcomes, outage declarations, channel changes, verification, purges, exports and denials. Events hold ids, scores, counts and lengths; no labels, locators, reasons or raw actor ids.

## Threat model

| Threat | Control |
| --- | --- |
| A false "official" fallback sends citizens to a scam | two-person verification with evidence, expiry, revocation, HTTPS-only public hosts, edits reset verification |
| False alarm panics users or hides a real outage | prediction is labelled as a prediction; only operators declare outages; hysteresis; live precision and recall tracking |
| Silent data gaps read as healthy | insufficient and stale data give `unknown` |
| Poisoned or replayed metrics | strict sample validation, ordering, no future timestamps; collector role only |
| Probing of government systems | none: the module has no network access |
| Tracking of people asking for help | recommendations carry no identity and store nothing about the requester |
| Prototype keys as ids or roles | strict id patterns and own-property role lookup |
| Audit tampering | hash chain; anchor the head outside this module |

## Privacy and retention

Samples are aggregate service metrics. `sampleRetentionDays` (default 30, a placeholder) controls `purgeOld`; at most 2000 samples are kept per service. No personal data is stored.

## Accessibility

There is no UI. A page built on this must show status as text (not colour alone), list alternatives in an ordered list with the verified label and date, offer needs filters by keyboard, and keep wording plain. The `unmetNeeds` field lets it say which needs a channel does not meet. Not tested because there is no page.

## Operational runbook

- Metrics: samples, rejected samples, warnings raised and cleared, outages declared, denials, and live precision and recall (`liveStats`). Alert on a falling precision, any missed outage, and a rising rejected-sample count (collector bug).
- Weekly: review warnings against outcomes, retune thresholds and weights offline with `evaluateForecaster`, and calibrate with `fitCalibration` when enough labelled data exists.
- Channel expiry: list channels expiring within 14 days (a report is a follow-up) and re-verify them.
- Wrong channel reported: revoke it first, investigate after.
- Rollout: run the forecast in shadow mode (staff view only) for at least a month, compare with real incidents, then enable public wording for verified channels only. Rollback is turning the public recommendation off; stored state is in memory only.

## Limits

In memory only; no persistence. The model is a simple heuristic with unfitted weights, no seasonality and no per-hour-of-day baselines. Defaults are placeholders. There is no real data in this change.
