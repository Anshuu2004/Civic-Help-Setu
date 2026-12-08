# Model registry and drift monitoring for civic AI modules (#2825)

Engine: `src/services/modelRegistryService.js`. Tests: `src/services/modelRegistryService.test.js`.

The engine tracks model records and immutable versions (artifact digest, datasets, evaluation card, baseline distributions), enforces approval gates before staging and production, assesses drift from aggregate observations, opens incidents, and supports human rollback. It is a pure in-memory library: no storage, network, model execution or UI.

## What it stores and what it never stores

Stored: model id, purpose, risk tier, `decisionMode: advisory`; per version the artifact `sha256:` digest, size and format; dataset ids, digests, licence and a personal-data flag with an optional assessment reference; the evaluation card (metrics, slice metrics with sample sizes, intended use, limitations); baseline histograms (counts per bin); aggregate observations (counts, rates, metrics).

Never stored: model weights, training or inference rows, text, identifiers of residents. Observations with row-like shapes are rejected by validation. Free-text fields are length-limited and stripped of hidden characters.

## Architecture and data flow

```
developer registers model --> registers version (immutable) --> request promotion
        |                                                          |
   advisory-only check                      gates evaluated -> pending | blocked
                                                                   |
                          human approvals (distinct people, not the requester, per tier)
                                                                   |
                                  registered -> staging -> production (previous production kept as rollback target)
                                                                   |
      aggregate observation --> assessDrift --> ok | warn | alert | insufficient_data
                                                         |
                                alert -> incident (advisory recommendation) -> human acknowledge / resolve
                                                         |
                               human rollback -> previous production returns, or production is withdrawn
```

## Gates

Staging: a valid evaluation card and an evaluation no older than `evaluationMaxAgeDays` (90).

Production, in addition:

| Gate | Rule |
| --- | --- |
| slices evaluated | at least two slices with `n >= minSliceN` (30) |
| slices not underpowered | no slice below `minSliceN`; small groups are not judged on noise and not hidden |
| slice metric present | every slice reports the gate metric (`accuracy` by default) |
| slice gap | the registry computes the gap between the best and worst slice from the slice data; it must be at most `maxSliceGap` (0.10). The author cannot self-declare it. |
| personal data | a dataset marked as containing personal data needs a data-protection assessment reference |
| baseline | baseline histograms are recorded so drift can be monitored |
| rollback target | a previous production version exists, or the version is declared as the first production version (rollback then means withdrawal) |

Gates are re-run when each approval is given, so an evaluation that went stale mid-review can not be approved. Slices are caller-supplied labels; the engine does not know which attributes are protected, so which slices to evaluate is a policy decision for the model owner and reviewers. Passing the gap gate is evidence, not proof of fairness.

## Approvals

| Risk tier | Production approvals (distinct people, one per slot) |
| --- | --- |
| low | approver |
| medium | reviewer, approver |
| high | reviewer, approver, admin |

Staging needs one reviewer. The requester can never decide their own request. A rejection needs a reason. Configuration can not lower the high tier below three approvals.

## Drift

- Feature drift: population stability index (PSI) between baseline and observed histograms, with a small smoothing value for empty bins. Defaults: warn at 0.10, alert at 0.25.
- Data quality: missing-rate per feature, warn 0.05, alert 0.15.
- Performance: drop of a metric relative to the baseline (an improvement is not drift), warn 0.03, alert 0.08.
- Minimum sample size: below 200 records the result is `insufficient_data`, which never opens an incident and is shown as such, not as ok.
- Unknown features are flagged as a warning.
- Output lists each non-ok signal with its value and thresholds. The default thresholds are common rules of thumb and not calibrated for any specific civic model; tune them per model with a recorded configuration version.

An `alert` opens one incident per model version (repeat alerts attach to the open incident). The incident carries an advisory recommendation (`consider_rollback` when a previous production version exists, otherwise `investigate`) and the note that nothing was changed automatically. Reviewers and above acknowledge and resolve incidents with a note.

## Rollback

`rollback(actor, modelId, reason)` is available to approvers and admins. It marks the current production version as rejected and restores the most recent previous production version that is still in staging; if there is none, production is withdrawn and the model has no production version. Nothing rolls back automatically.

## Roles

| Capability | viewer | developer | reviewer | approver | admin |
| --- | --- | --- | --- | --- | --- |
| view console and models | yes | yes | yes | yes | yes |
| register, request promotion, record observations | no | yes | yes | yes | yes |
| decide promotion, handle incidents | no | no | yes | yes | yes |
| roll back production, export audit | no | no | no | yes | yes |
| change or roll back configuration | no | no | no | no | yes |

## Configuration and rollback

Configuration is versioned (`x.y.z`), validated, immutable once registered, recorded in the audit log, and any earlier version can be re-activated. Each promotion request records the version it was assessed under.

## Console data

`consoleSummary` returns one row per model with the production version, drift status as a word (`ok`, `warn`, `alert`, `insufficient_data`, `not_assessed`, `no_production`), evaluation age and staleness, open incidents and pending requests. It is plain data for a later interface.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Promoting an unvetted or stale model | Gates re-run at each approval; stale evaluation blocks. |
| One person pushing a model to production | Distinct approvers per tier; requester excluded. |
| Quietly swapping an artifact | Versions are immutable; a different digest needs a new version. |
| Fully automated decisions about residents | Only `advisory` models can be registered. This is a registry rule; the application that consumes the model must also keep a human in the loop. |
| Personal data in the registry or observations | Digests and aggregates only; row-like payloads rejected; personal-data datasets blocked without an assessment reference. The flag is self-reported, so reviewers must verify it. |
| Drift hidden by tiny samples | Minimum sample size and an explicit `insufficient_data` state. |
| Audit tampering | Hash chain with `verifyAudit()`. FNV-1a 64 is not cryptographic; anchor the head outside the app and use a keyed hash in deployment. |
| Re-identification from exports | Pseudonymous salted references; no justifications or notes in exports. |

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Invalid input | `validation_failed` with field and code pairs; nothing stored. |
| Gates fail | Request is `blocked`; fix the evidence and `recheck`. |
| Drift alert | Incident opened; a human decides. |
| Bad configuration | `invalid_config`; or `rollbackConfig`. |
| Audit chain broken | `verifyAudit()` returns the first broken entry; stop promotions until restored. |

## Operational runbook

1. Daily: read `consoleSummary`; handle open incidents; check stale evaluation flags.
2. Promotion: complete the evaluation card with real slice sizes, record the baseline from the evaluation data, request promotion, review gate reasons, approve per tier.
3. Alert: acknowledge the incident, check upstream data and the evaluation, then roll back or resolve with a note.
4. Before changing thresholds: register a new configuration version, review the effect on current versions, roll back the configuration if alerts change unexpectedly.
5. Weekly: export the audit and store the head hash outside the application.

## Accessibility notes for the later interface

Not built here. Status must be shown as words as well as colour; tables need headers and keyboard navigation; gate failures should be listed in plain language using the `why` text; incident updates should be announced to assistive technology.

## Limits

Single process, in memory. Up to 200 features and 50 bins per histogram. Observation history keeps the last 100 summaries per version. Retention of observations and audit exports is a deployment decision.

## Rollout and rollback

Ship unused (this change); add persistence behind the registry interface; register existing modules in staging only; enable production gates last. Roll back by ignoring the registry; modules keep running as before.

## Not in this change

Persistence, API routes, the console interface, actual model execution, real baselines and evaluation data, calibrated thresholds, deployed audit anchoring, and legal or privacy review. All fixtures are synthetic.
