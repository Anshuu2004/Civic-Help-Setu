# Civic workflow event bus with replayable audit and idempotent handlers (#2829)

Module: `src/services/workflowEventBusService.js`. Tests: `src/services/workflowEventBusService.test.js`.

A pure, in-memory core with an injectable clock for the complaint, assignment, inspection and closure events of a civic case. It has no UI, network, timer or storage. A deployment supplies durable storage and a scheduler that calls `dispatch`.

## How this relates to existing code

`src/services/civicDomainEventBusService.js` and `docs/civic-domain-event-bus-and-transactional-outbox.md` already describe a process-local outbox prototype driven by the contract registry. This module does not change or replace it. It is a separate, self-contained core that adds: a schema registry with compatibility rules, a per-case lifecycle and sequence check, a consumer idempotency ledger, deterministic backoff, a human-resolved dead-letter queue, operator replay with limits, and a hash-chained audit. Merging the two designs, if wanted, is a follow-up.

## Event envelope

```
{ type, version, caseId, seq, idempotencyKey, occurredAt, payload }
```

Types and the lifecycle each must follow (`LIFECYCLE`):

| Type | Allowed immediately after |
| --- | --- |
| `complaint.filed` | nothing (first event of a case) |
| `complaint.assigned` | filed, assigned (reassign), inspection scheduled, inspection completed |
| `inspection.scheduled` | assigned, inspection completed |
| `inspection.completed` | inspection scheduled |
| `complaint.closed` | assigned, inspection completed |

Nothing may follow `complaint.closed`. `seq` starts at 1 per case and must be exactly the previous value plus one. A producer retry with the same idempotency key and the same body returns the original event id (`duplicate: true`); the same key with a different body is `idempotency_conflict`.

## Schema registry

- Field types: `id`, `enum`, `int`, `bool`, `timestamp`. There is deliberately no free-text type, so payloads hold ids and codes only. `id` values are rejected if they look like an email or phone number.
- Unknown payload fields are rejected.
- Version `n+1` of a type must keep every required field of version `n` with the same type, and may not add a required field (`breaking_change`). Versions are consecutive (`version_gap`).
- Producers may only publish the active version. `setActiveVersion` (admin, with a reason) moves it up or back, which is the rollback path for a bad schema rollout.
- Consumers declare supported versions per type. An older event is upcast step by step through registered upcasters. If that is not possible, or a handler-side upcaster throws, the delivery goes to the DLQ as `unsupported_version`.
- The built-in schemas are synthetic examples. Real field lists need review by the departments that own them.

## Delivery semantics

- Delivery is at most once per (consumer, event) in normal dispatch, tracked by a ledger. Handlers still receive `ctx.idempotencyKey` (`consumer:eventId`) so their own side effects can be made idempotent, because a crash between a handler succeeding and the ledger being saved would cause a repeat in a durable deployment.
- Events are dispatched ordered by case then `seq`. If an event is waiting for a retry, later events of the same case wait for the same consumer. Other cases and other consumers continue.
- A dead-lettered event does not block later events of its case. Handlers must tolerate that, or the operator should resolve the DLQ item first.
- Retry delay is `min(cap, base * 2^(attempt-1))` plus a jitter derived from a hash of consumer, event and attempt. It is deterministic, so tests and incident replays are repeatable.
- After `maxAttempts` the delivery is dead-lettered.
- Handlers receive a frozen deep copy, so they cannot change the stored event.
- Handlers have no timeout here, because the module has no timers. A handler that never returns would stall `dispatch`; the real transport must wrap handlers with a timeout.

## Replay and DLQ (human oversight)

- `replay` needs an operator, a reason, a known consumer and case, and at most `maxReplayEvents` events. `dryRun` lists what would be sent. During replay `ctx.replay` is true so handlers can skip external side effects such as notifications.
- DLQ items are resolved by an operator: `requeue` (limited by `maxRequeues`) or `discard`, each with a recorded reason. Auditors can read the DLQ.
- `pause` is a kill switch for dispatch. Publishing continues and the lag metric grows.

## Roles

| Role | Allowed |
| --- | --- |
| producer | publish |
| operator | dispatch, replay, resolve DLQ, pause, view DLQ and metrics |
| auditor | export audit, view DLQ and metrics |
| admin | register schemas and upcasters, set active version, subscribe consumers, purge, delete case |

Roles are separate on purpose: whoever publishes cannot replay or resolve, and the person who reads the audit cannot change anything. Denials are counted and audited. Authentication is out of scope; the caller supplies the actor.

## Audit

SHA-256 hash chain over canonical JSON, with sequence numbers. Events: schema registered, active version set, event published, duplicate, rejected, delivery ok, retry scheduled, dead-lettered, replay started and finished, DLQ resolved, pause and resume, purge, case deleted, audit exported, access denied. Audit data holds ids, types, counts and error codes. It never holds payload values or reasons typed by operators (reasons are stored on the DLQ item, not in the audit event).

## Threat model

| Threat | Control |
| --- | --- |
| Forged or malformed events | strict schema, unknown fields rejected, id and enum checks, lifecycle and sequence checks |
| Personal data in events | no free text, PII-shaped ids rejected, audit never carries payloads |
| Replay storms or duplicate side effects | consumer ledger, `ctx.replay`, replay size limit, operator role and reason |
| Poison event blocks a consumer | bounded retries then DLQ; DLQ does not block the case |
| Schema change breaks consumers | compatibility rules, active version gate, upcasters, rollback |
| Audit tampering | hash chain with sequence numbers; verification reports the first broken sequence |
| Privilege confusion | role matrix with own-property lookups; unknown roles denied |
| Memory exhaustion | `maxRetainedEvents` backpressure, per-call dispatch cap |
| Reuse of an idempotency key with new content | `idempotency_conflict` |

Not covered: authentication, transport security, durable storage, cross-process locking, and protection against someone replacing the whole in-memory chain (anchor the head elsewhere).

## Privacy and retention

Payloads hold only ids, codes and enums. `purge` redacts payloads older than `payloadRetentionDays` (default 180, an operator setting, not legal advice); a redacted event cannot be replayed or requeued. `deleteCase` redacts a case, stops delivery, rejects further events for it and keeps a `case_deleted` audit event. No personal data or documents belong on this bus; use opaque case and officer ids.

## Accessibility

There is no UI. Error codes are stable strings so a future console can map them to plain-language messages. A staff console built on this must be keyboard operable and must not rely on colour alone to show retry, DLQ or paused states.

## Operational runbook

- Metrics (`getMetrics`): published, duplicates, rejected, delivered, retried, dead-lettered, replayed, denied, handler errors, lag, open DLQ, paused. Suggested alerts: open DLQ greater than zero, lag growing for 15 minutes, `rejected` spiking after a producer deploy, any failed `verifyAudit`.
- Stuck consumer: check the DLQ reasons, fix the handler, `requeue` with a reason, confirm lag returns to zero.
- Bad schema release: `setActiveVersion` back to the previous version with a reason; events already published keep their version and are upcast for consumers.
- Reprocessing a case: `replay` with `dryRun`, then run it with a reason.
- Corrupt audit chain: pause dispatch, export the last good prefix, restore from the anchored head, record an incident.
- Rollout: shadow-publish from one complaint flow, compare delivered counts with the current path, then widen. Rollback is removing the producer calls. The module owns no storage, so no data migration is needed.

## Limits

- In memory only; ordering and ledger guarantees hold within one process.
- Backoff constants, retention and limits are placeholder defaults.
- No model or analytics component is included, so there is no model evaluation.
