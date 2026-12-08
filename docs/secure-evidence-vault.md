# Secure evidence vault with per-case encryption and expiring access grants (#2830)

Module: `src/services/evidenceVaultService.js`. Tests: `src/services/evidenceVaultService.test.js`.

A dependency-free core on the standard Web Crypto API (AES-256-GCM). It has no UI, network or persistent storage; objects are held in memory so the rules can be tested and later backed by a real store. The clock and random source are injectable.

## Relation to existing code

`civicEvidenceLockerCryptoService.js` (#1186) and `vaultCryptoService.js` already provide per-record and per-user client-side encryption. This module does not change them. It adds what the issue asks for on top of that idea: one data key per case, expiring reviewer grants, a tamper-evident access log, a deletion workflow and approved redacted public derivatives. Reusing the existing key-derivation and recovery code for the KEK is a follow-up.

## Data model (schema version 1)

- Case: `ownerRef` (opaque subject reference), `keys` (version -> wrapped data key), `currentVersion`, `objectCount`.
- Evidence object: `id`, `caseId`, `mime`, `size`, `createdAt`, `keyVersion`, `iv`, `ct` (ciphertext of header plus bytes), `ctHash`, `state` (`active`, `pending_deletion`, `deleted`), `deleteAt`, `hold`, `retentionUntil`. The file name lives inside the ciphertext, not in the metadata.
- Grant: `evidenceId`, `granteeId`, `purpose` (`case_review`, `appeal`, `legal_request`), `scope` (`view`), `expiresAt`, `readsLeft`, `revoked`.
- Derivative: `sourceId`, `mime`, `bytes`, `hash`, `redactionCodes`, `draftedBy`, `ownerConsent`, `approvedBy`, `status` (`draft`, `approved`, `withdrawn`).
- Log event: `seq`, `at`, `type`, `actorRole`, `actorRef` (hash prefix), `targetId`, `data`, `prevHash`, `hash`.

## Cryptography

- Data key: random 256 bits per case, per key version. It is stored only wrapped (AES-GCM, AAD `kek|case|version`) under a 32-byte KEK supplied by the caller.
- Object encryption: AES-256-GCM, fresh random 96-bit IV per object, AAD `vault|1|caseId|evidenceId|keyVersion`. Moving a blob to another case, id or key version fails authentication. A SHA-256 of the ciphertext is also checked before decrypting.
- Rotation: `rotateCaseKey` (custodian) re-encrypts every live object under a new version. It commits only after every object succeeded, then destroys the old wrapped key. A tampered object aborts the rotation and leaves the old state.
- A key version refuses new objects after `maxObjectsPerKeyVersion` (default 100000), far below the random-IV collision concern; rotating resets the counter.
- File type is detected from content (PNG, JPEG, PDF, UTF-8 text without control bytes). The declared type must match, the extension must match the type, names are stripped of path parts and control characters, size and objects per case are capped.

## Roles

| Role | Allowed |
| --- | --- |
| citizen (owner) | store, read own, grant, revoke, request and cancel deletion, consent to derivatives, withdraw derivatives, view own access log |
| reviewer | read through a valid grant, draft a derivative |
| supervisor | break-glass read (second supervisor named, reason), approve a derivative, draft |
| custodian | rotate keys, sweep deletions and retention, legal hold; cannot read content |
| auditor | view any access log; cannot read content |

Everything else is denied and logged.

## Access flow

1. Owner stores evidence. The case key is created on the first upload.
2. Owner grants a named reviewer access to one item: purpose, lifetime up to 72 hours, 1 to 10 reads.
3. The reviewer reads with the grant id. The check covers grantee, item, revocation, expiry, remaining reads and item state. Each read decrements the budget and is logged.
4. Owner can revoke at any time. Requesting deletion revokes all grants on the item.
5. Break glass exists for emergencies: a supervisor, a reason of at least 10 characters and a different named approver. It is logged with a distinct event type visible to the owner in the access log. It records the approver as a hash only; this module cannot prove the approver really agreed, so a real system must collect the approval through its own flow.

## Deletion and retention

- Owner requests deletion: state `pending_deletion`, grants revoked, deletion at `now + deletionGraceMs` (default 7 days). The owner can cancel during the grace period.
- `sweep` (custodian) shreds due items: ciphertext and IV are emptied, derivatives are withdrawn, and when a case has nothing left its wrapped keys are destroyed. This is crypto-shredding in memory; physical erasure of replicas and backups is the storage layer's job.
- Retention expiry (`retentionDays`, default 365, an operator setting and not legal advice) uses the same path.
- A legal hold from a custodian, with a reason, blocks shredding and expiry until lifted. A tombstone log event is kept for every shred.

## Redacted public derivatives

A reviewer or supervisor drafts a redacted copy (made by the caller, because this module does not decode images). A draft needs redaction codes from a fixed list, a content type that matches, and, for text, no remaining email, phone or id shapes. The owner must consent, then a different supervisor approves. Only approved derivatives can be read without authentication and they expose the hash, the redaction codes and nothing about the source. The owner can withdraw one at any time. `redactText` masks email, phone, 12-digit ids and listed terms for text drafts.

## Access log

SHA-256 hash chain with sequence numbers, `verifyLogChain` reports the first broken sequence. The owner sees events for their evidence and its grants; auditors see any. Events hold hashes of actor ids, never file names, bytes, subject references or free text, only lengths.

## Threat model

| Threat | Control |
| --- | --- |
| Storage compromise | data is ciphertext; keys only wrapped under a KEK the store does not hold |
| Swap or replay of a blob into another case | AAD binds case, id and key version |
| Silent corruption or tampering | GCM tag plus ciphertext hash; an `integrity_failure` event |
| Reviewer keeps access forever or shares a link | grant ties one reviewer, one item, a lifetime and a read budget; revocable |
| Insider reads without trace | every read and denial is logged; custodians and auditors cannot read |
| Single insider abuse of break glass | named second approver, reason, distinct log event; owner can see it |
| Over-retention | retention expiry, deletion workflow, crypto-shred |
| PII in a public copy | owner consent, second-person approval, text PII check, withdraw option |
| Malicious file names or types | content sniffing, type and extension match, name sanitising |
| Log tampering | hash chain; anchor the head outside this module |
| Prototype-key roles or ids | own-property lookups, strict id patterns |

Not covered: KEK custody and recovery, authentication, transport security, malware scanning, memory protection, side channels, and the real accuracy of redaction in images (done outside this module). If a server runs this with the KEK, the server can read evidence, so it is not end-to-end encryption. The default random source is `crypto.getRandomValues`.

## Failure modes and fallback

Invalid input returns `{ ok: false, error }` and does not throw. Integrity failures are logged and returned as `integrity_failure`; a failed rotation leaves the previous key and ciphertext intact. A missing key returns the same integrity error and is logged.

## Accessibility

There is no UI. Error codes are stable strings. A future page must keep grant, expiry and deletion states readable without colour, offer keyboard operation, and show the access log in plain language ("a reviewer opened this on 8 December"). Not tested because no page exists.

## Operational runbook

- Metrics (`getMetrics`): stored, reads, denied, grants, revoked, deleted, integrity failures, break glass. Alert on any integrity failure, any break-glass read, and a rising denied count.
- Run `sweep` daily from a custodian job. Rotate case keys on staff changes or suspected exposure.
- Suspected KEK exposure: stop access, rotate the KEK in the key service, re-wrap case keys (a re-wrap helper is a follow-up), rotate case keys, review the log.
- Corrupt log chain: stop writes, export the last good prefix, restore from the anchored head.
- Rollout: pilot with a single complaint category, grants only, no derivatives; enable derivatives after a redaction process is agreed. Rollback is removing the call sites; evidence stays encrypted and the module owns no storage.

## Limits

In memory only; no persistence, no streaming or chunking of large files (default cap 5 MiB), no image processing, no model component and therefore no model evaluation. Defaults (grant lifetime, grace period, retention) are placeholders for the operator. Nothing here is legal advice.
