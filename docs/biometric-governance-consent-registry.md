# Biometric data governance and consent registry (#2764)

Module: `src/services/biometricGovernanceRegistryService.js`. Tests: `src/services/biometricGovernanceRegistryService.test.js`.

A pure, dependency-free core with an injectable clock. It has no UI, storage, network or biometric capture. It is the policy layer that must say yes before any future biometric proposal is used. It holds governance records only, never biometric data. The hash chain helpers are reused from `serviceReferralGraphService.js` (#2831) without changing it.

## Relation to existing code

`BiometricExceptionLoggerCard` (NFSA ration) records that a fingerprint failed and routes the person to a fallback. `passkeyStepUpAuthService.js` and the abuse control plane handle sign-in and traffic. `consentReceiptService.js` and `fineGrainedConsentPolicyEngine.js` handle general consent. None of them governs a biometric proposal, so this module adds that and changes none of them. Wiring it in is a follow-up.

## Data model (schema version 1)

Proposal design (all fields are codes or short ASCII text, no free-form blobs):

| Field | Rule |
| --- | --- |
| `purpose` | must be in the operator list `allowedPurposes` (placeholders in the default config; the department sets the real list) |
| `modality` | `face`, `fingerprint`, `iris`, `voice` |
| `storageForm` | `on_device_template` or `salted_template_hash`. Raw images or recordings are not a valid form |
| `retentionDays` | integer, 1 to `maxRetentionDays` (default 180, an operator setting) |
| `deletionMethod` | `crypto_erase`, `overwrite`, `vendor_certified_deletion` |
| `consentVersion` | `v1`, `v1.2`, ... A consent is valid only for this exact version |
| `alternativePath`, `manualFallback`, `grievanceChannel`, `vendorRef` | required codes |
| `humanReviewOfNonMatch` | must be `true` |
| `accessRoles` | 1 to 5 role codes allowed to use the proposal |
| `designFlags` | `publicSearch`, `centralRawRepository`, `onChain`, `automatedDenial` must each be explicitly `false` |

Proposal states: `draft`, `submitted`, `approved` (with `approvedUntil`), `rejected`, `suspended`, `retired`.

Consent: `{ id, proposalId, subjectHash, consentVersion, purpose, channel (self | counter_assisted), grantedAt, retainUntil, withdrawnAt, history }`. The subject is an opaque reference `subj_<16-64 lowercase letters or digits>` supplied by the caller. The registry keeps only a 12-character hash of it. Names, numbers, emails and phone numbers do not match the format and are refused.

## Rules enforced

1. **Hard prohibitions.** A proposal with public biometric search, a central raw biometric repository, on-chain personal data or automated denial/penalty is refused with `prohibited_design:<reason>`. No role can override this. A missing flag counts as not declared false and is refused.
2. **Payload refusal.** Any key that looks like biometric or identity material (`template`, `image`, `fingerprint`, `embedding`, `aadhaar`, `phone`, `email`, `name`, ...) or any blob-like string is refused anywhere in a proposal, so the registry cannot become a biometric store by accident.
3. **Review chain.** Vendor, privacy and security reviews by three different people, none of them the proposer, each with an evidence reference. A final approver who is none of the above decides, with a reason, for at most `maxApprovalDays` (default 365). A failed review blocks approval until another reviewer redoes it.
4. **Consent.** Recorded only for an active proposal, the exact consent version and purpose, after the explanation was shown and the non-biometric alternative was offered. Re-consent keeps the history. Idempotency keys make retries safe.
5. **Default-deny use.** `authorizeUse` returns `allowed: true` only when the proposal is approved and unexpired, the purpose and role match, a live consent of the current version exists, retention has not expired, the alternative was offered, the vendor is healthy and the kill switch is off. Every failing reason is returned. A refusal never denies the underlying service: it returns `service: 'not_denied'`, the alternative path and the manual fallback.
6. **Advisory outcomes.** `recordMatchOutcome` maps `match` to `staff_may_continue`. `no_match` and `error` map to `human_review_and_manual_fallback` with `denial: false`. There is no code path from an outcome to a denial. `outcomeStats` shows how often a person had to step in.
7. **Retention and deletion.** Withdrawal or a deletion request schedules a deletion due in `withdrawalDeletionDays` (default 7). `sweepRetention` schedules deletion for consents past `retainUntil` and lists overdue deletions. `completeDeletion` needs an evidence reference, is idempotent and records whether it was late. The registry does not delete data itself; the operator does and records the evidence.
8. **Grievance and appeal.** Any subject can file (`wrongly_rejected`, `wrong_data`, `consent_issue`, `deletion_delay`, `other`), due in `grievanceResponseDays` (default 15). Handlers record `upheld`, `rejected` or `corrected` with an explanation. The subject can appeal once, due in `appealResponseDays` (default 30), and a different person must decide the appeal.
9. **Kill switch.** An operator can stop all use immediately with a reason. Only an approver can release it. Both are audited.
10. **Roles.**

| Role | Allowed |
| --- | --- |
| proposer | propose, submit |
| vendor_assessor / privacy_officer / security_reviewer | the matching review; privacy officer also handles grievances |
| approver | decide, suspend, resume, retire, handle grievances, release kill switch |
| operator | authorise use, record outcomes, complete deletions, sweep, engage kill switch |
| auditor | export audit |

## Audit

Every state change and every use decision appends a hash-chained event: `seq`, time, a 12-character actor hash, role, a small data object and the previous hash. `verifyAuditChain` finds the first broken event. Events never hold the subject reference or actor ids. The chain is tamper evidence inside one process; a deployment must also ship events to append-only storage.

## Threat model

| Threat | Control |
| --- | --- |
| Scope creep to a central biometric database or public search | Prohibited flags, payload refusal, `storageForm` limited to templates held on the device or salted hashes |
| Use without consent, or after withdrawal or a policy change | Consent version and purpose pinned; `authorizeUse` checks the live consent every time |
| One insider approving their own proposal | Distinct proposer, three reviewers and an approver |
| Silent override of a refusal | There is no override of default-deny; the only override is a stop (kill switch) |
| Biometric failure locking someone out of a service | Outcomes are advisory; fallback and alternative are always returned |
| Replay or double submission | Idempotency keys; deletion and withdrawal are idempotent |
| Identifier leakage through logs | Hash-only subject and actor references in records and audit |
| Audit tampering | Hash chain, with external append-only storage required in deployment |
| Unbounded growth | `maxRecords` cap returns `registry_full` |

## Data flow

Proposer submits design (codes only) -> three reviews -> approver decides -> subject sees the explanation (`explanation()`), is offered the alternative, and consents -> counter staff call `authorizeUse` before any capture -> the vendor or on-device check runs outside this module -> staff record the outcome -> deletion is scheduled on withdrawal, request or expiry and confirmed with an evidence reference. No biometric byte crosses this module.

## Failure modes and fallback

- Vendor down or slow: the caller passes `vendorHealthy: false`; the answer is a refusal with the manual fallback. The service continues without biometrics.
- Clock problems: all checks use the injected clock; an approval or consent in the future of a skewed clock is not special-cased, so deployments should use a trusted time source.
- Registry unavailable: the caller must treat "no answer" as "not allowed" and use the manual fallback. Documented here because this module is in-process only.
- Duplicate calls: safe with idempotency keys.

## Operational runbook

1. Incident (vendor breach, wrong matches, complaint wave): operator engages the kill switch with a reason; staff use the manual fallback.
2. Privacy officer reviews the audit export and `outcomeStats`. An approver may suspend the proposal.
3. Resolve, then an approver releases the kill switch or retires the proposal. Retiring does not delete data: the operator runs the deletion list (`listOpenDeletions`) and records evidence.
4. Weekly: run `sweepRetention`, clear overdue deletions, export the audit to append-only storage.

## Accessibility and user-facing wording

`explanation()` returns six short plain-language lines (why, what, how long, you can say no and the alternative, a computer never decides alone, withdraw/complain/appeal). Translation and screen-reader testing belong to the UI that will show them, which is not part of this change. The non-biometric alternative is a required field, so no proposal can exist without one.

## Retention

Records here are governance records: proposals, reviews, consent receipts (hashed subject), deletion and grievance records, audit. The in-memory form has no retention; a deployment must set one for consent and grievance records (suggestion: keep them for the longer of the grievance and appeal windows after the last event, then delete or aggregate) and decide it with legal review.

## Limits and what is not done

- No UI, API route, database, queue or notifications are included; this is the rules core that they will call.
- No biometric matching, vendor integration or model exists here, so no ML evaluation applies.
- The default purpose list and day limits are placeholders, not legal advice. Statutory references (for example the data protection law) are not asserted; the owning department and legal reviewer must supply them.
- Not an accessibility-tested user interface.

## Rollout and rollback

Roll out behind a flag, first as a read-only shadow that logs what `authorizeUse` would have said. Roll back by turning the flag off: because the module is default-deny and holds no biometric data, switching it off means biometric features are simply not available, and the manual fallback is used.
