# Disability certificate and assistive-service referral navigator (#2812)

Module: `src/services/assistiveReferralNavigatorService.js`. Tests: `src/services/assistiveReferralNavigatorService.test.js`.

Status: a pure, in-process core with an injectable clock. It is not wired to any API, storage, notification channel or UI yet. It contains no real agency data. Pathways and facilities must be supplied by the owning department, each with an official https source, a citation, a locator and a last-verified date. Tests use clearly synthetic fixtures.

How it differs from existing modules: `udidJourneyNavigatorService.js` and `docs/disability-certificate-udid-guide.md` give static, jurisdiction-aware guidance for the UDID journey; the `issue24xx` services cover specific schemes; `serviceReferralGraphService.js` is a generic graph of services. This module adds a registry of referral pathways with accessible-facility facts, deterministic routing with explanations, and a referral case workflow with human review, appeal and status tracking. It imports only the audit hash helpers from `serviceReferralGraphService.js`.

## What it will not do

It does not diagnose, infer or grade a disability, accept images, medical reports or disability percentages, decide eligibility, or deny a service. Inputs containing keys such as `diagnosis`, `photo`, `scan`, `medical`, `report`, `percent`, `aadhaar`, `phone`, `email`, `name`, `address`, `dob` or `file`, or any long blob, are refused. Users declare a service need and, optionally, a functional access need (`mobility`, `vision`, `hearing`, `communication`) that is used only to order facilities and show which access features are verified.

## Official workflow and data model

Registry (validated, versioned): pathways (`id`, `serviceNeed`, `jurisdiction`, `title`, `agency`, `steps` each with a non-digital alternative, `requirements`, `sources`) and facilities (`id`, `name`, `jurisdiction`, served pathways, accessibility facts, `counterAssisted`, `homeVisit`). Each accessibility fact has a boolean, a `verifiedAt` date and a citation. A registry change needs a proposal by a `registry_editor` and a publish by a different `approver`.

Pathway verification: shown as verified only while at least one official source was verified within `sourceMaxAgeDays` (default 180). Otherwise the result carries a plain notice to confirm at a counter. Facility facts older than `facilityFactMaxAgeDays` (365) are shown as stale, missing facts as unknown.

Case: opaque `beneficiaryRef` (`ben_` plus 16 to 64 characters), pathway, channel (`online`, `phone`, `counter_assisted`, `offline_counter`), consent version, evidence metadata (requirement id and provenance: `citizen_presented`, `counter_sighted`, `agency_record`; never document content), timestamps, history, possible duplicate, readiness result, corrections, appeal.

Default workflow (configurable, validated by transition table):

```
draft -> submitted -> under_review -> routed -> completed
                         |  ^           
                         v  |           withdrawn is allowed from draft, submitted, needs_correction and routed
                   needs_correction     closed_no_pathway ends a case; one appeal is allowed
```

There is no "ineligible" or "rejected" state. `closed_no_pathway` means staff found no matching service, needs a note, and always offers an appeal and the counter route.

## Routing and explanations

`navigate` filters pathways by the declared need and ranks them by `confidence` = 0.5 (need matches) + up to 0.3 (jurisdiction: exact 0.3, national 0.15) + 0.2 (fresh official source). This is a rule-match score, not a probability and not an eligibility result. Each pathway lists reasons, the verification status, the steps and requirements, the citations, matching facilities with per-feature status (`verified`, `stale`, `unknown`, `not_available`) and the non-digital route. Ties break by id, so output is deterministic. An empty result says it is not a refusal.

## Validation, duplicates and review

- Readiness check: each requirement is `present`, `sighted_at_counter` or `missing`, with a ratio and an outcome (`ready_for_review` or `missing_items`). It only informs the reviewer, who decides.
- Duplicate detection: an open case for the same beneficiary and pathway, or another pathway for the same need within `duplicateWindowDays` (30), is flagged on the new case. Nothing is blocked.
- Review: a `reviewer` claims a case, can request a correction (stable reason code plus a note), route to a facility that serves the pathway, or close with no pathway. A `facility_coordinator` completes a routed case.
- Correction by the person: they can ask for a correction in short text (refused if it contains phone-like numbers or emails); a reviewer answers it.
- Appeal: one appeal on `closed_no_pathway`, decided by an `approver` who was not the reviewer, due in `appealResponseDays` (15). An overturned appeal returns the case to review.

## Offline, counter and failure modes

- Counter-assisted capture and `syncOfflineBatch` (max 100 items) accept an idempotency key per item, keep the captured time, flag items older than 30 days as stale and reject future times.
- If a linked system is marked down by an operator, cases are still accepted and the message says staff will process them by hand. Status tracking keeps working because it reads local state only.
- Manual fallback: staff take the request at a counter, record it later as `offline_counter`, and work the queue oldest first.

## Status tracking

`getStatus(caseRef, beneficiaryRef, lang)` needs both references. It returns a state label, the pathway and facility names, the source citations, the latest correction note, whether an appeal is available, a help line that always mentions the counter, and a `shortText` of at most 160 characters for SMS or a small screen. Labels come from `DEFAULT_LABELS.en` plus any table the department supplies in the constructor. An unreviewed translation is never invented here: a missing language falls back to English and says so (`fallbackUsed`). Translations must be written and reviewed by speakers of each language.

## Threat model

| Threat | Control |
| --- | --- |
| Inferring disability from images or records | such keys and blobs are refused; no model, no image input |
| Wrong or stale facility or pathway data | official source, locator and date required; freshness shown; two-person publish |
| Automated denial | no denial state; readiness and routing are advisory; a human closes; appeal with a different person |
| Exposure of complainant identity | opaque references; staff views, audit and notifications show only a 12-character hash; appeal and correction text refuse phone-like numbers and emails |
| Duplicate or replayed submissions | idempotency keys; duplicate flags |
| Insider misuse | role checks; assigned reviewer only; hash-chained audit |
| Audit tampering | `verifyAuditChain` finds the first broken record |
| Memory exhaustion | case cap, batch cap, field length caps |

## Privacy, retention and access

Only what is needed to route a case is held: opaque reference, pathway, consent version, evidence metadata and notes. Consent is required to create a case. Finished cases (`completed`, `closed_no_pathway`, `withdrawn`) are removed by `sweep` after `retentionDays` (180) unless an appeal is open. `eraseBeneficiary` removes every case for a reference and the idempotency keys. Role matrix: `counter_agent` creates and resubmits assisted cases and syncs offline batches; `reviewer` works the queue; `facility_coordinator` completes; `registry_editor` proposes; `approver` publishes and decides appeals; `operator` sets system status and sweeps; `privacy_officer` erases; `auditor` exports the audit.

## Accessibility notes for the later UI

Plain short sentences, stable codes for translation, a counter or phone route on every screen, no time limits shorter than assistive input needs, no information conveyed by colour alone, facility accessibility shown as text with its verification date, large touch targets and low-bandwidth operation. Screen-reader and device testing are not covered here.

## Limits

- In-memory state only; behaviour across processes and restarts is not covered.
- No real pathway, facility or translation data is included.
- The confidence value is a transparent rule score; there is no ML model, so no ML evaluation exists.
- Source freshness is only as good as the department's data entry.

## Rollout and rollback

Publish a registry with a small set of sourced pathways for one jurisdiction, run in shadow beside the manual process, compare reviewer decisions with the readiness check, then enable status tracking. Roll back by publishing the previous registry content as a new version, or by switching staff to the counter fallback.
