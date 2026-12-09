# Ward-level civic service demand forecasting (#2768)

Engine: `src/services/wardDemandForecastService.js`. Tests: `src/services/wardDemandForecastService.test.js`.

The module forecasts WEEKLY demand (ticket counts) per ward and service category (sanitation, waste collection, drainage, road maintenance, street lighting, water supply) from historical aggregates, seasonality and a public-event calendar. It shows uncertainty on every number and never works on individual or household records. It is a pure library: no storage, no network, no UI. Wiring it to an API or dashboard is a follow-up (see "Not included").

## What exists already and how this differs

- `counterDemandForecastingService.js` (#764) forecasts hourly counter demand and Erlang-C staffing for a service office.
- `grievanceSlaForecastingService.js` (#1175) forecasts resolution time of a grievance cohort.
- `wardIssueHeatmapService.js` and `issue1459WardIssueTrendRecurrenceService.js` show and track issues by ward.
- This module forecasts weekly ticket VOLUME per ward and category, with event effects estimated from history. It does not import or change any of them.

## Data model (`ward-demand-aggregate/1`)

One row per ward, category and ISO week (Monday start):

| Field | Rule |
| --- | --- |
| `wardId` | 1 to 32 chars, letters, digits, `_`, `-` |
| `category` | one of `SERVICE_CATEGORIES` |
| `weekStart` | `YYYY-MM-DD`, must be a Monday |
| `count` | integer 0 to 1,000,000 |
| `sourceId` | 1 to 64 chars, names the feed or system |
| `sourceTimestamp` | ISO date or date-time the aggregate was produced |

Any other key is rejected. Keys that look personal (name, phone, email, Aadhaar, address, household, complainant, coordinates, ticket id, ...) are rejected with `forbidden_personal_field:<key>`. Identical duplicate rows are dropped (idempotent re-import); a duplicate with a different count is rejected as `conflicting_duplicate` and left for the correction workflow.

Event calendar entries: `{ id, type, label?, startDate, endDate, wardIds? }`. `type` is a lowercase slug. `wardIds` omitted means city-wide. Entries longer than 60 days or with an end before the start are rejected and reported in `dataQuality.eventsRejected`.

## Model (`ward-demand-ses-seasonal/1`, rules `ward-demand-rules/1`)

1. Missing weeks up to 3 in a row are linearly interpolated and counted. A longer gap starts a new run and only the latest run is used; the dropped weeks are reported.
2. Seasonal factors: one multiplicative factor per week of a 52 week cycle (mean ratio to the cycle mean over complete cycles, normalised to mean 1). Needs two full cycles, otherwise seasonality is switched off and the assumptions say so.
3. Level: simple exponential smoothing of the deseasonalised series. Alpha is chosen from a fixed grid (0.1 to 0.9) by one-step squared error.
4. Events: event weeks are first masked (replaced by the mean of the nearest non-event weeks) so an event cannot be absorbed into seasonality. The multiplier per event type is the shrunk mean of actual/expected over weeks that carry exactly that one type, `(sum + 2) / (count + 2)`. It is applied only with at least 3 observed weeks; otherwise it is 1 and `estimated` is false. Then the event effect is removed and factors and level are refit.
5. Uncertainty: 80 and 95 percent intervals from the in-sample one-step residual standard deviation, widened by `sqrt(1 + (h-1) * alpha^2)`. Lower bounds are clamped at 0. Intervals are approximate; `evaluation.coverage80` reports how often the one-step 80 percent interval held in a rolling-origin backtest.
6. Baselines: seasonal naive and 4 week moving average. `backtest` runs a rolling-origin one-step test (last 12 weeks) and reports MAE for the model and both baselines. If the model does not beat the better baseline, `forecastWard` uses that baseline (`method` says which) and the summary states it. Baselines ignore events.

Known limits: no trend term (under steady growth the level lags, which the baseline comparison exposes); the 52 week cycle is counted from the first week of the series and drifts about one day per year against the calendar; an event that recurs every year at the same week and has fewer than 3 past observations is treated as ordinary seasonality; intervals assume roughly symmetric errors.

## Provenance, freshness, confidence

Each forecast returns `versions` (schema, model, rules), `provenance` (source ids and latest source timestamp), `dataQuality` (rows used and rejected, duplicates, imputed weeks, freshness), `confidence` with the factors behind the label (three cycles of history, few imputed weeks, fresh data, narrow interval), `evaluation`, `assumptions` and a plain-language `summary`. Freshness is `fresh`, `stale` (latest week older than 21 days at `asOf`) or `unknown` (no `asOf` given). `asOf` is always passed in, so results are reproducible.

## Roles, overrides, corrections, audit

| Role | Can |
| --- | --- |
| public | public projection only |
| ward_officer | view own ward, export own wards, submit corrections |
| planner | all wards, export all, override forecast weeks, submit corrections |
| admin | all of the above, resolve corrections, read audit |

The module checks roles with `can(role, action)`. Authentication and mapping a real user to a role and to wards is the caller's job (it must come from the server session, never from the request body).

- Override: needs a reason of at least 10 characters, a value within 3 times the 95 percent upper bound, returns a new forecast with the original number kept in `overrides`.
- Correction workflow: `submitCorrection` then `resolveCorrection` (open, accepted or rejected). A submitter cannot resolve their own request. `applyAcceptedCorrections` returns corrected rows; the source rows are not mutated.
- Audit log: `createAuditLog` is a hash-chained, append-only list. It uses FNV-1a, which is NOT cryptographic: it exposes accidental edits only. A deployment must store entries append-only and can swap in SHA-256 (see `evidenceCustodyLedgerExtension.js`) without changing the interface.

## Privacy and safety

- Aggregate inputs only; row level and household data are rejected by whitelist, so household behaviour cannot be inferred from this module.
- Public projection shows rounded ranges, no overrides, no actor ids, and hides any ward and category whose mean weekly count is below 5.
- CSV export needs an export permission; ward officers get only their wards; cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'`.
- Forecasts are advisory (`advisory: true`). They must not be the sole basis to deny, reduce or delay service, or for enforcement. Retention of source aggregates and audit entries is set by the deployment; this module stores nothing.

## Threat model (summary)

| Threat | Mitigation in the module |
| --- | --- |
| Personal data smuggled in rows | key whitelist, personal key rejection |
| Re-identification from tiny counts | public small-cell suppression, rounded ranges |
| Poisoned or duplicated feed | validation, idempotent duplicates, conflict rejection, correction review, gap and missing-week limits |
| Unauthorised override or export | role checks, reason and bounds on overrides, separation of duties on corrections |
| Silent edit of history | hash-chained audit log (tamper evidence only, see above) |
| Spreadsheet formula injection | CSV cell prefixing |
| Oversized input | `maxRecords`, horizon cap, bounded loops |
| Model gives worse answers than a naive rule | baseline comparison and automatic baseline fallback |

## Failure and fallback

`forecastWithFallback` calls an injected `fetchAggregates` with bounded retries. On failure it uses last-known-good rows and marks the result `degraded`, otherwise it returns a `manual_fallback` result that tells staff to use the manual planning roster. `no_data` and `insufficient_data` results do the same. The manual fallback is: keep the existing roster, use last year's same-week staffing, and file a correction request for missing rows.

## Accessibility

`summary` is a complete sentence for screen readers and `toTableRows` gives rows for an HTML table that is the text alternative of any chart. Status (fresh, stale, confidence, manually adjusted) is returned as text, not colour.

## Runbook (for the future API)

- Monitor: share of `insufficient_data` or `stale` results, rejected rows per feed, backtest MAE versus baseline and `coverage80` per ward (drift), override rate.
- Alert when `modelBeatsBaseline` is false for most wards for 2 weeks (the model is not helping) or `coverage80` falls below 0.6.
- Rollback: the module is not wired anywhere; to disable a future route remove it. Bump `MODEL_VERSION` for any model change so old forecasts stay attributable.

## Not included (follow-up)

HTTP API, persistence, authentication, the dashboard and chart UI, real ward and ticket feeds, a real public-event calendar source, deployment and monitoring setup, and any legal or policy review. Test fixtures come from `generateSyntheticAggregates`, a seeded synthetic generator, and are not real data.
