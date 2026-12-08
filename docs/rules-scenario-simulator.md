# Civic rules-engine scenario simulator (#2826)

Engine: `src/services/ruleScenarioSimulatorService.js`. Tests: `src/services/ruleScenarioSimulatorService.test.js`.

Authorised administrators can test a proposed rule set (eligibility, fee and routing rules) against synthetic cases, find conflicts, compare the impact with the active rules and activate the proposal only after human approval. It is a pure in-memory library: no storage, network or UI.

## Architecture and data flow

```
author drafts rule set --> validate (schema, protected fields, limits) --> static conflict analysis
          |
   simulate: seeded synthetic cases + boundary cases, current vs proposed
          |
   report: flips, fee effect, observed conflicts, borderline cases, group impact (small groups suppressed)
          |
   review (not the author) + approver, disparity acknowledgement when needed
          |
   activate (approver/admin, not the author) --> version history --> rollback (reason required)
```

## Rule language

Rule set: `{ id, version (x.y.z), description, effectiveFrom?, rules[] }`. Rule: `{ id, kind, priority 0..1000, when, then, description? }`.

Conditions are data, not code: `{ all: [...] }`, `{ any: [...] }`, `{ not: c }` or `{ field, op, value }` with `eq neq gt gte lt lte in nin between exists`. The engine never calls `eval` or `Function`. Fields come from a schema (`DEFAULT_SCHEMA` is a synthetic example; a deployment supplies its own). Fields listed in `protectedFields` can not be used by any rule. Depth, node and rule counts are limited.

Effects: eligibility `{ decision: eligible | likely_ineligible | needs_review }` (there is deliberately no `denied`), fee `{ set | add | discountPercent }`, routing `{ queue }`.

Evaluation: eligibility and routing use the first matching rule by priority, then id. Fee uses the first matching `set`, then applies every matching `add` and `discountPercent` in priority order, floors at 0, rounds to 2 decimals and caps at `maxFee`. No match gives `needs_review`, no fee and `manual_triage`, and sets `humanReviewRequired`. Anything other than `eligible` also sets `humanReviewRequired`. Every result carries a per-rule trace, and a `borderline` list when a numeric field is within 2 percent of a threshold used by a matching rule (a simple uncertainty signal).

## Conflict detection

Static (`analyzeConflicts`), on conjunctions of simple constraints:

- `ambiguous_priority` (error, blocks activation): same kind and priority, overlapping conditions, different effects. Two base-fee `set` rules count; additive fee rules are meant to stack.
- `unreachable` (warning): a higher-priority rule always matches first.
- `overlap_resolved_by_priority` (info).
- `not_statically_analysable` (info): rules using `any`, `not`, `neq`, `nin` or `exists` are left to scenario testing.

Observed: during simulation, equal-priority matching rules with different effects are reported and block activation.

## Scenarios and impact

- Cases must be `{ synthetic: true, ...schema fields }`. Unknown fields (names, phone numbers, emails, ids) are rejected, so real records can not be pasted in.
- `generateScenarios(schema, seed, count)` uses a seeded generator, so a report is reproducible. `boundaryScenarios` adds just-below, at and just-above values for every numeric threshold, which are the cases most likely to behave differently.
- `compareRuleSets` reports: changed counts per kind, eligibility flips (`eligible->likely_ineligible`), fee mean and total change, human-review counts, borderline cases, observed conflicts, group impact and up to 10 examples. It carries `currentHash`, `proposedHash` and `casesHash`.
- Group impact uses the schema `groupFields`. Groups under 5 cases are suppressed. A group whose eligible rate is under 80 percent of the best group's is flagged, and a group newly flagged by the proposal needs an explicit acknowledgement from an approving reviewer before activation. Random synthetic cases do not reflect the real population, so this is a screening check, not a fairness proof.

## Activation gates

| Gate | Rule |
| --- | --- |
| No static error | no `ambiguous_priority` |
| Simulated | at least 200 cases, always including boundary cases |
| No observed conflict | none in the simulation |
| Disparity | newly flagged groups acknowledged |
| Reviewer approval | someone other than the author, role reviewer or higher |
| Approver approval | approver or admin, a different person from the reviewer |
| Activator | approver or admin who is not the author |

Re-running a simulation clears earlier reviews. Rule set versions are immutable. `rollback` restores the previous activated version, needs a reason and is limited to approvers and admins.

## Roles

| Capability | viewer | author | reviewer | approver | admin |
| --- | --- | --- | --- | --- | --- |
| explain a case, list versions | yes | yes | yes | yes | yes |
| draft, simulate | no | yes | yes | yes | yes |
| review | no | no | yes | yes | yes |
| activate, rollback, export audit | no | no | no | yes | yes |

## Threat model

| Threat | Mitigation |
| --- | --- |
| Code injection through rules | Conditions are plain data and validated; no evaluation of strings. |
| Discriminatory rules | Protected fields can not be referenced; group disparity screening on scenarios. The protected list must be set by the deployment with legal guidance. |
| Automatic denial | No deny decision exists; `likely_ineligible` and unmatched cases always go to human review. |
| Real personal data in tests | Cases must be marked synthetic and may only contain schema fields. |
| One person activating a harmful change | Separate reviewer and approver, author excluded, boundary cases and impact report required. |
| Resource exhaustion | Limits on rules, conditions, lists, cases (20,000), text length. |
| Audit tampering | Hash chain with `verifyAudit()`. FNV-1a 64 is not cryptographic; anchor the head outside the app. |

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Invalid rule set or cases | `validation_failed` or `invalid_cases` with path and code pairs; nothing stored. |
| Gates not met | `not_ready` with the list of blockers. |
| Bad rules activated | `rollback` to the previous version. |
| Audit chain broken | `verifyAudit()` returns the first broken entry. |

## Operational runbook

1. Draft with a new version number; read the static findings.
2. Simulate with at least 200 seeded cases; read flips, fee effect, borderline cases and group impact; investigate any observed conflict.
3. Ask a reviewer and an approver to review the report; record the report hashes in the change record.
4. Activate; watch real outcomes with the human review queue; roll back with a reason if the effect differs from the simulation.
5. Weekly: export the audit and store the head hash outside the application.

## Accessibility notes for the later interface

Not built here. Reports should be available as plain text tables, show changes in words ("eligible to likely ineligible") and not colour alone, support keyboard navigation and announce gate status. Rule editors should use labelled fields and offer a read-only text view of each rule.

## Limits

In memory, single process. The simulator compares two rule sets; it does not model population effects, appeals or behavioural change. Synthetic distributions are uniform within the schema bounds and do not describe any real population.

## Rollout and rollback

Ship unused (this change); wire the registry behind an admin-only screen; run in shadow mode next to existing hard-coded rules; move one rule family at a time. Roll back by switching callers back to the previous rule set; the engine holds no authoritative data.

## Not in this change

Persistence, API routes, the admin interface, a real schema and protected-field list, real rules, calibrated thresholds, population-based simulation, legal review, and deployed audit anchoring. All fixtures are synthetic.
