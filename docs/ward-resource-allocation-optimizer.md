# Explainable ward resource-allocation optimizer (#2769)

Engine: `src/services/wardResourceAllocationService.js`. Tests: `src/services/wardResourceAllocationService.test.js`.

The module recommends how many crews (and the equipment those crews need) to send to each ward and service category for the coming week. Priority comes from published weighted rules, the allocation is a constrained optimisation, every number is explained, and a person approves or overrides the result with a recorded reason. It is a pure library: no storage, no network, no UI. Wiring it to an API or dashboard is a follow-up (see "Not included").

## What exists already and how this differs

- `transparentWardLevelIssuePrioritizationService.js` (#1704) scores individual issues for ordering. This module allocates a limited pool of crews and equipment across wards and categories, with constraints and baselines.
- `counterDemandForecastingService.js` (#764) staffs service counters. `reliefForecastEngine.js` (#747) forecasts relief supply needs. Neither allocates field crews to wards.
- This module changes none of them. A weekly demand forecast (for example the ward demand forecaster) can be passed in as `forecastNewTickets`.

## Data model (`ward-resource-demand/1`)

One aggregate row per ward and category:

| Field | Rule |
| --- | --- |
| `wardId`, `category` | id pattern, category in `SERVICE_CATEGORIES` |
| `openTickets`, `overdueTickets`, `highSeverityTickets` | integers, overdue and severity not above open |
| `medianAgeDays` | 0 to 3650 |
| `sensitiveSiteCount` | schools, hospitals, care homes in the area, count only, 0 to 1000 |
| `forecastNewTickets` | expected new tickets this week |
| `prevCoverageRatio` | 0 to 1, share of last week's load that was served |
| `sourceId`, `sourceTimestamp` | provenance |

Any other key is rejected; personal-looking keys (name, phone, household, complainant, coordinates, ...) are rejected as `forbidden_personal_field:<key>`. Identical duplicates are dropped; conflicting duplicates are rejected.

Crew types: `{ id, category, ticketsPerCrewPerWeek, available, requiresEquipment?: { type, perCrew } }`. One crew type per category. Equipment pool: `{ type: count }`.

## Priority rules (published, configurable)

Priority is `max(priorityFloor, sum(weight * factor))`, each factor clamped to 0..1:

| Factor | Definition | Default weight |
| --- | --- | --- |
| overdue | overdue / open | 0.25 |
| severity | high severity / open | 0.25 |
| sensitive_sites | sensitive sites / cap (5) | 0.15 |
| age | median age days / cap (30) | 0.10 |
| forecast_pressure | forecast new / open | 0.10 |
| equity_gap | 1 - prevCoverageRatio | 0.15 |

The defaults are policy assumptions made for this module. They are not derived from data and must be set by the municipality (weights must sum to 1; `validateRules` checks). The plan carries `rulesPublished` and an assumptions list, and each cell carries its factor values, weights and contributions.

## Optimisation

Objective: maximise priority-weighted tickets served, `sum(priority * min(load, units * capacity))`, where load is open plus forecast tickets. Constraints: crews available (reduced by equipment: `floor(equipment / perCrew)`, equipment shared by crew types in id order), no more units than a cell can use, a per-ward share cap (default 50 percent of a crew type) and an optional equity floor (every cell with demand gets one crew first, in priority order, while crews last).

The marginal gain of each additional crew in a cell never increases, so the greedy rule (give the next crew to the largest marginal gain, ties by priority then key) is exactly optimal for one crew pool without the floor or cap. The tests compare it with exhaustive search on random small instances. With the floor, the cap, or shared equipment the result is a good deterministic heuristic, not a proven optimum, and the docs and output say so.

## Evaluation and uncertainty

- Baselines: equal split and proportional-to-load. `evaluation.byCrewType` reports each baseline's objective and the optimizer's gain. The objective is a modelled value under the published rules, not a measured outcome.
- Sensitivity: 20 seeded runs perturb open, overdue, severity and forecast counts by up to 10 percent and report the minimum and maximum units per cell and the share of cells whose allocation moves by at most one crew (`stableShare`).
- Confidence label from four factors: fresh inputs, no rejected rows, stable allocation, all demand covered or explained.
- Freshness: `fresh`, `stale` (oldest source older than 14 days at `asOf`) or `unknown`.

## Human control

- Every plan has `advisory: true`, `requiresHumanApproval: true`, status `proposed`.
- Override (planner or admin): reason of at least 10 characters, units within what is available, bounded relative to the recommendation, original recommendation kept, plan stays `proposed`.
- Approval (approver or admin): needs a note and must be a different person from the proposer and everyone who overrode. An approved plan is frozen.
- Correction workflow for source numbers: `submitCorrection`, then `resolveCorrection` by an admin who is not the submitter; `applyAcceptedCorrections` returns corrected copies of rows.
- The audit log is hash chained but uses FNV-1a, which is not cryptographic: it reveals accidental or naive tampering only. A deployment must store entries append-only and can use SHA-256 instead.

## Roles

| Role | Can |
| --- | --- |
| public | published rules, assumptions and crew totals per ward |
| ward_officer | own wards, submit corrections |
| planner | all wards, propose, override, export |
| approver | all wards, approve, export |
| admin | everything, resolve corrections, read audit |

The module checks roles with `can(role, action)`. Mapping a session to a role and to wards is the caller's job.

## Privacy and safety

Aggregate inputs only. The public view hides assignments, overrides and actor ids. The plan is advisory: it must not be the sole basis for denying, delaying or reducing service to any ward, and low-priority wards are never zeroed silently (`fairness` lists every cell with demand and no crew). CSV export needs an export permission and neutralises cells starting with `=`, `+`, `-`, `@`, tab or CR.

## Threat model (summary)

| Threat | Mitigation |
| --- | --- |
| Personal data in inputs | key whitelist, personal key rejection |
| Gaming a ward's score with inflated counts | validation (overdue and severity not above open), correction review, sensitivity report, audit |
| Unauthorised override or approval | role checks, reasons, no self approval, frozen approved plans |
| Silent bias against a ward | published weights, factor breakdown, equity floor, share cap, fairness list |
| Optimizer failure | proportional rule fallback labelled as such, then manual fallback |
| Spreadsheet formula injection | CSV prefixing |
| Oversized input | `maxCells`, bounded loops |

## Failure and fallback

`buildPlanWithFallback` returns the optimizer plan, or on invalid rules, invalid crew data or no valid demand a proportional-to-load plan marked `rule_proportional_fallback`, or a manual fallback ("use last week roster and file a data correction request"). `buildPlanFromSource` retries an injected `fetchDemand` a bounded number of times.

## Accessibility

`summary`, per-cell `explanation` and `planTableRows` are plain text for screen readers and as the table alternative to any map or chart. Status is returned as text, not colour.

## Runbook (for the future API)

Monitor rejected rows per feed, stale input share, `stableShare`, override rate and approval latency. Alert when most plans are `stale` or the fallback is used. Bump `OPTIMIZER_VERSION` or `RULESET_VERSION` on any change so old plans stay attributable. The module is not wired anywhere, so rollback is removing a future route.

## Not included (follow-up)

HTTP API, persistence, authentication, the dashboard, real ward feeds and real crew rosters, travel-time or geospatial routing, retention settings, deployment and monitoring, and legal or policy review of the weights. Fixtures come from `generateSyntheticDemand`, a seeded synthetic generator, and are not real data.
