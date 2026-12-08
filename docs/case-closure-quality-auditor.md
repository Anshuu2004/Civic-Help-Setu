# Civic case closure quality auditor (#2833)

Module: `src/services/caseClosureQualityAuditorService.js`. Tests: `src/services/caseClosureQualityAuditorService.test.js`.

The module checks whether a closure note addresses the original complaint, carries the evidence the closure standard requires and meets the response-time standard. It flags weak closures for a supervisor. It never reopens or closes a case, and every result says `advisory: true` and `autoActionTaken: false`.

It is a pure library with an in-memory review workflow. It adds no UI, storage or network call and changes no existing code. Wiring it to the case system and a supervisor screen is a follow-up.

## Architecture
1. `auditClosure(record)` is a pure function: record in, findings out. `safeAuditClosure` wraps it and turns malformed input into an `unable_to_assess` item for a person instead of throwing.
2. `createClosureReviewStore()` receives results from the `system` role, queues flagged ones, and runs decision, appeal and appeal resolution with role checks and a hash-chained audit trail.
3. `evaluateAuditor(labelled)` measures precision, recall and F1 against human labels.

### The checks (ruleset `2026.12.08-synthetic`)
| Code | Severity | Meaning |
| --- | --- | --- |
| `generic_note` | high | Note is a stock phrase ("closed", "resolved", ...). |
| `note_too_short` | medium | Fewer than 4 meaningful words. |
| `echoes_complaint` | high | Note mostly repeats the complaint and states no action. |
| `complaint_not_addressed` / `complaint_weakly_addressed` | high / medium | Term coverage of the complaint, with category lexicon credit, is below 0.12 / 0.25. |
| `no_action_stated` | high | A `resolved` closure with no action verb. |
| `missing_evidence` | high | A required evidence type is not attached. |
| `missing_reason`, `missing_reference`, `missing_referral_target` | high | Rejected, duplicate and referred closures need a reason, a case reference and a receiving department. |
| `late_closure` | low | Closed after the response standard. |
| `citizen_not_notified` | medium | The complainant was not told. |
| `personal_data_in_note` | medium | Phone, email or 12-digit id in the note; redacted in output. |

A closure is suggested for review when any finding is high or the score (100 minus penalties) is below 70. The NLP step is lexical: lowercase tokens, a light stemmer, stop-word removal, overlap with the complaint and a per-category lexicon. There is no learned model, so there are no weights to version or drift. Behaviour changes only by changing `RULESET_VERSION` and the standards.

The standards in `CLOSURE_STANDARDS` are SYNTHETIC examples that show the schema. They are not an official standard. A municipality must supply its own through `options.standards`.

## Data model
Input `record` (schema `closure-audit/1`): `caseId`, `complaintText`, `closureNote`, `openedAt`, `closedAt` (required); `category`, `ward`, `closedBy`, `closureType` (`resolved|rejected|duplicate|referred`), `evidence: [{ type }]`, `citizenNotified`, `referenceCaseId`, `referredTo` (optional).

Evidence is a list of type names only. No file, image or document is read or stored.

Result: `schemaVersion`, `rulesetVersion`, `caseId`, `ward`, `closedBy`, `verdict` (`no_issue_found|needs_supervisor_review|unable_to_assess`), `score`, `confidence` (`high|medium|low|none`), `findings[]`, `signals`, `explanation`, `noteExcerpt` (redacted, 160 chars), `limitations`.

Review item: `id`, `caseId`, `ward`, `closedBy`, `verdict`, `score`, `findingCodes`, `explanation`, `status` (`open|decided|appealed|appeal_resolved`), `decision`, `appeal`. The complaint text and note text are not stored in review items.

## Roles and separation of duties
| Role | Can |
| --- | --- |
| `system` | ingest audit results only |
| `agent` | see items for their own closures, appeal a decision on them |
| `supervisor` | see and decide items in their wards; cannot decide their own closure |
| `citizen` | appeal a decision on a case they filed |
| `admin` | see all, resolve appeals, export audit history, purge |

An appeal can only be resolved by a person who did not make the original decision. Denied attempts are written to the audit trail.

## Human oversight, correction and appeal
Supervisor decisions are `confirm_incomplete`, `dismiss_flag` or `recommend_reopen`, each with a written rationale of at least 10 characters. `recommend_reopen` is a recommendation recorded for the case system and a person to act on. The closing agent or the complainant can appeal a confirmed or reopen-recommended decision; a second reviewer upholds or overturns it. Plain-language `explanation` text lists each finding so the person affected can see why a closure was flagged.

## Threat model
- **Gaming the checks.** Keyword stuffing, copying the complaint and hidden instructions in the note ("ignore previous instructions") are handled by deterministic rules; the note is data and is never interpreted as a command. Tests cover each.
- **Over-reach.** No code path closes or reopens a case. Store methods change only the review item.
- **Privacy.** Phone, email and id-number patterns are redacted from excerpts, rationales and appeal text. Exports contain event types, ids and finding codes, not free text.
- **Privilege misuse.** Role and ward checks on every call; own-closure and own-decision checks; all denials audited.
- **Tampering.** Audit events are chained with a digest of the previous event. `verifyChain()` detects edits. The digest is a non-cryptographic checksum (tamper-evident in-process); a deployment that needs stronger guarantees should store the chain in append-only storage and sign it.
- **Resource abuse.** Note and complaint text are capped at 5000 characters; the result reports `truncated` and lowers confidence.

## Failure and fallback
| Situation | Behaviour |
| --- | --- |
| Malformed record | `unable_to_assess`, routed to a person. |
| Unknown category | generic standard, confidence `low`. |
| Ruleset problem found later | set `options.reviewThreshold` higher or stop calling the module; nothing depends on it. |

## Retention and deletion
`purgeExpired` (admin) deletes decided or appeal-resolved review items older than `retentionDays` (default 365). The audit trail keeps only the count removed. Retention periods are policy decisions for the operator.

## Accessibility
The module returns plain strings and codes only. A UI built on it should show verdicts as text, not colour alone, keep `explanation` in the page for screen readers, and provide the appeal route as a normal form. No UI is part of this change.

## Evaluation
`evaluateAuditor` is exercised on a small hand-labelled SYNTHETIC set in the tests (precision and recall 1.0 on 8 items). That number says the rules behave as written on the fixtures; it is not a measure of accuracy on real closures. Before use, run it on a municipality's own labelled sample.

## Limits
It cannot verify that work was done, read images, understand other languages or detect a note that is fluent but false. Low confidence and a low score are prompts for a person, not findings of fault against an officer.

## Operational runbook
1. Ingest: a scheduled job calls `safeAuditClosure` on newly closed cases and `ingest` with a `system` actor.
2. Watch: the share of closures flagged, the share of flags dismissed by supervisors and the appeal overturn rate. A high dismissed or overturned rate means the standards are too strict; retune the standards and bump `RULESET_VERSION`.
3. Incident (many wrong flags): stop the job. No case state was changed by the module, so there is nothing to undo; dismiss the open items in bulk with a rationale.
4. Rollback: revert the standards file and ruleset version; items keep the version that produced them.

## Rollout
The module is additive and unused by existing pages. Roll out in shadow mode (flag, do not notify), compare with supervisor judgement, then show the queue to supervisors behind a flag.

## Not covered here
Case system integration, persistent storage, signed append-only audit storage, supervisor and appeal UI, a learned language model, multilingual support and any legal review of the review and appeal procedure.
