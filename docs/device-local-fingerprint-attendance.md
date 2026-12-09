# Device-local fingerprint attendance adapter for civic help camps (#2763)

Module: `src/services/deviceLocalAttendanceAdapterService.js`
Tests: `src/services/deviceLocalAttendanceAdapterService.test.js`
Status: prototype adapter and rules engine, not wired into any page, device or API route. Last verified: 2026-12-08.

Related earlier work, kept separate on purpose: `attendanceEventService.js` and the attendance event contract record volunteer task check-ins; `biometricGovernanceRegistryService.js` (#2764) is a registry of biometric purposes and consents; `wardResidencyAttestationService.js` (#2761) attests ward membership. This module is the device-facing adapter for opt-in staff and volunteer attendance at a help camp. It does not change those modules. It reuses `sha256Hex`, `canonicalStringify` and the prototype `keyedDigest` helper only. A later change can register this use in the biometric governance registry and link records to task events.

## Purpose and limits

- Purpose: let authorised camp staff and volunteers mark check in and check out. Nothing else.
- Fingerprint templates are created, stored and matched only inside the protected device (secure element or OS keystore). The adapter has no field that can carry a template, minutiae or image; any such key is rejected (`biometric_data_rejected`) and every unknown field is rejected.
- The device sends a signed envelope with a local result (`verified`, `not_verified`, `unavailable`, `locked`). The engine records only camp, participant reference, event type, method, time and flags.
- Citizens and beneficiaries are excluded in code: `registerParticipant` accepts only `staff` and `volunteer`.
- Fingerprint is optional and can never be made mandatory: the engine refuses a `requireFingerprint` policy. PIN, card and supervisor-entered attendance have identical standing (`standing: 'full'`), and the attendance summary does not depend on the method.
- No automated penalty. A failed, unavailable or locked reader is never stored as absence. After repeated failures a human assist item is opened. Duplicates, orphan check-outs, clock skew and late sync are flagged for a supervisor; nothing is rejected silently and nothing is penalised by the engine.
- The device MAC is a nested keyed SHA-256 digest (HMAC-style) with synthetic shared secrets. A real deployment needs asymmetric device attestation, a vetted fingerprint SDK and sensor, and legal review. No real SDK, sensor, accuracy figure or law is claimed.
- No machine learning runs in this module. Matching happens in the device, so there is no model to evaluate here; `methodPerformance` gives a measured, aggregate comparison of methods so an unfair fingerprint burden is noticed.

## Data flow

1. The camp administrator opens a camp window and registers staff and volunteers (`openCamp`, `registerParticipant`).
2. A participant reads the notice (`CONSENT_NOTICE`) and grants or declines (`recordConsent`).
3. If granted, the device enrolls the person locally and reports only that enrollment happened (`reportEnrollment`). Without consent the engine refuses and orders deletion of any local template.
4. Each check in or out arrives as a signed envelope (`recordAttendance`) with a strictly increasing `deviceSeq` and an idempotency key.
5. A supervisor can enter attendance manually with a reason (`recordManual`); flagged records and assist items go to the review queue.
6. Withdrawal or erasure queues `delete_local_template` commands that the device fetches (`drainDeviceCommands`) and must acknowledge (`ackDeviceCommand`). Unacknowledged commands show as overdue (`pendingDeletions`).
7. A person can dispute a record or a missing entry (`fileDispute`); a different officer decides (`decideDispute`) and corrections are appended, never edited in place.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Camp and roster API | `openCamp`, `registerParticipant` | Role `camp_admin` |
| Consent API | `recordConsent` | Role `staff_member`, only for oneself |
| Device API | `reportEnrollment`, `recordAttendance`, `drainDeviceCommands`, `ackDeviceCommand` | Role `device`, MAC, sequence number, idempotency key |
| Manual alternative | `recordManual` | Role `supervisor`, reason required |
| Review queue | `listReviews`, `resolveReview` | Role `supervisor`, due dates, overdue flag |
| Disputes | `fileDispute`, `decideDispute` | Separation of duties |
| Reports | `attendanceSummary`, `methodPerformance`, `pendingDeletions` | Aggregates; no biometric data exists |
| Keys | `rotateKey`, `revokeKey` | Role `key_custodian` |
| Audit and retention | `readAudit`, `verifyAuditChain`, `purge`, `erase` | Hash chained; roles `auditor`, `retention_officer` |
| Notification text | `explainOutcome`, `drainNotifications` | Plain language, neutral templates |

## Threat model

| Threat | Mitigation in the module | Remaining |
| --- | --- | --- |
| Forged or edited envelope | Device MAC over the canonical payload, constant-time compare | Real asymmetric attestation |
| Replay or duplicated sync | Strictly increasing `deviceSeq`, idempotency key bound to a payload hash | none in scope |
| Fingerprint data sent to the server | Field whitelist and biometric key rejection | Network inspection, SDK review |
| Stolen or cloned device | Key rotation and revocation, device bound to its envelopes | Hardware security |
| Buddy punching or spoofing | Out of scope for a prototype; flags for duplicates and sequence anomalies go to a human | Real sensor liveness and policy |
| Coercion to use fingerprint | Optional by design, equal alternatives, no policy switch to require it, parity report | Workplace policy and training |
| Unfair burden on some people | `methodPerformance` compares verified rates and alerts above a gap | Real cohort review |
| Citizen data creep | Roster accepts only staff and volunteers; unknown fields rejected | Procedure |
| Orphaned local template after withdrawal | Deletion commands with acknowledgement and overdue list | Device tamper checks |
| Insider misuse | Roles, separation of duties on disputes, audit chain | Real identity and access management |
| Prototype pollution and injection | Strict id patterns, plain-object checks, field whitelist | none in scope |
| Personal data in logs | Members are logged by a one-way short digest; events hold ids, codes and counts only | Log pipeline review |

## Operational runbook

- Reader failure, locked reader or no consent: the person uses PIN, card or the supervisor. Nothing is recorded as absence. The supervisor uses `recordManual` if the device is offline.
- Device offline: the device queues envelopes with increasing `deviceSeq` and `offline: true`; late entries are flagged `late_sync` and very old ones `stale_offline_entry` for a supervisor to confirm.
- Lost device: `revokeKey`, then `rotateKey`; local templates on a lost device are protected by the device and are deleted when it is recovered or wiped.
- Withdrawal: confirm that the device acknowledged the deletion; follow up on overdue items in `pendingDeletions`.
- Reviews are due within 24 hours by default.
- Retention job: run `purge` daily. Erasure requests use `erase` by participant reference.

## Privacy, retention and access

- Stored: camp, opaque participant reference, category, consent record (decision, notice version, time), enrolled device ids, attendance records (time, method, flags), reviews and disputes (lengths only, not free text).
- No fingerprint data of any kind is stored or logged by this engine.
- Attendance records are kept 90 days (`recordRetentionDays`), resolved reviews and decided disputes 90 days, then purged. Audit events carry no participant reference.
- Role-based access: members see only their own summary; supervisors see roster summaries and queues; auditors see the log and aggregate reports.

## Accessibility and user-facing explanations

- Each reason has plain-language, non-accusatory text that names the equal alternatives and the correction path (`explainOutcome`).
- A future device UI should show the PIN, card and supervisor options next to the fingerprint option on every screen, with large touch targets, audio and visual prompts, and no time pressure. People who cannot use a fingerprint reader (for example worn fingerprints, injury, skin conditions or personal belief) must be able to choose another method without explaining why.

## Limits

- In-memory only: no persistence, no clustering, injected clock.
- The audit log is capped (`auditMaxEvents`); a deployment must ship events to an append-only store.
- This is not a payroll or disciplinary system. Any use of attendance records for pay or discipline needs its own human process and legal review.
- The module does not send messages; it queues neutral templates in an outbox.

## Rollout and rollback

1. Merge the module dark (done by this change). Nothing calls it.
2. Legal and data-protection review, notice text review, and approval of the purpose in the biometric governance registry (#2764).
3. Choose and review a device SDK that keeps templates local, and replace the prototype MAC with asymmetric attestation.
4. Pilot at one staffed camp with PIN, card and the supervisor route always on; watch `methodPerformance` and review times.
5. Rollback: turn off the fingerprint option on the device; the engine keeps working with the other methods. Remove the device integration and run `erase` and deletion commands for enrolled people.
