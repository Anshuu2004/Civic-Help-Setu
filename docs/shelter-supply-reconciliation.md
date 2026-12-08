# Civic disaster shelter capacity and supply reconciliation (#2816)

Engine: `src/services/shelterSupplyReconciliationService.js`. Tests: `src/services/shelterSupplyReconciliationService.test.js`.

A pure, dependency-free, in-memory library that combines timestamped updates on shelter capacity, occupancy, stock, volunteers and services from several sources, reconciles them with documented deterministic rules, and flags shortages, over-capacity, conflicts and stale reports for FIELD VALIDATION by a person. It returns the data a dashboard needs; it ships no UI, storage or network code and changes no existing file. It is separate from `src/services/shelterStatusService.js` (open/closed state of a site) and does not modify it.

## Principles

- Aggregates only. Reports are counts and service states. Fields such as resident names, identity numbers, ages, medical details, photos, family lists and exact location are rejected at any depth. Public counts below 5 are shown as "fewer than 5".
- Reports are an append-only ledger with provenance: source tier, pseudonymous reporter token, reported time and received time. Nothing is edited or deleted; the reconciled value is derived and lists the reports it used.
- Everything produced here is ADVISORY. No flag or suggestion closes, denies or reduces service to a shelter or a person. Flags stop being active when new evidence clears the condition; validation tasks are completed only by an assigned validator or dismissed by a reviewer with a reason.
- Stale data is shown as stale and never silently trusted. Derived shortage and over-capacity rules are skipped when their inputs are stale, instead of guessing.

## Official sources and placeholders

`sources` (`workflow`, `standards`, `dispute`) are `unverified-placeholder` entries with `url: null` and `lastVerified: "2026-12-08"`. The per-person consumption rates, thresholds and freshness limits in `DEFAULT_CONFIG` are placeholders for the responsible authority's guidance; the `explanation` strings say "placeholder consumption rate" wherever they are used. No standard, law or statistic is asserted.

## Data model (schema version 1)

- Shelter: `id`, `label`, `zone`, `wardCell` (a coarse opaque cell id), optional `accessibleCapacity`. No street address.
- Report: `id`, `shelterId`, `metric`, `value`, `reportedAt`, `receivedAt`, `source {tier, rank, reporter}`, `channel` (`direct` or `offline_batch`), `note`, `problems[]` (for example `future_timestamp`).
- Metrics (`METRICS`): `capacity`, `occupancy`, `volunteers_on_duty`, `water_litres`, `food_meals`, `blankets`, `medical_kits`, `sanitary_kits`, and service states `power_status`, `water_service`, `sanitation_service`, `medical_desk` (`up`, `partial`, `down`), each with its own freshness limit.
- Flag: `id` (`shelter:rule:metric`), `rule`, `severity`, `explanation`, `evidence` (report ids), `active`, `advisory`, `taskId`.
- Validation task, dispute and audit event as described below.

Source tiers, lowest to highest: `public_tip`, `volunteer`, `shelter_manager`, `official_system`, `validator`. A shelter manager may only report for shelters they are assigned to (`assignments`).

## Reconciliation rules (`reconcile`)

1. Reports dated in the future (beyond a 5 minute clock-skew allowance) stay in the ledger but are excluded.
2. If no report is fresh, the status is `stale`, the value is the last known one with confidence 0.1, and the explanation asks for field validation.
3. Otherwise the highest tier wins, then the most recent, then the highest id (fully deterministic).
4. Other fresh reports from DIFFERENT reporters that agree within tolerance (the larger of 2 or 10 percent for counts, exact for service states) corroborate. Disagreeing reports from a volunteer tier or above, or of the same tier, make the status `conflict` unless the winner is a validator.
5. Status is `confirmed` (at least one independent agreement), `single_source`, `conflict`, `stale` or `no_data`.
6. Confidence = tier base (0.3, 0.5, 0.7, 0.8, 0.95) plus 0.1 per corroborating reporter, minus up to 0.2 as the report ages toward its freshness limit, minus 0.2 for a conflict, bounded to 0.05 to 1.

Every result carries a plain-language explanation, the used report ids and `lastKnownAt`. A public tip alone has low confidence and cannot overrule a manager.

## Flag rules (`evaluate`, idempotent)

| Rule | Condition |
| --- | --- |
| `stale_report` | a metric has no fresh report |
| `conflicting_reports` | fresh reports disagree |
| `no_report` | occupancy, water or food never reported |
| `over_capacity` | occupancy above 100 percent (warning) or 110 percent (critical) of capacity |
| `shortage` | days of cover below 2 (warning) or 1 (critical) for water, food, medical and sanitary kits; blankets below one per person |
| `implausible_jump` | occupancy changes by more than 50 percent between consecutive reports within an hour |
| `service_down` | a service reports `down` |
| `volunteer_gap` | no volunteers while people are sheltered, or more than 25 people per volunteer (placeholder) |

Flags needing confirmation (all of the above except `volunteer_gap`) open a field validation task due in 120 minutes. A flag whose condition clears is marked inactive with a timestamp.

## Field validation, dispute and appeal

- `assignTask` (coordinator or reviewer), `completeTask` (only the assigned validator; submits a validator-tier report and re-evaluates), `dismissTask` (reviewer only, with a reason). `overdueTasks` lists late tasks; nothing is closed automatically.
- `fileDispute` (the assigned shelter manager or a coordinator) and `decideDispute` (a reviewer who is not the filer). An upheld dispute marks the flag but it stays active until a validation clears it.

## Redistribution hints

`suggestRedistribution` lists donor and recipient shelters in the same zone where the recipient has under 2 days of cover and the donor over 4. Each hint has a quantity bounded by the donor's spare stock and the recipient's deficit, a confidence (the minimum of the inputs), `advisory: true` and `needsHumanApproval: true`. Nothing is moved or reserved.

## Dashboard and public status

`dashboard` returns zone totals (with unknown occupancy counted separately), every shelter's reconciled metrics and active flags, suggestions, open and overdue tasks, and the external feed state. `publicStatus` returns a band (`has_space` below 80 percent, `nearly_full` from 80, `full` from 100, `unknown` when stale), a suppressed head-count, service states, last-updated time, an out-of-date warning, non-digital options (phone, counter, in person; staff will not turn anyone away because of a dashboard figure) and three source citations. English and an ASCII pseudo-locale ship; `missingLocaleKeys` validates others; other languages fall back to English. No real translations are included.

## Offline, counter-assisted and failure behaviour

- `ingestBatch` accepts offline reports with their original `reportedAt`, applies each independently, reports bad items by index and is idempotent through `opId` and a content key.
- `syncOfficialFeed` calls an injectable feed. If it throws, the dashboard marks `feed.degraded` with the error and keeps working on the last known data; the next success clears it.
- Notifications carry flag id, shelter id and severity only; `flushNotifications` retries and, after 5 attempts, marks `gave_up_use_phone_tree`.

## Audit and privacy

Every report, flag, task, dispute, feed failure and purge appends to a SHA-256 hash chain (`verifyAudit`). Reporter ids are stored only as salted HMAC tokens (`rt-` plus 10 hex characters); the salt must be at least 16 characters and is supplied by the deployer. `purgeOldReports` removes reporter tokens and notes from reports older than `retentionDaysAfterClose` (180, placeholder) and keeps values and the chain. Roles and who may call what are the surrounding API layer's job; the engine checks tier assignment, task assignment, reviewer and coordinator roles and four-eyes on disputes.

## Threat model

| Threat | Control |
| --- | --- |
| Resident data entering the system | Forbidden-field scan, counts only, small-count suppression, note checks |
| A false or mistaken report overriding the truth | Tier ranking, corroboration, conflict status, validation tasks |
| Fake manager | Assignment list per shelter, role-match check |
| Reporter exposure | Salted tokens, no raw ids in the ledger, audit or outputs |
| Tampering | Append-only ledger and hash-chained audit |
| Feed outage | Degraded flag, last known data kept, staleness shown |
| Automation harming a shelter | All outputs advisory; human validation and approval |

## Accessibility notes

Short plain status strings, non-digital routes in every public view, staleness stated in words. Screen reader, contrast and mobile layout work belongs to the UI and is not tested here.

## Limits

In memory, one process. The consumption rates, thresholds and freshness limits are placeholders and unvalidated. Reconciliation treats each reporter as independent; coordinated false reports from several tokens would look like corroboration, which is why validator-tier checks and human review exist. No time-zone handling (all times are instants).

## Rollout and rollback

Additive and unused by existing pages. Suggested rollout: shadow mode during a drill, comparing the reconciled figures with the manual situation report, then a coordinator-only dashboard, then the public band. Rollback is turning the feature flag off; the engine holds no migration state.

## Not covered here

The dashboard UI and maps, real translations, persistence, the actual feed integration, notification delivery, verified official-source references and consumption standards, and legal or policy review.
