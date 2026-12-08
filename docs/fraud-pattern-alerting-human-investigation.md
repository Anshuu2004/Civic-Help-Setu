# Fraud-pattern alerting with human investigation controls (#2821)

Engine: `src/services/fraudPatternAlertingService.js`. Tests: `src/services/fraudPatternAlertingService.test.js`.

A pure, in-process library with no storage, network or UI. It looks for unusual transaction patterns with robust statistics and turns them into confidential leads for human investigators. It is additive: nothing in the app imports it yet.

## Principles

1. An alert is a lead, not a finding. It carries the numbers behind it and the benign explanations to rule out first.
2. Nothing in this module denies, penalises, blocks or accuses. There is no such function. `requestAutomatedAction` always throws `enforcement_blocked` and writes an audit entry; a test also checks the desk exposes no such method.
3. The path forward is human: triage, an investigator's finding with a reason, confirmation by a different person, then a referral record addressed to a human authority (`automated: false`).
4. Inputs are opaque pseudonymous references and transaction facts. Names, contact data, IDs, bank or device data, location and demographics are refused.
5. Leads are confidential: only investigators and supervisors can see them, every list and view is logged, and unconfirmed leads expire.

## Architecture and data flow

```
transactions (opaque refs only) --> validate --> detectors (robust stats) --> ranked leads (budgeted)
analyst: run, sees counts only
investigator: view (logged) --> triage (reason) --> finding (reason)
supervisor (different person): confirm or reject (reason) --> referral to a human authority
subject: appeal once notified --> decided by someone who did not decide the finding
every step --> hash-chained audit log (no subject or operator refs)
```

## Detectors

| Detector | Method | Benign explanations listed with the lead |
| --- | --- | --- |
| `amount` | modified z (0.6745 (x - median) / MAD) per service, needs `minHistory` records; a flat series uses 1 percent of the median as the scale | large legitimate fee, rare variant, unit mix-up |
| `velocity` | per subject per time window counts against the median and MAD of all counts for the service | representative filing for several people, a camp, batch import |
| `duplicate` | same service, subject and amount repeated `minRepeats` times inside the window; one alert per run | retry after a failed payment, double submit |
| `nearLimit` | per operator share of amounts in [95%, 100%) of a published limit, compared with a binomial baseline (never below `bandShare`); needs enough volume | fee schedule that sits under the limit, small samples |

Median and MAD are used instead of mean and standard deviation so a few extreme values cannot hide each other. Scores run from 0 to 1 and map to low, medium and high. Alert ids are stable (detector and key), so a re-run does not create duplicate leads.

An optional model (`ml.weight` at most 0.5) can only re-rank alerts that the rules produced and sees only the detector name and rule score. Any error leaves the rule score. No model is shipped.

## Alert budget

At most `maxAlertsPerRun` leads are kept per run, highest score first. The rest are counted in `meta.suppressedByBudget`, not lost silently, so investigators are not flooded.

## Human investigation controls

| Step | Who | Needs |
| --- | --- | --- |
| run detection | analyst, admin | counts only returned |
| view leads | investigator, supervisor | logged |
| triage (investigate or dismiss) | investigator | reason |
| finding (substantiated, unfounded, inconclusive) | investigator | reason |
| second review (confirm or reject) | supervisor, not the finding's author | reason |
| notification record | supervisor | referred lead |
| appeal | subject | referred and notified |
| appeal decision | supervisor who did not decide the finding or the confirmation | reason |
| purge expired leads | admin | none |

A substantiated finding becomes a referral only after a different person confirms it. An upheld appeal closes the lead as overturned.

## Versioning, rollback

Policy versions (thresholds, window, limits, budget, retention, model weight) are immutable. Admins register, activate and roll back with a reason. `precisionReport` shows per detector how many leads were dismissed or found unfounded and flags a detector for threshold review when more than 80 percent of at least 10 leads were not borne out. It never changes a threshold by itself.

## Threat model

| Threat | Control |
| --- | --- |
| Alerts used for automated denial or accusation | no such function, refusal is audited, human steps with a second reviewer |
| Leak of who is under review | confidential leads, role-gated listing, access logging, audit rows without refs |
| Identity data in the pipeline | allow-listed schema, opaque refs, forbidden-field refusal |
| Bias against groups | detectors never see group data; `alertRateByGroup` is an evaluator report that flags a ratio under 0.5 |
| Alert flood or gaming a threshold | budget, robust statistics, volume floors |
| Rubber-stamp review | different second reviewer, different appeal decider, reasons required |
| Evidence kept too long | retention purge (referred and pending items are kept) |
| Audit tampering | hash chain, `verifyAuditChain` |
| Model misuse | re-rank only, bounded weight, fallback |

## Fairness and privacy evaluation

Detectors use amounts, times, services and pseudonymous references only. `alertRateByGroup(txns, alerts, groupOfSubject)` lets an evaluator, who holds the mapping, compare alert rates between groups. A low ratio, or a high rate for one group, is a reason to review thresholds, not to act on people. Behaviour that is common in one community (for example filing for relatives) can look unusual against the whole population; the benign explanations on each lead say so.

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| Too little history | amount detector stays silent |
| Model error | rule score kept, counted |
| Too many alerts | budget cap, count reported |
| Wrong policy live | roll back; existing leads stay as they are |
| Lead expired | purged, unless referred or awaiting second review |

## Runbook

1. Register and activate a policy with a reason; review leads from a shadow run on synthetic and then consented data.
2. Analysts schedule runs; investigators work leads in score order.
3. Review the precision report weekly; adjust thresholds only through a new policy version.
4. Supervisors confirm or reject findings and record notifications.
5. Admins purge expired leads on schedule; auditors export and verify the chain.

## Accessibility notes for a future interface

Show severity as text, not colour alone; show the benign explanations beside the evidence; keep the reason fields and the confirm and reject controls keyboard reachable.

## Limits, retention

Up to 200 000 transactions per run, 50 transaction ids per lead, retention 1 to 3 650 days (default 180). State is in memory.

## Rollout and rollback

Merge is additive. Adopt by feeding pseudonymised aggregates from a shadow copy, with no operational effect, and compare leads with known cases. Roll back by turning the flag off; nothing is migrated.

## Not covered here

The investigator and supervisor interfaces, persistence and access control in a deployed system, the pseudonymisation service that issues the opaque refs, a trained anomaly model, measured precision on real data, and legal review of referral and appeal rules.
