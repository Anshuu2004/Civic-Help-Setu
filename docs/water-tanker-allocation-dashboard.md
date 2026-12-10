# Water tanker delivery verification and equitable allocation (#2775)

Engine: `src/services/waterTankerAllocationService.js`. Tests: `src/services/waterTankerAllocationService.test.js`.

A pure, in-process library with no storage, network or UI. Nothing imports it yet. The clock, the salt and the actors are passed in. Wiring it to a dispatch system, ward officers' forms and a dashboard page is a follow-up (see "Not in this change").

## What exists already and how this fits

- `waterTankerService.js`, `waterTankerContract.js` and the `WaterTankerTracker` page are a citizen information tool: official channels, a delivery SLA calculator, a checklist and an escalation letter, with the request stored in the browser. They have no ward requests, dispatch records, delivery confirmation or allocation rule. This module does not import or change them.
- The fairness modules (`civicWaitlistFairnessControls*`, `recommendationFairnessAudit*`) cover other domains.

## Data model

All records are ward-level or opaque. Strict allow-lists reject any other field (names, phones and addresses included).

| Record | Fields |
| --- | --- |
| ward | `id`, `population`, `vulnerabilityIndex` (0 to 1, an aggregate set by the authority), optional `pipedSupplyHours` |
| request | ward, litres, `forDate`, reason code (`shortage`, `contamination`, `pipeline_break`, `event`, `other`), observed time |
| dispatch | ward, optional request id, vehicle reference (salted hash of the plate, plate never stored), tanker capacity, planned litres, dispatch time |
| delivery | dispatch id, delivered litres, time, method (`ward_officer` or `community_rep`) |
| complaint | ward, type (`not_delivered`, `short_quantity`, `quality`, `overcharge`), optional dispatch id, salted hash of a reporter key |

Complaints are counted once per reporter, ward, type, dispatch and day. The raw reporter key is never stored or logged.

## Allocation rule (`wta-rules-1`)

1. **Need** = the ward's requests for the period, capped at `population x perCapitaLitresPerDay x days`.
2. **Weight** = 1 + `vulnerabilityBoost` x vulnerability index + `backlogBoost` x min(1, days since the last confirmed delivery / `backlogCapDays`). With no delivery history the backlog factor is a fixed `unknownBacklogFactor` and the line carries the caveat `no_delivery_history`.
3. **Weighted water-filling**: the available litres are shared in proportion to weight; a ward whose need is below its share gets exactly its need and the remainder is shared among the rest, repeatedly. No ward gets more than it needs, the total never exceeds the supply, results are whole multiples of `unitLitres` where possible, and ties go by ward id.

A plan lists each ward's request, cap, need, weight parts, days since last delivery, computed litres, fill ratio and caveats. A draft plan is advisory. A different authority officer approves it. A manual change must name the ward, stay between 0 and the ward's need, stay within `maxOverrideShare` (default 50%) of the computed value, carry a written reason of at least 10 characters, and keep the total within the available water. The computed value stays next to the final one. An approved plan can be published in aggregate (ward, need, litres, whether an officer adjusted it, and the rule version).

The per-capita figure, weights and thresholds in `DEFAULT_CONFIG` are placeholders for tests. They are not an entitlement standard. A deployment must set them from the authority's own policy.

## Evaluation against baselines

`evaluateAllocationFairness` runs the rule, first-come-first-served and need-proportional allocation over the same scenarios and reports the Jain index of fill ratios, the minimum fill and the mean fill of vulnerable wards, plus a seeded bootstrap interval for the Jain difference against first-come-first-served. Equal fill ratios give a Jain index of 1, so the need-proportional baseline scores best on Jain by construction; the rule deliberately trades a little of that for a higher fill for vulnerable wards, and the output says so. The scenarios in the tests are synthetic, so they show the harness and the maths work, not real-world outcomes.

## Anomaly rules (advisory)

| Rule | Fires when |
| --- | --- |
| `over_capacity_delivery` | delivered litres exceed the tanker capacity by more than `capacityTolerance` |
| `unconfirmed_dispatch` | no confirmation `confirmHours` after dispatch |
| `short_delivery_pattern` | a vehicle has at least 3 confirmed deliveries and 60% or more were below 80% of plan |
| `concurrent_dispatch` | one vehicle dispatched to two wards closer together than `minTravelMinutes` |
| `excess_trips` | more than `maxTripsPerDay` dispatches for one vehicle in a day |
| `request_surge` | ward requests in the last window against a weekly baseline: robust-z on the median and MAD, with a fixed-multiplier fallback for short or flat history |
| `complaint_cluster` | at least `complaintClusterMin` distinct reporters for one ward and type |

A flag is a prompt, not a finding. An authority officer records `explained`, `confirmed` or `dismissed` with a note, once. `evaluateSurgeDetection` compares robust-z surge detection with the fixed 2x rule on labelled synthetic series (precision and recall with Wilson intervals); the tests include a modest surge the fixed rule misses.

## Access control, privacy and audit

| Role | Can |
| --- | --- |
| `public` | the dashboard and published plans, with complaint counts under 5 hidden and no vehicle data |
| `citizen` | file a complaint |
| `ward_officer` | file requests and confirm deliveries for its wards; ward dashboard |
| `dispatcher` | create dispatches |
| `authority` | compute and approve plans (not the same person for both), run and review anomalies, export, sync feeds |
| `auditor` | read everything, export, read the audit log |
| `admin` | register wards and everything an authority can do |

Every action, including denials and failed feed refreshes, goes to a hash-chained audit log of ids and codes. Plates, reporter keys and the salt never appear in views, exports or the log.

## Freshness and failure handling

Each ward row shows its last update and `current`, `stale` (older than `staleHours`) or `no_data`. `syncDispatchFeed` takes an injected adapter, enforces a timeout, validates each row like a manual dispatch, reports rejected rows, and on failure keeps the last good data and marks the dashboard (a text notice and a live-region message).

## Accessibility

`dashboard` returns a title, a plain-language summary, a captioned table with column headers, text notices and a live-region message. Nothing depends on colour. The rendered page is not built here.

## Retention

Not implemented here. Suggested defaults: keep requests, dispatches and deliveries for 3 years, complaints (hashed keys) for 12 months, plans and the audit log for 36 months.

## Limits

In-memory. Defaults: 2,000 wards and 200,000 records. Anomaly detection scans records linearly, which suits a city's worth of data per run.

## Rollout and rollback

Shadow mode first: compute draft plans next to the existing manual process and compare. Then publish approved plans. Rollback is switching the flag off; the module keeps no state outside the process.

## Not in this change

- A dashboard page, forms and API routes, persistence, authentication and role assignment (the module trusts the actor it is given).
- Real ward, supply and dispatch data, real entitlement policy values and a real telemetry integration.
- GPS verification, payments, and notification delivery.
- A review of the vulnerability index and how it is derived, and a legal review of the override process.
