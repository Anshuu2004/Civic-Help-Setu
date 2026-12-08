# Grievance workload fairness and reviewer balancing (#2820)

Engine: `src/services/grievanceReviewerBalancingService.js`. Tests: `src/services/grievanceReviewerBalancingService.test.js`.

A pure, in-process library with no storage, network or UI. It proposes which reviewer should take which grievance case using workload, skill and jurisdiction constraints, explains each choice and reports fairness measures. It is additive: nothing in the app imports it yet.

## Principles

1. Hard constraints are never traded for balance: jurisdiction, required skills, leave, declared conflicts of interest and a hard capacity limit.
2. Among eligible reviewers, balance workload; break ties with a stable hash so no one is always first.
3. A case no one can take is listed as unassigned with reasons and sent to a supervisor. It is never dropped or closed.
4. Schemas hold no personal or sensitive attributes of citizens or reviewers. Fields outside an allow-list are refused, so allocation cannot profile on them.
5. Output is advisory. A supervisor accepts or moves a case with a written reason; hard constraints, including conflicts of interest, cannot be overridden.

## Architecture and data flow

```
cases + reviewers --> validate (allow-list) --> order by severity, waiting time, id
   --> per case: hard blockers --> eligible set --> score (load, skill fit) --> stable tie-break
   --> bounded rebalance (most loaded -> least loaded, only if the gap narrows)
   --> proposal + explanation + fairness report (advisory)
   --> supervisor accept / override with reason --> hash-chained audit log
```

## Data model

Reviewer: `id`, `skills`, `jurisdictions`, `capacity` (effort points per period), `load`, `onLeave`, `conflictRefs` (opaque organisation or case-group ids declared by the reviewer).
Case: `id`, `category`, `severity` 1..5, `jurisdiction`, `requiredSkills`, `effort` (points, default severity), `ageDays`, `conflictRefs`.
Case text, complainant details, names and demographics are not part of the schema, and keys such as `name`, `gender`, `caste`, `religion`, `narrative` fail with `forbidden_field`.

## Policy and scoring

`DEFAULT_POLICY` (`balance-1`): weights (load 0.7, skill fit 0.3), `softCapacityShare` 1.0, `hardCapacityShare` 1.25, `hardCaseSeverity` 4, `hardCaseSkewLimit` 1.5, `maxRebalanceMoves` 200, optional effort model.

Utilisation is load divided by capacity. The score rewards low projected utilisation (penalising anything above the soft share) and skill fit. The rebalance pass looks at the 8 most and 8 least loaded reviewers per step and moves the largest case that strictly lowers the maximum of the two utilisations.

An optional effort model may refine a case's effort from category and severity only. It is blended at a bounded weight (at most 0.5) and ignored on any error. No model is shipped.

## Explainability, uncertainty, human override

Each assignment states how many reviewers were eligible, which blockers removed others (counts), the projected utilisation, whether rebalancing moved it, and a plain sentence. The effort is an estimate and the report says so through the optional model's fallback counter. Supervisors accept or override with a reason of 10 to 500 characters; overrides are logged with the proposed reviewer. Citizens can ask for a different reviewer (`conflict_of_interest`, `delay`, `other`); only the kind is stored, not free text, and staff resolve it with a reason.

## Fairness and privacy evaluation

- `gini` of utilisation, maximum and minimum utilisation, per-reviewer hard-case share. A reviewer whose share of severe cases is over 1.5 times the mean (with at least 3 cases) is listed in `hardCaseSkewReviewers`, so that difficult work is not quietly concentrated.
- `flagForReview` is set when anyone is above the soft capacity or a skew is found. It prompts a human review of the policy.
- The engine receives no group label. An evaluator can compute utilisation by group outside the engine (a test shows the pattern). Skills and jurisdictions can still correlate with protected groups; review them on real data before activation.
- Audit export is pseudonymous for citizens (requests log only kind and case id) and aggregate export suppresses counts below `k` (default 5).

## Versioning, rollback, permissions

Policy versions are immutable. Admins register, activate and roll back with a reason; `propose` records the active version.

| Role | Permissions |
| --- | --- |
| admin | policy write and activate, plus supervisor actions, audit read |
| supervisor | run proposals, accept or override, resolve requests |
| auditor | audit read |
| reviewer | report overload (with a reason) |
| citizen | request a different reviewer |

## Threat model

| Threat | Control |
| --- | --- |
| Profiling by sensitive attributes | allow-listed schema, forbidden-field refusal |
| Steering cases to or away from a reviewer | stable hashed tie-break, audit of proposals and overrides, skew report |
| Conflict of interest | hard constraint, cannot be overridden, citizen request path |
| Silent policy change | immutable versions, reasons, audit |
| Audit tampering | hash chain, `verifyAuditChain` |
| Overload or burnout | hard capacity limit, overload reports, flag when above soft share |
| Hostile or oversized input | list limits (5 000 cases, 1 000 reviewers), id and range checks |

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| No eligible reviewer | unassigned with reasons, supervisor review |
| Effort model error | declared effort used, counted in `meta.modelFailures` |
| Bad policy live | roll back |
| Everyone at the hard cap | cases wait as unassigned rather than overloading a person |

## Runbook

1. Register and activate a policy with a reason after reviewing proposals on synthetic and shadow data.
2. Supervisors run proposals, accept or override with reasons.
3. Watch the override rate, unassigned count, gini and skew list; roll back if they worsen.
4. Review citizen requests and overload reports; fix declared conflicts at the source.
5. Auditors export the audit log and verify the chain.

## Accessibility notes for a future interface

Explanations are text. A supervisor page should show the reasons and blockers in text, support keyboard operation for accept and override, and never rely on colour alone for overload.

## Limits, retention

Up to 5 000 cases and 1 000 reviewers per call; effort 0.5 to 20 points. State is in memory. Audit rows hold staff ids and case ids, no citizen identity; retain by the grievance system's schedule.

## Rollout and rollback

Merge is additive. Adopt by shadow-running proposals beside current manual assignment, comparing workload spread and override rate, then offering proposals to supervisors behind a flag. Turn the flag off to roll back; nothing is migrated.

## Not covered here

The supervisor and citizen interfaces, persistence, integration with the grievance case store, a trained effort model, measured fairness on real data, and legal or union review of workload rules.
