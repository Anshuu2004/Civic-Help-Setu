# Relief distribution duplicate-claim review with appeal safeguards (#2817)

Engine: `src/services/reliefDuplicateClaimReviewService.js`. Tests: `src/services/reliefDuplicateClaimReviewService.test.js`.

A pure, dependency-free, in-memory library that spots POSSIBLE duplicate relief claims from non-sensitive, program-issued references and routes them to people. It adds no UI, storage or network code and changes no existing file.

## The safeguard model in one paragraph

A flag never stops relief. Matching and eligibility rules can only clear a claim or send it to a person. While a claim is flagged, proposed, noticed or under appeal, `distributionDecision` stays `allowed: true` (provisional, with an in-person check at the counter). The only restrictive outcome is a hold, and a hold needs: a reviewer's reasoned proposal tied to a recorded duplicate match; a different senior reviewer's approval; a written notice with an appeal and non-digital route; a response window (72 hours by default) during which relief continues; no open correction; and then it starts by time only. A hold expires automatically after 14 days by default (fail open), the claimant can appeal at any point, and the appeal is decided by a third person who took no part in the hold.

## Non-sensitive references only

Matching keys are opaque references issued by the relief program: `claimantRef`, `householdRef`, plus `programId`, `eventId`, `reliefType` and a coarse `wardCell`. These fields (and others such as phone, bank account, IFSC, UPI, identity numbers, date of birth, address, caste, religion, biometrics, photos, GPS, device and IP) are rejected at any depth. A reference that is all digits and nine or more long is refused as a likely phone, bank or identity number. Evidence is only opaque references (`evidenceRefs`) to paper documents held elsewhere; no raw documents enter the module.

## Official sources and placeholders

`config.programs` is empty by default. A deployer configures, per program and event, the relief types, listed wards and the claim window from the official relief order. `sources` (`workflow`, `eligibility`, `appeal`) are `unverified-placeholder` entries with `url: null` and `lastVerified: "2026-12-08"`. No scheme, order, amount, law or statistic is asserted.

## Workflow

States: `submitted, cleared, review_pending, hold_proposed, hold_notice_sent, hold_effective, appeal_open, released, closed`.

```
submitted -> cleared (system, clean) | review_pending (system or counter staff)
review_pending -> cleared (reviewer, reason required) | hold_proposed (reviewer)
hold_proposed -> hold_notice_sent (a DIFFERENT senior reviewer) | cleared (senior reviewer)
hold_notice_sent -> hold_effective (system, only after the window and with no open correction)
                  | appeal_open (claimant or counter staff) | cleared (senior reviewer)
hold_effective -> released (system on expiry, or senior reviewer) | appeal_open
appeal_open -> released | hold_effective (appeal reviewer who took no part in the hold, reason if upheld)
cleared -> closed | review_pending (system or reviewer, for example after a tip)
released -> closed
```

`TRANSITIONS` is exported. Tests assert that the `system` role can never propose or approve a hold, and can start one only from `hold_notice_sent` after the window.

## Eligibility and routing

`evaluateEligibility` returns `eligible` or `needs_human_review` only, with a reason and source for each rule: program and event configured, relief type listed, ward listed (when the event restricts wards) and claim time inside the claim window (inclusive). There is no "ineligible" outcome.

## Duplicate detection

Within the same program, event and relief type, an open claim is a possible duplicate if it shares the household reference (`same_household`, weight 0.9) or the claimant reference under another household (`same_claimant_other_household`, 0.6). Each match records the rules, a confidence (the strongest rule weight) and a plain explanation. Matches are advice for a person; they never cause a hold by themselves. When a reviewer clears a flagged claim, the pair is remembered and is not flagged again. Offline camps that capture the same household twice are caught when their batches are applied.

## Provenance and timestamps

Each claim stores `requestedAt` (as given, never in the future), `createdAt` (received), the channel (`counter`, `field_camp`, `helpline`, `online`, `proxy`), the registry check result and every decision with a pseudonymous actor token. The audit chain records each step.

## Registry and failure handling

`lookupRegistry` is an optional injectable function. If it throws, the claim is flagged `registry_unavailable`, sent to a person, and distribution stays allowed. "Registry says unknown" is also a flag, not a refusal. A failing notifier retries and, after 5 attempts, marks the message `gave_up_use_counter_or_phone`; claims proceed regardless.

## Correction and appeal

- `fileCorrection` (claimant with reference and secret) explains, for example, a different family in the same building, with an optional opaque evidence reference; a reviewer resolves it. An open correction stops a hold from starting.
- `fileAppeal` is possible against a noticed or active hold. While it is open, distribution is allowed again (provisional). An appeal reviewer who proposed or approved the hold, in either role, is refused. Overturning releases at once. Upholding needs a reason and does not extend the original end date.
- The claimant needs only the reference and a follow-up secret (stored as a salted hash). Every wrong guess gives the same error.

## Third-party tips and complainant identity

`fileTip` records a pseudonymous token and a short note, adds a `third_party_tip` flag marked `countsAsEvidence: false`, and reopens a cleared claim for a human look. A tip never creates a hold. Tipster tokens and tip text appear in no view, notification or public status.

## Fairness monitoring

`fairnessReport` aggregates claims, flags, proposed and effective holds, appeals and overturned appeals per ward and channel, with groups under 5 hidden. A ward whose flag rate is more than twice the overall rate (with at least 20 claims by default) gets an advisory note to review matching and field practice; it is explicitly not a finding about any person. The overturn rate shows whether reviews are being reversed.

## Data model (schema version 1)

`id`, `ref` (`RDC-XXXXXXXX`), `state`, `programId`, `eventId`, `reliefType`, `wardCell`, `channel`, `claimantRef`, `householdRef`, `evidenceRefs[]`, `requestedAt`, `createdAt`, `eligibility`, `matches[]`, `flags[]`, `registry`, `hold {duplicateOf, proposedById, approvedById, noticeAt, windowEndsAt, effectiveAt, expiresAt}`, `decisions[]`, `corrections[]`, `appeals[]`, `tips[]`, `outbox[]`, `audit[]`. Role views (`view`) return fixed field lists; claimants see reference and state only; the claimant reference is visible to reviewers only.

## Audit, privacy and retention

SHA-256 hash chain per claim (`verifyAuditChain` finds edits and deletions); actor ids are stored as salted tokens. Notifications carry reference, state and language only. `purgeDue` removes references, secret hash, tip text and match detail from claims closed longer than `retentionDaysAfterClose` (365, placeholder) and keeps the audit chain.

## Threat model

| Threat | Control |
| --- | --- |
| Sensitive identifiers enter the system | Forbidden keys, digit-pattern checks on references and text |
| A flag or score blocks relief | Allowed-by-default distribution decision; no automated restriction; hold safeguards |
| Single reviewer abuse or error | Proposer and approver must differ; appeal decided by a third person; audit chain |
| A hold that never ends | Automatic expiry (fail open), no extension on appeal |
| Malicious tip | Tips cannot hold, tipster pseudonymous, human review |
| Bias in flagging | Per-ward and per-channel monitoring with advisory notes |
| Outage | Registry and notifier failures never block claims or distribution |

## Accessibility notes

Short plain status text, counter, helpline and field-camp routes at every step, no digital-only requirement, and relief stays available during review. UI accessibility is not part of this module.

## Limits

In memory, one process. Matching is exact on opaque references; it cannot find a duplicate that uses different references for the same family, which is a limit of using non-sensitive data. Windows, weights and holds periods are placeholders. Time is instants only. A claimant secret is as strong as the secret chosen.

## Rollout and rollback

Additive and unused by existing pages. Suggested rollout: shadow-run flags against manual review for one event, counter-only review desk, then holds enabled only after the notice, appeal and automatic expiry text have been agreed with the responsible office. Rollback is turning the flag off; the engine holds no migration state, and because distribution is allowed by default, switching it off cannot strand relief.

## Not covered here

UI and mobile screens, real translations (English and an ASCII pseudo-locale ship), persistence, the registry integration, notification delivery, verified official-source references and program rules, and legal or policy review.
