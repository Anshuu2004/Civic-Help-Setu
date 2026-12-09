# Public-works milestone evidence ledger with hash-linked inspection records (#2759)

Engine: `src/services/publicWorksInspectionLedgerService.js`. Tests: `src/services/publicWorksInspectionLedgerService.test.js`.

The engine is a pure, in-process library. It adds no page, API route, storage or network call. Callers inject the clock, the random source, the checkpoint key ring and an optional persistence sink, so every result is deterministic and testable. Wiring it to a UI, a database and a signing service is a follow-up (see "Not in this change").

## What exists already and how this fits

- `publicWorksMilestoneEvidenceService.js` and `publicWorksMilestoneEvidenceV2Service.js` are workflow state machines for a milestone tracker. They have no hash-linked history, no measurement model, no role separation between contractor and inspector, and no redaction. This module does not import or change them.
- `evidenceCustodyLedgerExtension.js` keeps a chain of custody for evidence bundles. This module keeps the record of a works project: milestones, inspections, measurements and decisions.
- `publicProcurementMilestoneMonitorService.js` and the budget dashboards present project information. They do not record inspections.
- Hashing reuses `sha256Hex` and `canonicalStringify` from `privacyIntegrityService.js`.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Policy and rules | `VALIDATORS`, `assessMilestone`, `DEFAULT_POLICY`, `POLICY_VERSION` | Strict allow-listed payloads, tolerance maths, advisory only |
| Ledger core | `WorksInspectionLedger.commit` | Idempotent, bounded, append-only, one hash chain per project |
| Verification | `verifyChain`, `verifyCheckpoint`, `verifyRevealedPayload` | Works on full and redacted exports |
| Key management | `createKeyRing` | Versioned keys with `active`, `retired`, `revoked` and validity windows, used to sign checkpoints |
| Review path | `correctEvent`, `raiseDispute`, `resolveDispute`, `decideMilestone` | Human decisions with reasons |
| Notifications | `pullNotifications`, `ackNotifications` | At-least-once outbox with template codes only |
| Operations log | `exportOps`, `verifyOps` | Hash-chained log of overrides, restricted reads, checkpoints and erasures |
| Persistence seam | `sink.append(event)` | If it throws or returns `false`, nothing is recorded and the call returns a retryable `STORE_UNAVAILABLE` |

## Data model

Event (one per ledger entry):

```
{ v: "mwl-1", projectId: "PW-...", seq, type, at, actorRole, actorRef, confidentiality,
  payloadDigest, prevHash, policyVersion, hash,   // the chained header
  payload, salt, erased }                          // the protected body
```

- `hash = sha256(canonical(header fields))`. The header holds `payloadDigest = sha256(salt | canonical(payload))`, never the payload. The first `prevHash` is `sha256("genesis|mwl-1|<projectId>")`, so events cannot be moved between projects.
- Because the hash covers the digest, a redacted export (payload and salt removed) still verifies, and an erased payload leaves the chain valid.
- `actorRef` is `a-<12 hex>` of a salted hash of the actor id. The ledger salt is part of the persisted state. Public exports show the role and the pseudonym, not the staff id.
- Event types: `PROJECT_OPENED`, `MILESTONE_DEFINED`, `PROGRESS_SUBMITTED`, `INSPECTION_RECORDED`, `MEASUREMENT_RECORDED`, `MILESTONE_DECISION`, `CORRECTION_RECORDED`, `DISPUTE_RAISED`, `DISPUTE_RESOLVED`, `PAYLOAD_ERASED`.
- Evidence is `{ sha256, label, mediaType, bytes }` only: a hash of a file kept elsewhere. No file content, URL, name, phone number or identifier number is accepted. Free text is limited to plain ASCII and screened for emails, long digit runs and words such as aadhaar, passport, biometric and fingerprint.
- Measurements carry `item`, `unit` (from a fixed list), `measured`, `design`, `tolerancePct`. The engine computes `deviationPct` and `withinTolerance`. A client cannot send these fields.
- The milestone, tolerance and item codes in tests are synthetic. A real deployment loads its own tender schedule.

## Rules

1. Append only. A correction is a new event with `targetSeq`, a coded reason and an explanation. The original stays and `effectivePayload` shows the corrected value. `timeline` points from the original to the correction.
2. Role separation:

| Role | May |
| --- | --- |
| project_authority | open projects, define milestones, decide milestones, correct any entry (flagged and logged as an override when not the author), raise and resolve concerns, publish checkpoints |
| contractor | submit progress, correct own entries, raise and withdraw own concerns |
| site_engineer | submit progress, record measurements, correct own entries |
| inspector | record inspections and measurements, correct own entries |
| auditor | raise and resolve concerns, publish checkpoints, read the operations log |
| records_admin | publish checkpoints, run retention, read the operations log |
| public | raise and withdraw own concerns, read public entries |

3. A decider who submitted progress, an inspection or a measurement for a milestone cannot decide it.
4. The engine never decides. `assessMilestone` returns `RECOMMEND_CERTIFY` or `REFER_FOR_REVIEW` with reason codes (progress below 100 percent, no inspection, failed or inaccessible inspection, missing required measurement, out of tolerance, dependency not certified, open concern). Certifying against the advice needs a written `overrideReason` of at least 15 characters, which is stored and logged. Returning work for rework needs no override. No payment, penalty or blacklisting is produced by this module.
5. A certification becomes `CERTIFIED_STALE` if later evidence or a correction touches the milestone, and dependants stop counting it as certified until it is decided again.
6. A concern can be raised by any stakeholder, including a member of the public, against any entry or decision. A person has at most 3 open concerns. A concern is resolved by someone who is neither the raiser nor the author of the entry. Only the raiser can withdraw. Open concerns block an advisory recommendation and protect the linked entries from erasure.
7. Confidentiality classes: `PUBLIC`, `RESTRICTED`, `CONFIDENTIAL`. Each type has a default and a caller can raise the class, never lower it. Restricted data is readable by project roles, confidential data only by authority, auditor and records admin. Restricted reads are recorded in the operations log. Hiding a payload does not hide that an entry exists: type, time, role and digest stay visible, so withholding is itself visible.

## Verification and checkpoints

- `verifyChain(events, { projectId, checkpoint })` detects an edited payload, an edited header, a reordered or deleted event, a gap, a wrong project, and (with a checkpoint) truncation and a rewritten prefix.
- `checkpoint` returns `{ count, headHash, merkleRoot, at, keyId, signature }` signed with the active key. Publish checkpoints somewhere the operator does not control (a notice board, a public repository, a notary or a ledger anchor). Without that, an operator who controls the whole store could rebuild the chain from the start.
- `verifyCheckpoint` fails closed for unknown, revoked and out-of-window keys.
- The reference signer is a keyed hash with the HMAC structure over the shared string SHA-256. It is symmetric and is not byte-compatible with RFC 2104. Production should use an asymmetric signer behind the same key-ring interface.

## Threat model

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Contractor edits or backdates an entry | Hash chain, monotonic timestamps, signed checkpoints | Whoever controls storage and checkpoints can rewrite everything. Publish checkpoints externally |
| Contractor records their own inspection | Role permissions and separation of duties | Collusion between two staff needs organisational controls and audits |
| Inspector and contractor collude on measurements | Open concerns by anyone, signed checkpoints, evidence hashes allow later re-checking of files | Hashes prove a file existed, not that it is true |
| Silent removal of a bad inspection | Gaps and truncation detected, concerns stay visible | Full removal before the first checkpoint is not detectable |
| Insider changes history through corrections | Corrections are public events with reason, author and override log | A correction can still be wrong. Disputes exist for that |
| Personal data leaks through notes or evidence labels | Allow-listed fields, ASCII only, screening, hashes only | Pattern screening cannot catch every leak, so free text is short |
| Retaliation against someone who raises a concern | Concern text is restricted by default, safety concerns can be confidential, public identities are pseudonymous | The operator that holds the salt can map references to ids. Control access to it |
| Spam of concerns | Per-person open limit, payload size limit, ledger size limit | Needs network rate limiting as well |
| Replay and duplicate entries on retry | Idempotency keys per actor with content check | The idempotency map is in memory and needs a store for multi-node use |
| Forged checkpoint | Signature, key status and window | A leaked signing secret allows forgery |
| Automated harm | The engine only advises. Every decision, correction and resolution is a human act with a reason | None |

## Data flow

```
contractor / engineer --> submitProgress ---\
inspector            --> inspection, measurement --> commit (validate, screen, idempotency, sink) --> chain
authority            --> decide (advisory + separation + override) -/                                   |
anyone               --> concern --> review --> resolution                                              v
chain --> public export (redacted by class) --> verifyChain          checkpoint (signed head + merkle root) --> published off-site
chain --> timeline text / paper sheet for readers and for the manual route
```

## Operational runbook

- Daily: pull and acknowledge the notification outbox. Check open concerns. Publish a checkpoint and post the head code where the operator cannot change it.
- Weekly: run `verifyChain` over a fresh export and compare against the last published checkpoint. Review every `OPERATOR_OVERRIDE` entry in the operations log.
- Persistence failure: the engine returns `STORE_UNAVAILABLE` with `retryable: true` and records nothing. Staff write the entry in the paper register with date and role, then enter it when the store is back. Retry with the same idempotency key.
- Signing unavailable: `checkpoint` returns `SIGNING_UNAVAILABLE`. Print `paperSheet` and file its head code with the project record. Publish a checkpoint when a key is active.
- Key rotation: add the new key as `active` with a start date, then mark the old key `retired` with an end date. Old checkpoints keep verifying inside the old window. Compromise: mark the key `revoked` and publish a new checkpoint under a new key.
- Suspected tampering: stop appending, keep the store as it is, compare to the last published checkpoint and the paper sheets, and escalate to the auditor.
- Project size limit: `LEDGER_FULL` means open a continuation ledger. Nothing is dropped.

## Retention and deletion

`applyRetention` (records admin) erases the payload and salt of `RESTRICTED` events older than 1095 days and `CONFIDENTIAL` events older than 365 days. These are configurable defaults, not legal advice. Public events are kept. Events tied to an open concern are kept. The header, digest and hash stay, so the chain verifies. An erasure event is appended with the count and a digest of the erased sequence numbers, and the purge is written to the operations log.

## Accessibility and user-facing text

Every failure carries a plain explanation and a next step. `timeline` returns one plain sentence per entry with a separate screen-reader string, so a page need not compose messages. Status must never rely on colour alone when this is shown in a page. Mobile layouts should show the entry number, date and plain sentence first. The manual route is the printed `paperSheet` and the works office register. Concerns can be raised by a member of the public without staff rights, and the paper route stays open.

## Limits

- Everything is in memory. Persistence, transactions and multi-node idempotency need a store behind the `sink` seam.
- The reference signer is symmetric.
- Screening is pattern based.
- No machine-learning model is used, so no model evaluation applies. If a model is added later (for example photo analysis), its output must remain advisory and evaluated on its own.
- The operations log grows with each restricted read. A real deployment needs rotation.

## Rollout and rollback

1. Ship dark: nothing imports the module.
2. Run in shadow for one pilot project next to the paper register and compare weekly.
3. Add a read-only public timeline page behind a flag.
4. Turn on writes for one office after a drill of the runbook above and external checkpoint publication.
5. Rollback: turn the flag off. Exported events and checkpoints stay verifiable offline and the paper register continues.

## Not in this change

A UI, an API route, persistence, a real signing service or HSM, external checkpoint publication, notification delivery, loading of real tender schedules, legal review of retention periods and disclosure rules, and a usability study of the mobile flow.
