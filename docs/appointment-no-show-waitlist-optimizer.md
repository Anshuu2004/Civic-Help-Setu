# Appointment no-show forecasting and waitlist optimizer (#2819)

Engine: `src/services/appointmentNoShowWaitlistService.js`. Tests: `src/services/appointmentNoShowWaitlistService.test.js`.

A pure, in-process library with no storage, network or UI. It forecasts the aggregate no-show rate of a slot class, orders the waitlist by the published priority rule, and suggests a small, bounded number of extra offers for a slot that is already full. It is additive: nothing in the app imports it yet.

## Principles

1. The forecast is about slot classes (service, weekday, hour), never about people. There is no per-person feature, score or flag anywhere in the inputs or outputs.
2. The published priority rule alone decides the order of the waitlist: priority class in the published order, then join time, then ticket id. A test shows the order is identical under a low and a very high forecast.
3. The forecast only changes how many extra offers staff may consider for a full slot. Free seats are always offered first, in published order, with no forecast involved.
4. Everything is advisory. Staff accept, reduce or ignore a suggestion with a written reason, and cannot raise it above the bounded number.
5. Nobody is penalised for being offered a seat and not taking it, or for not turning up.

## Architecture and data flow

```
aggregate history rows --> validate --> forecast table (cell -> service+weekday -> service -> global)
slot + waitlist --> published order --> free seats offered first
                                   \--> extra offers = f(forecast low bound, risk limit, caps, breaker)
plan (advisory) --> staff accept or reduce (reason) --> offers made by staff
arrivals --> outcome record --> overflow counts --> circuit breaker, rebooking claims
every step --> hash-chained audit log
```

## Forecast

- Input rows hold only `service`, `weekday`, `hour`, `booked`, `noShow`. Any other key is refused: person-like keys (names, contact details, ids, age, gender, religion, caste, scores, previous behaviour) fail with `forbidden_field`, anything else with `unknown_field`.
- Hierarchical shrinkage: each level is a Beta posterior whose prior is its parent's rate with `priorStrength` pseudo-observations. A small cell therefore cannot swing wildly.
- A cell with fewer than `minCellCount` bookings is not trusted on its own (small-cell suppression). It reports the parent rate, `source: "parent"` and its evidence count. Extra offers are not suggested from a parent estimate.
- Uncertainty: each forecast has `low` and `high` from the posterior (about 90 percent with `intervalZ` 1.645). An optional model blends at `ml.weight` (at most 0.5), widens the interval by the disagreement, sees only the slot class, and is dropped on error (`fallback: "model_error"`). No model is shipped.
- `backtest(train, test)` compares the forecast with a pooled baseline on held-out aggregates.

## Extra offers

For a full slot with a trusted cell, the engine picks the largest `x` (up to `maxExtraOffers`, `maxExtraShare` of capacity and the number waiting) such that `P(Binomial(capacity + x, 1 - low) > capacity) <= maxOverflowRisk`. It uses the lower bound of the no-show rate, which is the cautious direction. If the risk is already above the limit at `x = 1`, the answer is 0.

Each plan lists plain-language `reasons` and `notes`: offers can be declined without consequence, and if more people arrive than seats, the earliest bookings are seated first and the rest get a priority rebooking claim.

## Overflow handling and circuit breaker

`recordOutcome` stores whether arrivals exceeded capacity. Every displaced ticket must be listed and receives a `priority_rebooking` claim. If `breaker.maxOverflows` overflows occur in the last `breaker.window` outcomes of a service, extra offers for that service stop until an admin resets the breaker with a reason.

## Versioning, rollback, roles

Config versions (priority order, thresholds, caps, breaker, ML weight) are immutable. Admins register, activate and roll back with a reason; each is audited. Activating a version rebuilds the table under the new settings.

| Role | Permissions |
| --- | --- |
| admin | config, history load, breaker reset, audit read, plus scheduler actions |
| scheduler | run plans, accept or reduce, record outcomes, resolve complaints |
| auditor | audit read only |
| citizen | file a complaint |

## Threat model

| Threat | Control |
| --- | --- |
| Profiling or penalising individuals | aggregate-only schema, forbidden-field refusal, no person field in outputs, order independent of forecast |
| Re-identification from small cells | `minCellCount`, parent fallback, aggregate audit export with suppression below `k` |
| Overbooking harms people | risk limit, caps, breaker, priority rebooking claims, staff may only reduce |
| Silent config change | immutable versions, reasons, audit |
| Audit tampering | hash chain, `verifyAuditChain` |
| Bad or poisoned history | validated rows (`noShow <= booked`), digests of loaded history in the audit log |
| Model drift | bounded weight, fallback, `calibrationByGroup` |
| Citizen identity in logs | complaints are logged without the citizen id |

## Fairness and privacy evaluation

`calibrationByGroup(table, rows, groupOf)` compares expected and actual no-show rates per evaluator-chosen group (for example ward or service). The group is never an input to the forecast. A maximum gap above 0.05 sets `flagForReview`. Areas with systematically different no-show rates (distance, transport, working hours) may still be judged unfairly by a good average forecast; this tool shows it, and the response is a human review and, where needed, fewer extra offers there, never a penalty on people.

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| No history | forecast `null`, no extra offers |
| Thin cell | parent estimate, no extra offers |
| Model error | blend dropped, base forecast used |
| Overflows | breaker pauses extra offers |
| Bad config live | roll back |

## Runbook

1. Load aggregate history (counts only) as an admin; the load is audited with a digest.
2. Register and activate a config; check `backtest` and `calibrationByGroup` on held-out weeks.
3. Schedulers run plans, accept or reduce, record outcomes.
4. If the breaker opens, review the cause, then reset with a reason.
5. Review complaints; uphold and fix rules where they show harm.

## Accessibility notes for a future interface

State the order and the reasons in text, never colour alone. Offers to citizens should say that declining has no consequence, and give a plain way to complain. Staff controls need keyboard access and visible reasons.

## Limits, retention

Up to 200 000 history rows, 5 000 waitlist entries, capacity 1 to 500 per slot. State is in memory. History is aggregate counts; keep it only as long as the forecast needs. The audit log holds no citizen ids.

## Rollout and rollback

Merge is additive. To adopt: build aggregate rows from booking records (counts only), shadow the plan next to current practice, then show suggestions to schedulers behind a flag, with extra offers off at first. Roll back by turning the flag off; nothing is migrated.

## Not covered here

The scheduler and citizen interfaces, persistence, notification delivery, a trained model, measured accuracy and fairness on real data, and legal review of overbooking and rebooking commitments.
