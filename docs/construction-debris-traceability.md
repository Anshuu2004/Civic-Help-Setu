# Construction debris transport and disposal traceability (#2774)

Engine: `src/services/debrisTraceabilityService.js`. Tests: `src/services/debrisTraceabilityService.test.js`.

A pure, in-process library with no storage, network or UI. Nothing imports it yet. The clock, the salts and the actors are passed in. Wiring it to a QR scanner, a weighbridge integration, a database and a page is a follow-up (see "Not in this change").

## What exists already and how this fits

- `solidWasteAuditService.js` and `CdWasteTrackerCard` calculate whether a generator's C&D waste volumes meet the rules. They do not track a load from pickup to disposal.
- `wasteCollectionVerificationService.js` verifies household bin collection from photos.
- `assetMaintenancePassportService.js` already has an HMAC helper, which this module reuses (`hmacSha256Hex`). It does not reuse the passport's tag or entry formats.

## Flow

```
generator --requestJob--> authority --approveJob (approved facilities, transporter)--> job
transporter --createTrip (vehicleRef)--> trip + QR token DBR1.<trip>.<nonce>.<check>
pickup        signed by the transporter key        -> stage picked_up
weighbridge   signed by that facility's weighbridge key -> stage weighed
disposal      signed by that facility's key         -> stage disposed
```

Each accepted event is appended to the trip's SHA-256 hash chain (`verifyTrip`). A signed event is `{ payload, keyId, signature }` where the signature is HMAC-SHA256 over the canonical `{ keyId, payload }`. Payloads use integer kilograms and a nonce.

## Two kinds of problem

Problems with the message are rejected and written to the audit log: malformed payload, unknown key, bad signature, wrong key role or party, key revoked or not valid at the event time, event outside the job window or in the future, out of order, a second event of the same type, a reused nonce, a reused weighbridge ticket, a category outside the job, a disposal at a different facility from the weighbridge.

Problems that are facts about the world are recorded as flags and the event is kept, so nothing is silently dropped: `weight_mismatch` (net against declared beyond 25%), `unauthorized_facility`, `unknown_facility`, `facility_suspended`, `category_not_accepted`, `facility_over_capacity`, `delayed_transit`, `disposal_mismatch`, `delayed_disposal`, `over_quantity`, `vehicle_mismatch`, `key_later_revoked`, and from `sweep`: `missing_weighbridge`, `missing_disposal`. All tolerances and limits are configurable defaults, not legal values.

A flag is a prompt for review. An authority officer clears or escalates open flags with a written reason; until then the trip status is `under_review`. Nothing here penalises a transporter, facility or generator.

## Anomaly detection and its baseline

`detectWeightAnomalies` has two methods. `fixed` flags a net/declared ratio more than the tolerance away from 1. `robust_z` uses the median and MAD of the log ratio within each category (threshold 3.5), and falls back to `fixed` for categories with fewer than 8 trips or no spread, saying so in `fallbackReason`. `evaluateAnomalyDetection` reports true positives, false positives, false negatives, precision and recall for both with Wilson intervals. The tests use synthetic labelled trips: a subtle outlier the fixed rule misses, and gross outliers both catch. This shows the harness works; it is not evidence of accuracy on real loads.

## Privacy

- No names, phones, addresses or free text are accepted (strict field allow-lists). The generator is an opaque `siteRef`.
- Vehicle plates are never stored. `registerVehicle` normalises the plate, hashes it with a deployment salt and returns an opaque `vehicleRef`.
- The public QR scan returns only the stage, status, categories, approved facility ids and types, and the last update time. Unknown, tampered and retired tokens all return the same neutral answer. Scans are rate limited per caller; the caller key is hashed and the table is bounded, and it never reaches the audit log.
- The public ward summary hides cells with fewer than 5 trips.
- Audit entries hold ids and codes only; key secrets never appear in views or the log.

## Access control

| Role | Can |
| --- | --- |
| `admin` | manage facilities and keys, read the audit log, and everything an authority can do |
| `authority` | approve or reject jobs, review flags, sweep, reissue tokens, export, view all |
| `generator` | request a job, see a summary of its own job |
| `transporter` | register vehicles, create trips for jobs assigned to it, submit pickup events, see its own trips |
| `facility` | submit weighbridge and disposal events, see trips delivered to it |
| `ward_officer` | read trips and summaries in its wards |
| `auditor` | read everything and the audit log |
| `public` | QR scan and the suppressed ward summary |

## Threat model

| Threat | Control |
| --- | --- |
| Forged or altered event | HMAC signature over the whole payload, key role and party binding |
| Replay of a captured event | nonce uniqueness, one event per type per trip, ticket uniqueness |
| Revoked or stolen device key | revocation with an effective time; later events are rejected, earlier ones are flagged |
| QR cloning | the token is an identifier, not a credential; it grants only the public view, and can be reissued |
| QR enumeration | checksum, neutral answers, rate limit |
| Unapproved dumping | facility must be on the job's approved list; otherwise flagged |
| Insider edits | append-only chain per trip, hash-chained audit log |

Signatures are symmetric: the registry holds the secrets it verifies with. A deployment that wants third parties to verify events offline needs asymmetric signatures, which this module does not provide.

## Retention

Not implemented here. Suggested defaults: keep trip records for 7 years, audit entries for 36 months, and delete vehicle references once the transporter registration lapses.

## Accessibility

No UI in this change. Statuses and flags are plain text codes with a detail sentence, so a table-first page can show them without relying on colour.

## Limits

In-memory. Defaults: 20,000 jobs, 500 trips per job, 40,000 kg per trip, 5,000 tracked scan callers. The facility capacity check scans trips linearly and suits thousands, not millions.

## Rollout and rollback

Shadow mode first: record events and flags but show them only to authority officers. Then enable the public scan. Rollback is switching the flag off; the module keeps no state outside the process.

## Not in this change

- A scanner or dashboard page, API routes, persistence, authentication and role assignment (the module trusts the actor it is given).
- Real facility, transporter and weighbridge integrations, key distribution, and real tolerance values.
- Asymmetric signatures, GPS or photo evidence, and notification delivery.
- A legal review of what flags may lead to.
