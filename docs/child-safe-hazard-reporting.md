# Child-safe public-space hazard reporting and escalation (#2815)

Engine: `src/services/childSafeHazardReportService.js`. Tests: `src/services/childSafeHazardReportService.test.js`.

A pure, dependency-free, in-memory library that lets ADULTS report hazards in public spaces (exposed wires, open drains, unsafe crossings, broken playground assets, damaged railings, missing signs, unlit approaches, glass and debris) and makes sure serious ones reach a person quickly. It adds no UI, storage or network code and changes no existing file.

## Scope and child-safety rules

- No child data: no field for a child's name, age, school, class, guardian or image. Such keys, and raw `photo`, `image`, `base64` data, exact `gps` and device identifiers, are rejected at any depth.
- Adult reporting: `reporterIsAdult: true` is required. It is a self-declaration; no age or identity is checked or stored. A child is told to ask a trusted adult or visit the counter.
- Evidence is metadata about a photo of the hazard (`kind: hazard_photo`, SHA-256, capture time, receipt time). The reporter must declare both `noPeopleVisible` and `noChildrenVisible`. A declaration is not a detector: every evidence item adds a flag `reviewer_must_confirm_no_people_in_photo` and carries `reviewerCheckedNoPeople: false` until a person checks. Raw images must be stored outside this module with EXIF location stripped.
- Safeguarding and emergencies: description text that mentions a child being harmed or at risk (`SAFEGUARDING_TERMS`) is NOT stored and the call fails with `safeguarding_redirect`. Text that describes an injury or emergency now (`EMERGENCY_TERMS`) is NOT stored and fails with `emergency_redirect`, with advice to contact emergency services first. Emergency wins when both apply. The word lists are an English-only safety net, not a classifier. The deployer must provide the safeguarding route and emergency numbers; none are invented here.

## Official sources

`sources` (`workflow`, `safeguarding`, `review`) ship as `unverified-placeholder` entries with `url: null` and `lastVerified: "2026-12-08"`. Department names, deadlines and the escalation ladder are configuration with placeholder defaults. No law, protocol name, helpline number or statistic is asserted.

## Workflow

States: `received, urgent_review, triage, confirmed, assigned, in_repair, inspection, resolved, not_actionable, review_requested, merged, closed`.

```
received -> urgent_review (system, critical) | triage (system or counter staff)
urgent_review -> confirmed (duty officer or supervisor) | not_actionable (supervisor only) | merged
triage -> confirmed | not_actionable (duty officer or supervisor) | merged
confirmed -> assigned -> in_repair (field crew) -> inspection (needs a work order)
inspection -> resolved (inspector or supervisor, never the repairer) | in_repair (failed inspection)
resolved -> closed | review_requested (reporter or counter staff)
not_actionable -> review_requested | closed
review_requested -> confirmed | closed (a different officer than the decider)
```

`TRANSITIONS` is exported. The `system` role can never reach `not_actionable`, `confirmed` or `resolved`.

## Severity and routing rules

`assessSeverity` is a deterministic point sum capped at 3: category base (exposed wires and open drains 3, unsafe crossing, playground asset and railing 2, sign, unlit approach and debris 1), plus 1 for a school approach or playground, 1 for wet conditions with wires, 1 for a high-traffic road at a crossing, 1 when two or more reports corroborate, and a reporter's "danger now" tick sets 3. Names: low, medium, high, critical. Each factor is listed with a confidence. Severity 3 opens an URGENT HUMAN REVIEW. Automation may raise severity but never lower it (`changeSeverity`); a person lowers it with a recorded reason, and lowering a critical report needs a supervisor. Every category is accepted; there is no rule that can refuse a report.

## Acknowledgement and escalation

Each report has an acknowledgement deadline by severity (critical 30 minutes by default). `acknowledge` (duty officer or supervisor) or a human `confirmed` transition satisfies it. `runEscalation(now)` moves every unacknowledged, overdue report one ladder step per `escalationStepMinutes` (duty officer, supervisor, department head, senior management by default), pages through an injectable `page` function and records each step. It is idempotent for a given time. A failing or absent pager never blocks a report: the page is recorded as not delivered and a `page_not_delivered_use_phone_tree` flag is added.

Pages carry reference, role, severity, category and due time only, no description or location.

## Interim protection and repair sign-off

`recordInterim` logs a cordon, warning sign, power isolation, closure or guard separately from the permanent repair. `interimOverdue` lists high and critical hazards with no recorded protection after `interimDueMinutes`. Sending a repair for inspection needs a work order reference; the inspection is signed off by someone other than the repairer. `repairOverdue` lists late repairs by hours late; nothing is ever closed automatically.

## Duplicates

Same category, open state, same or neighbouring cell (3 x 3, about 110 m cells), within 30 days: linked and flagged, merged only by a person. A merge can only raise the target's severity.

## Data model (schema version 1)

`id`, `ref` (`HAZ-XXXXXXXX`), `state`, `category`, `channel`, timestamps, `site {id, la, ln}` (a coarse cell, the exact point is discarded), `description`, `details {siteType, wetConditions, highTrafficRoad, immediateDangerNow}`, `reporter {adultDeclared, secretHash, language}`, `evidence[]`, `severity`, `ack`, `escalation {level, history[]}`, `interim[]`, `duplicates[]`, `flags[]`, `decisions[]`, `reviews[]`, `resolution`, `outbox[]`, `audit[]`.

## Reporter identity protection

Anonymous by default. The reporter receives a reference and a follow-up secret once; only a salted SHA-256 hash is kept. Status, review and correction need both. Every miss returns the same error and does the same comparison work. The salt (at least 16 characters) is supplied by the deployer. Notifications carry reference, state and language only.

## Human review, correction and non-digital routes

Not-actionable decisions explain how to ask for a review; review is by a different officer than the decider. Corrections are filed without a state change. `nonDigitalOptions()` (counter, phone, paper) is part of every status view. `applyOfflineBatch` supports counter-assisted and offline capture: client `opId` for idempotent re-send, `clientSeq` ordering, `capturedAt` kept as provenance, and each rejected operation reported with its code. Critical results in a batch return the safety advice.

## Hazard counts

`hazardSummary` counts open and resolved reports per coarse cell (about 1.1 km) and category with a confidence and explanation. Cells with fewer than 3 reports are hidden. It holds no report ids, reporters or times and carries a notice that it contains nothing about any child or person.

## Audit trail and roles

A SHA-256 hash chain covers every transition, page, acknowledgement, severity change, interim record, merge, correction and purge; `verifyAuditChain` finds edits and deletions. This is tamper evidence, not write-once storage. `view(id, role)` returns fixed fields per role; reporters see reference, state and category only. Enforcing who may call which function is the surrounding API layer's job; the engine enforces who may take each workflow step.

## Threat model

| Threat | Control |
| --- | --- |
| Child images or details collected | Forbidden keys, people-and-children declaration, metadata-only evidence, reviewer flag |
| Safeguarding or injury details typed into a hazard form | Not stored; redirect codes |
| Serious hazard sits unseen | Urgent review, acknowledgement deadline, escalation ladder, interim-protection watch |
| Automation hides or downgrades a hazard | Automation can only raise severity and cannot set aside or resolve |
| Reporter identification | Hashed secret, uniform errors, coarse cell, minimal notifications |
| Pager or notifier outage | Recorded, flagged, phone-tree fallback, report continues |

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Pager missing or down | Report continues; flagged for the phone tree |
| Notifier down | Outbox retries; after 5 attempts `gave_up_use_counter_or_phone` |
| Locale missing | English |
| Evidence problems | Flag for reviewer; report kept |
| Nobody acknowledges | Escalates up the ladder at each missed step |

## Status tracking and languages

`statusView(ref, secret, language)` returns short strings (headline up to 40 characters, next step up to 120), whether protection is in place, review availability, non-digital options and three citations. English and an ASCII pseudo-locale ship; `missingLocaleKeys` validates any added table. No real translation is included.

## Retention

`retentionDaysAfterClose` (365, placeholder). `purgeDue` clears description, evidence hashes, reporter data and review text on closed reports and keeps counts and the audit chain.

## Accessibility notes

Short plain status text, non-digital channels for every step, no photo or identity required. UI accessibility is not part of this module.

## Limits

In memory, single process; severity weights, deadlines and ladder are placeholders and not validated against real incident data; word lists are English only; a self-declared adult check is not verification.

## Rollout and rollback

Additive and unused by existing pages. Suggested rollout: counter-assisted reporting and the urgent-review desk first, with the safeguarding and emergency redirect text and routes agreed with the responsible teams before any public form. Rollback is turning the flag off; the engine holds no migration state.

## Not covered here

UI and mobile screens, real translations, persistence, the image store and reviewer workflow, a deployed pager and notifier, verified official-source references, the safeguarding and emergency routes themselves, and legal or policy review.
