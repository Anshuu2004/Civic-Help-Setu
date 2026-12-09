# Civic service API contract registry and integration health monitor (#2793)

Engine: `src/services/civicApiContractRegistryService.js`. Tests: `src/services/civicApiContractRegistryService.test.js`.

The engine is a pure, in-process library. It keeps a registry of the department APIs the platform depends on and judges their health with deterministic rules. It adds no UI, no storage and no network access. The clock, the probe function and sleep are injected. Nothing in the existing app is changed.

Last reviewed: 2026-12-08.

## What exists already and how this fits

- `civicApiSunsetMigrationPlannerService` (#1886) plans retirement of the platform's own public API versions (90 day notice). This module reuses the same 90 day rule as a finding for upstream department APIs but does not touch that service.
- `civicApiReliabilityIncidentReportPageService` (#1743) publishes uptime for the platform's own API. This module monitors third-party department APIs and does not change it.
- `issue1454IntegrationHealthFreshnessService` is a generic workflow record for a status page. It has no registry of contracts, scopes, owners or deprecations, and it is not touched.
- `sha256Hex` is imported from `documentTransparencyLogService` for the version and audit hash chains.

## Data model (`civic-api-registry/1`)

A record is strict. Unknown fields are rejected.

| Field | Rule |
| --- | --- |
| `id` | lowercase slug, 3-48 characters |
| `name`, `department` | plain text, no markup, no phone/email-like digits, no long secret-like blobs |
| `ownerTeam`, `escalationRole` | team and role labels only (no personal contact details) |
| `baseUrl` | public https URL, no credentials, port, query or fragment, no IP literal, `localhost`, `.local`, `.internal` |
| `healthCheckPath` | plain path, default `/health` |
| `mode` | READ_ONLY or READ_WRITE |
| `authType`, `authScopes` | OAUTH2, API_KEY, MTLS or NONE. Scopes are explicit `resource:action` (no wildcards). NONE only for PUBLIC data and no scopes. SENSITIVE data needs OAUTH2 or MTLS. READ_ONLY cannot declare write/admin/delete scopes. |
| `dataClass` | PUBLIC, PERSONAL, SENSITIVE |
| `contract` | `{ version x.y.z, requestFields, responseFields }`, each field `{ name, type, required }`. Field names that look like credentials are rejected. |
| `slaTargetPct`, `latencyBudgetMs` | 50-100 and 50-60000 |
| `source` | `{ officialUrl (https .gov.in or .nic.in), retrievedAt, confidence VERIFIED/REPORTED/UNVERIFIED }` |
| `lastVerifiedAt` | ISO date, not in the future |
| `fallback` | `{ kind CACHED_DATA/MANUAL_FORM/OFFICE_VISIT/ALTERNATE_API, text, alternateId? }` |
| `deprecation` | set only through `deprecate()`: `{ announcedAt, sunsetAt, replacementId?, reason? }` |

The registry never stores credentials, response bodies or personal data. A contract check keeps only the counts (breaking and additive differences).

## API

Every call returns `{ ok: true, ... }` or `{ ok: false, error, issues? }`. Roles: `viewer` (read), `editor` (register, edit drafts, propose), `approver` (approve, reject, review proposals, deprecate, retire), `monitor` (probes and contract checks). The engine trusts the role it is given, so the caller must authenticate.

- Records: `register`, `updateDraft`, `submitForReview`, `approve`, `rejectReview`, `proposeChange`, `reviewChange`, `deprecate`, `retire`.
- Telemetry: `recordProbe` (idempotent by `probeId`), `runProbe(actor, id, probeFn)` (retries with backoff, records one result), `checkContract(actor, id, sampleResponse)`.
- Reads: `get`, `list`, `history`, `diff`, `listProposals`, `evaluate`, `citizenView`, `report`, `exportAudit`, `getMetrics`.
- Operations: `verifyAuditChain`, `purgeExpired`.

### Lifecycle and human workflow
`DRAFT -> IN_REVIEW -> ACTIVE -> DEPRECATED -> RETIRED`.
- Four eyes: the approver must differ from whoever last edited and whoever submitted. A proposal must be reviewed by someone other than its author.
- Only a VERIFIED source verified within 90 days can become ACTIVE.
- Editing a record that is in review sends it back to DRAFT. Live records change only through `proposeChange` and an approver's `reviewChange` with a written reason. A proposal made against an older version is marked stale and not applied.
- Every applied change is a new version with changed fields, author, approver and a hash that links to the previous version. `diff` compares two versions.
- `deprecate` needs a sunset date and a replacement or a fallback. `retire` is refused before the sunset date.

## Health rules (advisory)

`evaluate(id)` returns a state, findings (CRITICAL, HIGH, MEDIUM, LOW), windowed uptime (24h, 7d, 30d), p95 latency, consecutive failures and the fallback path. States:

| State | When |
| --- | --- |
| NOT_ACTIVE / RETIRED | lifecycle is DRAFT or IN_REVIEW / RETIRED |
| DEPRECATED | lifecycle is DEPRECATED (findings still list outages and sunset warnings) |
| DOWN | 3 or more consecutive failed probes |
| UNKNOWN | ACTIVE and no probe was ever recorded |
| STALE | no probe in 24 hours, or not re-verified for 90 days, or source no longer VERIFIED |
| DEGRADED | latest probe failed, 24h uptime below target, p95 over budget, or the last contract check found a breaking difference |
| HEALTHY | none of the above |

Uptime findings need at least 5 samples (24h) or 20 samples (30d). With fewer, no uptime figure is judged. Added response fields are information only, missing or mistyped fields are drift. Other findings: `SUNSET_NOTICE_SHORT` (under 90 days), `SUNSET_APPROACHING` (90 days), `SUNSET_SOON` (30 days), `SUNSET_PASSED`, `REPLACEMENT_NOT_FOUND`, `REPLACEMENT_NOT_ACTIVE`, `FALLBACK_MISSING` (a degraded integration with no fallback), `FALLBACK_TARGET_MISSING`.

`citizenView(id)` returns the state, a plain message, the date, and the fallback text, and hides scopes, owners and URLs. It never says data is available unless the state is HEALTHY, and draft records are not visible.

The state is a rule-based decision aid. No model is used, so there is no model evaluation. Confidence is carried by `source.confidence` and a human decides on activation and changes.

## Privacy, security and abuse handling
- Strict schema, no free-form blobs, credentials-like names and secret-like strings rejected, personal numbers and emails rejected in text.
- Private, internal and credentialed URLs are rejected, so the registry cannot be used to point probes at internal hosts.
- Audit: append-only SHA-256 chain with actor id, role, subject and enumerated details only. Denied actions are logged. Exports are copies.
- Rate limits: 60 writes per actor per hour and 60 probes per integration per minute (configurable). Probe ids are deduplicated, probes more than 5 minutes in the future or older than 90 days are refused, stored probes are capped at 2000 per integration.
- Encryption in transit and at rest is the deployer's job. The registry holds department metadata only.

## Retention
Probes 90 days, decided proposals 365 days, version history up to 50 versions per integration, records stay until a human retires them (retired records keep their history). `purgeExpired()` applies this and must be scheduled.

## Failure modes
| Failure | Behaviour |
| --- | --- |
| Probe function throws (the engine has no timer, so the injected function must enforce its own timeout) | counted as a failed probe after bounded retries, no exception to the caller |
| Duplicate probe delivery | accepted once (`duplicate: true`) |
| Clock skew | probes up to 5 minutes ahead accepted, others refused |
| No telemetry | UNKNOWN or STALE, never HEALTHY |
| Registry entry stale | STALE with a `VERIFICATION_STALE` finding |
| Invalid proposal or stale base version | refused with the reasons, record unchanged |

## Accessibility and non-digital alternatives
Citizen messages are short plain text and map to the registered fallback (office visit, manual form, cached data, alternate API). Every degraded state carries the fallback so a person without the digital path still has one. Translation of these messages is not included.

## Limits
- State is in memory. A deployment needs persistence and shared rate limiting.
- The probe function is injected. No real probes, schedules or alert routing exist here.
- Contract checks compare field names, types and required flags of one sample. They do not validate full JSON Schema or semantics.
- The health thresholds are defaults chosen for this module, not measured against real services.

## Integration runbook
1. Create the registry with the clock and optional `config` overrides.
2. Register integrations as an editor, have a different approver activate them.
3. Schedule `runProbe` (for example every 5 minutes) with a probe function that does an authenticated call to `baseUrl + healthCheckPath`, and `checkContract` with a sampled response (do not keep the response).
4. Surface `citizenView` on service pages and `report()` on an admin page. Alert on `CONSECUTIVE_FAILURES`, `SUNSET_*`, `CONTRACT_DRIFT` and `FALLBACK_MISSING`.
5. Run `purgeExpired()` daily and export `exportAudit` for review.
6. Rollout: shadow mode first (record and report, show nothing to citizens). Rollback: stop calling the registry. Service pages keep their current behaviour.

## Not part of this change
Persistent storage, real probe workers, an admin UI, citizen-facing wiring, and review of the thresholds with the platform operators. The module is not wired into the app.
