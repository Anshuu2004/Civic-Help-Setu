# Public asset QR/NFC maintenance passport (#2822)

Engine: `src/services/assetMaintenancePassportService.js`. Tests: `src/services/assetMaintenancePassportService.test.js`.

A pure, in-process library with no storage, network or UI. It defines what a QR or NFC tag carries, how staff sign inspection, repair, warranty and safety updates (online or offline), how the passport is kept tamper-evident, and what the public sees. It is additive: nothing in the app imports it yet.

## Principles

1. A tag is an identifier, not a secret and not a credential. It carries an asset id, a serial and a short checksum. Copying a tag reveals only what the public view already shows.
2. Authenticity lives in the signed staff entries and the hash chain, not in the tag.
3. The public view shows facts about the asset, never about staff. Free-text summaries and key ids stay in the staff view.
4. Records are append-only. A mistake is fixed with a correction entry that points at the earlier entry; nothing is edited or deleted.
5. Scores and rankings are advisory. Only a signed staff entry can change an asset's recorded safety status.

## Architecture and data flow

```
asset register (admin) --> tag text  CHS1:<assetId>:<serial>:<check>
public scan --> parse (never throws) --> current serial? --> public view (or neutral "not found" / "tag retired")
staff device (online or offline) --> signEntry (HMAC, key id, deviceSeq, baseHash)
sync --> verify signature, key role, date window, key revocation, correction target
     --> append to the asset's hash chain (rebased flag if the base head was old)
snapshot --> signed, expiring public view for offline scanners
rank --> advisory maintenance priority with reasons
every desk action --> hash-chained audit log
```

## Tag format

`CHS1:<assetId>:<serial>:<check>` where the serial is 8 hex characters derived from a deployment salt and the check is the first 6 hex characters of a SHA-256 over the prefix, id and serial. It fits a QR code or a short NFC text record. The check detects typos and damaged reads only. `parseTagPayload` never throws, limits length to 100 characters and answers `malformed` or `bad_checksum`.

A lost, vandalised or cloned tag is retired with `replaceTag`: a new serial is issued and old scans answer `tag_retired`. Unknown ids and retired tags give a neutral answer without a stack trace or a record count.

## Passport entries

| Kind | Outcome values | Notes |
| --- | --- | --- |
| `inspection` | pass, fail, needs_repair | may carry a safety status |
| `repair` | completed, partial | |
| `warranty` | registered, claim_filed, claim_settled, claim_rejected | may set a new `warrantyUntil` |
| `safety` | none | requires `safetyStatus` ok, restricted or unsafe |
| `correction` | none | requires the `corrects` sequence number and a summary |

Payload fields: asset id, kind, date (`YYYY-MM-DD`), summary (printable ASCII up to 200 characters, refused if it contains an e-mail address or a phone-like number), outcome, safety status, warranty date, `corrects`, device sequence number, key id and the head hash the device last saw.

### Signing and sync

Each staff device holds its own key. `signEntry(secret, payload)` returns `{ payload, signature }` (HMAC-SHA256 over canonical JSON) and works offline. On `syncEntries` the desk checks, per entry, in this order: schema, key known, signature, asset known, role allowed for the kind (inspector: inspection, safety, correction; technician: repair, correction; admin: all), duplicate `(keyId, deviceSeq)`, date not before installation and not more than a day in the future, key not revoked at that date, and a valid correction target. Each entry gets its own result, so one bad entry does not block the rest.

- Retries are idempotent (`duplicate`).
- An entry made against an older head is accepted with `rebased: true`, never dropped.
- Revoking a key stops entries dated on or after the effective date and marks earlier entries from that date `trustworthy: false` in the staff view, while keeping them in the chain.

The scheme is symmetric: the desk holds the keys it verifies with. Public offline verification of staff records would need asymmetric signatures, which this change does not provide.

## Public view and offline snapshot

The public view has: asset id, type, ward, last inspection date and outcome (by date, not arrival order), safety status (`unknown` until a signed entry says otherwise), warranty state and date, next inspection due date, record count, an "as of" date and a short advice line. It has no staff ids, key ids, device numbers or summaries.

`snapshot(assetId)` returns the public view with the chain head, a generated time and an expiry (`snapshotTtlDays`, default 30), signed with a snapshot key. `verifySnapshot` reports `valid`, `stale` and the "as of" time, so an offline scanner can show "last updated on ..." and a stale warning instead of presenting old data as current.

## Maintenance priority (advisory)

Score = weighted sum of: inspection overdue share, recent inspections not passed, recorded safety status, and warranty ending within `warrantyWarnDays` (a prompt to claim in time). Weights and per-type inspection intervals live in a versioned policy. An optional model may blend in at a bounded weight (at most 0.5), sees only the four factor scores and is ignored on error; none is shipped. Output lists reasons in plain text. It never changes a recorded status.

## Versioning, rollback, roles

Policy versions are immutable; admins register, activate and roll back with a reason.

| Role | Permissions |
| --- | --- |
| admin | register assets, replace tags, manage staff keys, policy, resolve disputes, all entry kinds |
| inspector | sync inspection, safety and correction entries, read passports, dispute, rank |
| technician | sync repair and correction entries, read passports, dispute |
| auditor | read the audit log and passports |
| public | scan only (no role, no access to staff views) |

## Threat model

| Threat | Control |
| --- | --- |
| Cloned or swapped tag | tags are non-secret; clone shows public data only; serial rotation retires old tags |
| Enumeration of assets | neutral answers, salted serials, checksum only for corruption |
| Forged or edited record | per-device HMAC, role per key, hash chain, `verifyPassport` |
| Lost or stolen device | key revocation with an effective date, history kept and flagged |
| Replay or retry | `(keyId, deviceSeq)` idempotency |
| Backdated or future entries | date window checks |
| Personal data in notes | ASCII, length, e-mail and phone-like refusal; staff-only visibility |
| Stale offline data | signed snapshot with expiry and "as of" date |
| Mistaken entries | corrections and disputes, never edits |
| Audit tampering | hash chain on the desk log |

## Fairness and safety notes

Maintenance ranking uses asset facts only (age since inspection, outcomes, status, warranty). It does not use who lives nearby. Areas with fewer inspections will rank higher on the overdue factor, which sends work towards neglect rather than away from it. Safety-relevant statuses are only set by staff entries; the public advice is a generic line and does not give legal or engineering conclusions.

## Failure modes and fallback

| Failure | Behaviour |
| --- | --- |
| Damaged tag | `bad_checksum` or `malformed`, staff can look up by id |
| No network | devices sign offline; sync later; snapshot shows its age |
| Concurrent edits | accepted and marked `rebased` |
| Bad policy | roll back |
| Model error | rule score used |
| Chain mismatch | `verifyPassport` reports the first broken sequence number |

## Runbook

1. Register the asset, print or write the tag, test a scan.
2. Issue each staff device a key with a role; record the key id.
3. Staff sign entries on site, sync when online, review rejected results.
4. Replace a tag when it is lost or damaged; revoke a key when a device is lost.
5. Verify passports and the audit chain on a schedule; export the audit log for the auditor role.

## Accessibility notes for a future interface

Put the same facts in text next to any icon, support screen readers on the scan result, show dates in full, show the "as of" date and stale warning in text, and give a non-scan way to find an asset by id for people who cannot use a camera or NFC.

## Limits, retention

Up to 500 entries per sync call, 200 characters per summary. State is in memory. Public data should follow the municipality's open-data rules; staff summaries and audit logs follow its records schedule.

## Rollout and rollback

Merge is additive. Adopt by tagging a small set of assets, running staff entries beside current paper records, then enabling public scan pages behind a flag. Roll back by turning the flag off; tags remain valid identifiers.

## Not covered here

The scanning app and public page, NFC and QR hardware choices, persistence, key distribution and device attestation, asymmetric signatures for public offline verification, a trained maintenance model, and review of public safety wording.
