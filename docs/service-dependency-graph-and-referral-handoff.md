# Cross-department service dependency graph and referral handoff (#2831)

Module: `src/services/serviceReferralGraphService.js`. Tests: `src/services/serviceReferralGraphService.test.js`.

A pure, dependency-free core with an injectable clock. It has no UI, storage or network. The graph is held in memory as plain JSON so a later change can load it from, and save it to, a real store.

## Relation to existing code

`src/services/dependencyGraphEngine.js` (continuity planner, #780) analyses infrastructure dependencies. `consentBasedInterdepartmentalReferralTrackerService.js` and `crossDepartmentHandoffReceiptService.js` track individual handoffs. This module does not change them. It adds the missing piece: a versioned, reviewed graph of services, owners, documents and referral links, with cycle and broken-link detection, and case-level referral checks that can use that graph. Wiring it to those services and to the real service catalogue is a follow-up.

## Data model (schema version 1)

Graph: `{ version, publishedAt, nodes, edges }`. Version 0 is empty; every published version is immutable.

Node: `id` (`[a-z][a-z0-9_.-]{1,63}`), `kind` (`service`, `department`, `document`), `label` (sanitised, 100 characters), `status` (`active`, `retired`), `entry` (a service that citizens reach directly), `source` (`{ kind, ref }` where kind is `official_notice`, `department_confirmation` or `staff_entry`), `verifiedAt`.

Edge: `id` = `type:from>to`, `type`, `from`, `to`, `source`, `verifiedAt`. Types and shapes:

| Type | From | To |
| --- | --- | --- |
| `owned_by` | service | department |
| `requires_document` | service | document |
| `referral` | service | service (optional `condition` code, `consentRequired`, default true) |
| `prerequisite` | service | service |

Change operations: `add_node`, `update_node` (kind and id cannot change), `retire_node`, `add_edge`, `remove_edge`. Nodes are retired, not deleted, so history stays explainable.

## Validation

Errors block publishing: `dangling_edge`, `wrong_edge_kinds`, `service_without_owner`, `service_with_multiple_owners`, `self_referral`, `self_prerequisite`, `referral_cycle`, `prerequisite_cycle` (strongly connected components, iterative Tarjan, so deep graphs do not overflow the stack; the detail lists the members), `link_to_retired` (an active service pointing at a retired one).

Warnings do not block: `missing_source`, `stale_verification` (older than `staleDays`, default 180, an operator setting), `orphan_document`, `unreachable_service` (not an entry point and nobody refers to it), `deep_referral_chain` (longer than `maxDepth`). Output is sorted, so the same graph gives the same report.

## Reviewed change flow

1. An editor proposes a change set. The reply shows the validation result and a diff against the current version.
2. An approver, who must be a different person, publishes it with a reason. A draft with errors, a missing reason or a stale base (another version was published meanwhile) is refused.
3. Approvers can reject a draft with a reason, and can roll back: an older version is validated again and published as a new version, so the log never loses a step.
4. `diffGraphs` and `impactOf` (every service that reaches a node, useful before retiring it) support the review.

## Queries and handoff

- `findReferralPath`: shortest referral chain within `maxHops`, skipping retired services.
- `planHandoff`: for a target service, the owning department, required documents, which of them the citizen does not hold yet, and prerequisites. The result is marked advisory.
- Case level (`startReferral`): needs a direct referral link in the published graph, citizen consent when the link requires it, and the consented document types must be a subset of what the target needs (no over-sharing). The case may not return to a service it already passed through (`circular_referral`), even if the graph changes later, and may take at most `maxHops` referrals; beyond that the answer is `too_many_hops` with `escalate: manual_triage`. A suggested referral is `proposed` until a different caseworker confirms it. Case references are stored only as a short hash.

## Roles

| Role | Allowed |
| --- | --- |
| editor | propose drafts, view drafts, resolve issues |
| approver | publish, reject, roll back, view drafts, resolve issues, purge referral records |
| caseworker | start and confirm referrals, view the graph |
| auditor | export audit, view the graph and drafts |
| public | view the published graph, report an issue |

## Correction route

`reportIssue` lets anyone flag a node or link (`broken_link`, `wrong_department`, `wrong_document`, `service_closed`, `unclear`, `other`) without free text. Editors close it as `fixed` or `not_a_problem` with a reason. The published graph carries `publishedAt`, so a page can show "as of" the date of the version.

## Audit

SHA-256 hash chain with sequence numbers. It records drafts, publishes, rejections, rollbacks, referral proposals, loop and hop blocks, confirmations, issues, purges, exports and denials. Events carry ids, counts and codes, no free text, case references or actor ids (actors are a short hash).

## Threat model

| Threat | Control |
| --- | --- |
| One person quietly rewires referrals | maker-checker, validation gate, audit |
| A bad import creates a referral loop | cycle errors block publishing; case-level visited list also blocks loops |
| Dead ends after a service closes | `link_to_retired` error, `impactOf` before retiring |
| Over-sharing documents on handoff | consent must be a subset of the target's required documents |
| Stale or invented data | source and verification date per item; staleness warnings; no data is bundled |
| Markup or oversized input | sanitised labels, id patterns, size limits |
| Prototype keys as ids, ops or roles | own-property lookups only |
| Audit tampering | hash chain; anchor the head outside this module |

Not covered: authentication, storage, transport, and who is allowed to be an editor or approver in a real department.

## Privacy and retention

The graph holds no personal data. Referral records hold a hashed case key, service ids, the consented document types and timestamps. `purgeReferrals` removes records older than `referralRetentionDays` (default 90, a placeholder) and forgets the case history.

## Accessibility

There is no UI. Error codes are stable strings, and the issue and handoff results are plain data so a page can render them as text. A page must give the handoff plan as an ordered list ("take these documents to this department") and never rely on a graph picture alone; a table or list alternative is required.

## Operational runbook

- Metrics: published, rejected drafts, referrals, blocked loops, denials, issues. Alert on blocked loops (a data problem), a growing open-issue queue and any failed `verifyAudit`.
- Bad version live: `rollback` to the last good version with a reason, then fix forward through a draft.
- Closing a service: `impactOf` first, propose retirements and re-pointed referrals in one draft so validation passes.
- Rollout: load the graph for one department as a draft, review warnings with that department, publish, run in shadow beside the current directory, then widen. Rollback is removing the call sites; the module owns no storage.

## Limits

In memory only; one process. Real department data, owners and referral rules must come from the departments with a source reference, and none is included here (tests use synthetic names). Defaults are placeholders. No model or analytics component is included, so there is no model evaluation. Outputs are advisory and a caseworker confirms every referral.
