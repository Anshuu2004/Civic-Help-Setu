# Open civic map change proposals (#2823)

Engine: `src/services/mapChangeProposalService.js`. Tests: `src/services/mapChangeProposalService.test.js`.

Residents can propose corrections to public facility, road and service map data. The engine validates a proposal, attaches provenance, detects duplicates, adds an advisory risk assessment and routes the proposal through a multi-role human review with appeal, override, apply and rollback. It is a pure in-memory library. It has no storage, network access or UI; those are wired later (see "Not in this change").

## Architecture and data flow

```
resident --submit--> validate --> duplicate scan --> advisory risk --> in_review
                        |                                                 |
                  reject with codes                  reviewers: approve / reject / request_info
                                                                          |
   needs_info <--request_info--+--approve x N, >= 2 roles (+ senior if required)--> approved
        |                       \--reject--> rejected --appeal--> appealed --decideAppeal--> in_review | rejected
   respond -> in_review                                  approved --apply (admin)--> applied --rollback--> rolled_back
```

Every transition appends one entry to a hash-chained audit log. `apply` does not write map data itself. It returns a `{ before, after, provenance }` change record that the caller persists, and the registry keeps the `before` snapshot so `rollback` can restore it.

## Data model

Proposal (internal): `id` (`MCP-000001`), `kind` (`facility | road | service`), `action` (`add | move | update | remove`), `targetId`, `coordinates`, `attributes` (allow-listed per kind), `source { type, note, ref?, observedOn? }`, `state`, `submitterRef` (salted pseudonym), `duplicates[]`, `risk`, `approvals[]`, `decisions[]`, `appeal`, `configVersion`, timestamps.

Public view: everything above except `submitterRef`, `risk`, `duplicates`, approvals and decisions. Internal view (reviewer and above) adds risk, duplicates, approvals, decisions and appeal.

Provenance: `source.type` is one of `site_visit | official_notice | published_dataset | photo_reference | other`, with a mandatory note. Applied changes carry the source, the pseudonymous approver references and the configuration version.

## Rules (configuration `DEFAULT_CONFIG`, schema version 1)

| Rule | Default |
| --- | --- |
| Duplicate radius (facility / road / service) | 75 m / 40 m / 75 m |
| Name similarity threshold (token Jaccard) | 0.6 |
| Approvals needed | 2, from at least 2 distinct roles |
| Senior approval required | removals, and risk score >= 0.6 |
| Open proposals per submitter | 5 |
| Free-text length | 200 characters |
| Large move | more than 500 m |
| Appeal window | 14 days after the rejection |

Configuration is versioned (`x.y.z`), immutable once registered, validated on load and on change (approvals and roles can not be lowered below 2), and `rollbackConfig(version)` re-activates any earlier version. Each proposal records the version it was assessed under.

## Explainability, uncertainty and human control

- Duplicate matches list the ref, distance, name similarity, a score and plain-language reasons.
- The risk assessment lists each factor with its weight and reason, a band (`low | medium | high`), an `uncertainty` value that rises when evidence is thin, and `advisory: true`. It only decides how much review is required.
- The engine never approves, rejects, penalises or accuses. Only human roles move a proposal. An admin may override with a mandatory reason; overrides are audited.
- An optional scorer (a model or a heuristic) can be injected. Its signal is capped at `scorerBlendCap` (0.15), it receives a copy of the proposal, and an exception or invalid output falls back to the rule-only result with `fallback` set. No model or weights are shipped.

## Roles (least privilege)

| Capability | resident | reviewer | senior_reviewer | admin |
| --- | --- | --- | --- | --- |
| submit, respond, withdraw, appeal (own) | yes | yes | yes | yes |
| review, view internal | no | yes | yes | yes |
| decide appeal | no | no | yes | yes |
| export audit | no | no | yes | yes |
| override, apply, rollback, change config | no | no | no | yes |

Reviewers cannot review their own proposal or act twice in a round. An appeal must be decided by someone who did not handle the proposal.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Personal data pasted into free text | Email, phone-like and 12-digit id patterns are rejected without echoing the value. This is a pattern check, not a guarantee, so reviewers still check text. |
| Injection or prototype pollution through attributes | Strict allow-list, `__proto__`/`constructor` keys rejected, unknown top-level fields rejected, targets must match `^[A-Za-z0-9_-]{1,64}$`. |
| Hidden or bidirectional control characters | Stripped, whitespace collapsed. |
| Flooding | Open-proposal cap per pseudonymous submitter, idempotent `clientRequestId`. A deployment also needs network-level rate limiting, which this module does not provide. |
| Collusion by one person | Two distinct reviewers and two distinct roles; senior required for removals and high risk; self review blocked. |
| Biased scoring | The score uses proposal content and provenance only. Submitter, ward, language and account age are not inputs (tested). |
| Re-identification from exports | Public views and audit exports contain only salted pseudonyms and no notes. Raw actor ids are never stored. Pseudonyms are linkable within one salt, so rotate the salt on the retention schedule. |
| Audit tampering | Hash chain with `verifyAudit()`. The hash is FNV-1a 64, which catches edits and deletions but is not cryptographic. A deployment should store the chain head (`verifyAudit().head`) somewhere the application can not rewrite, and use a keyed hash. |
| Silent bad data in the map | Nothing is applied without approval; `apply` returns a diff; `rollback` restores the snapshot. |

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| Invalid input | `MapProposalError('validation_failed')` with field/code pairs, no state change. |
| Scorer throws or returns junk | Rule-only result, `risk.fallback` set. |
| Invalid configuration | `invalid_config`, the active configuration is unchanged. |
| Bad configuration shipped | `rollbackConfig(previousVersion)`. |
| Bad change applied | `rollback(id, reason)` restores the before-snapshot. |
| Audit chain broken | `verifyAudit()` returns the first broken sequence number; stop applying changes and restore from the anchored head. |

## Operational runbook

1. Daily: list `in_review` proposals older than the target response time (set by the deployment) and assign reviewers.
2. Before enabling a configuration: validate with `validateConfig`, run the test file, register the new version, then `setConfig`. If review volume or false-duplicate rates change unexpectedly, `rollbackConfig` to the previous version.
3. Weekly: run `exportAudit` as a senior reviewer, store the result and the `head` hash outside the application.
4. Incident (wrong data applied): `rollback`, record the reason, check `provenance.approvedBy`, then re-review the proposals from the same source.
5. Incident (personal data found): withdraw the proposal, remove the text from stores, rotate the pseudonym salt if linkage is a concern.

## Privacy, retention and purpose limitation

- Purpose: improving public map data. Contact details are not collected by this module.
- Minimised data: coordinates rounded to 6 decimals, short free text, pseudonymous submitter reference only.
- Suggested retention (to confirm with the project owner and local rules): rejected or withdrawn proposals purged after 90 days, applied proposals kept with provenance for as long as the feature exists, audit exports kept for one year.
- Residents can see their own proposal state in the public view and can withdraw or appeal it.

## Accessibility notes for the later interface

Not built here. Requirements for the screens that will use this engine: all state, risk band and duplicate warnings must be conveyed by text and not by colour alone; forms need labelled fields, error summaries that use the field/code pairs above, and keyboard-only operation; the map picker needs a typed coordinate fallback; status changes should be announced to assistive technology; plain-language strings should be translatable.

## Performance and limits

Duplicate detection is a linear scan with a latitude pre-filter. The test suite checks 5,000 features in well under 500 ms. Beyond tens of thousands of features, back the scan with the geo index from `geoShardedDiscoveryService`. The registry is in memory, single process and not safe for concurrent writers.

## Rollout and rollback

1. Ship the module unused (this change).
2. Add persistence behind the registry interface and a read-only reviewer queue.
3. Open submissions to a small group, with `requiredApprovals` unchanged.
4. Roll back by disabling the submit route; stored proposals and the audit log are untouched.

## Not in this change

Persistence, API routes, the resident and reviewer interface, deployed audit anchoring, a trained model, and legal or policy review of retention. The synthetic test fixtures are invented and do not describe real places or people.
