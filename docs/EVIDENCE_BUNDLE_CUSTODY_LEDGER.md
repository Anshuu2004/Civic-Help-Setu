# Civic Evidence Bundle Integrity & Chain-of-Custody Ledger

> **Issue**: [#1425](https://github.com/GoldRay19/Civic-Help-Setu/issues/1425)
> **Branch**: `feat/evidence-bundle-custody-1425`
> **Extended by**: [#2766](https://github.com/GoldRay19/Civic-Help-Setu/issues/2766) (consent, human review, corrections, signatures, deletion and recovery; see section 6)
> **Extends**: `#1160` (`verifiableEvidenceBundleContract.js`, `verifiableEvidenceBundleService.js`, `VerifiableEvidenceBundleWorkspace.jsx`, `api/_lib/handlers/verifiable-evidence-bundles.js`)

---

## 1. Architecture Overview

The Chain-of-Custody Ledger extends Civic Help Setu's existing **Verifiable Evidence Bundle** subsystem without creating a parallel store or duplicate verification pipeline.

| Component | Role |
|-----------|------|
| `src/data/verifiableEvidenceBundleContract.js` | Canonical JSON (RFC 8785), SHA-256 hashing, Merkle root, manifest seal, statutory disclaimer |
| `src/services/verifiableEvidenceBundleService.js` | Bundle creation, append-only entry addition, JSON/Markdown export, archive import |
| `src/services/evidenceCustodyLedgerExtension.js` | **New (#1425)**: Hash-chained custody ledger, original preservation, selective redaction, PII log guard, custody verification |
| `src/pages/VerifiableEvidenceBundleWorkspace.jsx` | UI for bundle management, **Selective Redact** action, and **Chain-of-Custody Ledger** timeline |
| `src/components/evidenceBundle/CustodyGovernancePanel.jsx` | **#2766**: consent, review and appeal, correction, deletion, backup/restore, server check and paper-record controls for the active bundle |
| `api/_lib/handlers/verifiable-evidence-bundles.js` | Stateless REST verification endpoint extended with `custodyLedger` hash-chain & PII checks |

---

## 2. Original Preservation & Transformations

- Every evidence entry in `bundle.entries[]` retains its original `entryHash` and `attachment.sha256`.
- Selective redactions and transformations **never mutate** `entry.entryHash` or `entry.attachment.sha256`.
- Instead, `applySelectiveRedaction()` produces a derived `redactedViews[entryId]` entry with its own `redactedContentHash` and appends a `REDACTED` event to the bundle's `custodyLedger` referencing `originalHash`.
- Supported custody event types: `CAPTURED`, `IMPORTED`, `ANNOTATED`, `REDACTED`, `TRANSFORMED`, `EXPORTED`, `VERIFIED`.
- Added in #2766 (section 6): `CONSENT_GRANTED`, `CONSENT_WITHDRAWN`, `REVIEW_DECISION`, `REVIEW_OVERRIDE`, `APPEAL_FILED`, `APPEAL_DECISION`, `SUPERSEDED`, `DELETED`.

---

## 3. Data Provenance & Statutory Disclaimer

- **Citizen Assertion (`CITIZEN_ASSERTION`)**, **Independently Verified Record (`INDEPENDENT_VERIFICATION`)**, and **System Observed Metadata (`SYSTEM_OBSERVED`)** remain visibly distinct in both the UI and exported Markdown/JSON dossiers.
- All verification reports and exports include `STATUTORY_EVIDENCE_DISCLAIMER` and `authenticityNotice`: mathematical integrity and chain-of-custody logs prove data continuity and tamper detection only—they do **not** certify factual truth or sovereign legal authenticity.

---

## 4. Privacy & PII Guardrails

- Custody event rationales and metadata are screened via `detectForbiddenPII()` (`inspectStringForPII` + regex fallback) to reject Aadhaar numbers, PAN numbers, and personal phone numbers before persisting or accepting in API requests (`400 Privacy Policy Violation`).
- `redactPIIPatterns()` replaces Aadhaar, PAN, and phone spans with `[REDACTED:AADHAAR]`, `[REDACTED:PAN]`, and `[REDACTED:PHONE]`.

---

## 5. Configuration, Deployment, Monitoring & Rollback

- **Configuration**: Stateless API endpoint (`api/_lib/handlers/verifiable-evidence-bundles.js`) requires no new environment variables. Client persistence uses `localStorage` key `civic_evidence_custody_ledgers_v1` with in-memory fallback. Since #2766 the endpoint optionally reads `EVIDENCE_CUSTODY_TRUSTED_SIGNERS_JSON` (public keys only), a failed custody write throws instead of falling back silently, and bundle deletions leave records in `civic_evidence_custody_deletions_v1`.
- **Monitoring**: Track `400` (schema/PII rejections) and `422` (tampered manifest or custody chain) responses on `POST /api/verifiable-evidence-bundles`.
- **Rollback**: Revert `evidenceCustodyLedgerExtension.js` imports in `VerifiableEvidenceBundleWorkspace.jsx` and `api/_lib/handlers/verifiable-evidence-bundles.js`. Existing `#1160` bundle manifests remain 100% backward-compatible.

---

## 6. Consent, human review, corrections and custody governance (#2766)

> **Issue**: [#2766](https://github.com/GoldRay19/Civic-Help-Setu/issues/2766)
> **Extends**: #1160 and #1425. No new ledger, hashing service or verification pipeline: every
> addition below is a custody event in the same hash-chained ledger (`civic_evidence_custody_ledgers_v1`),
> hashed by the same `computeCustodyEventHash()`, and checked by the same `verifyCustodyLedger()`.

Governance details live in `metadata.governance` of an ordinary custody event, so older ledgers stay
valid and older readers can still check the hash chain. The governance state (consents, decisions,
appeals, versions, deletions) is never stored separately; it is replayed from the ledger every time.
One rule function decides whether an event is allowed, and it runs twice: before an event is recorded
(a refused step appends nothing) and in `verifyCustodyGovernance()` over a whole ledger (so a ledger
edited by hand, or written by another client, is still checked).

### 6.1 Maintainer items mapped to the code

| Maintainer item | Existing before #2766 | Added in #2766 | Tests | Still open |
| :--- | :--- | :--- | :--- | :--- |
| 1. Consent lifecycle | Nothing; exports and imports had no consent record. | `CONSENT_GRANTED` / `CONSENT_WITHDRAWN` events with purpose, scope, version, policy version, actor, time, expiry and withdrawal reason. `getConsentHistory`, `getActiveConsent`, `assertConsentForPurpose`, `exportBundleForPurpose` (scope decides whether files are included; the `EXPORTED` event records purpose and consent version). | `evidenceCustodyGovernance.test.js` block 1 (4 tests); workspace test 1 | Consent is given on the owner's device; no server copy (see 6.6). |
| 2. Human review, overrides, appeals | Nothing. | `REVIEW_DECISION`, `REVIEW_OVERRIDE`, `APPEAL_FILED`, `APPEAL_DECISION` events. Rules in 6.3. `getReviewState`. API reports `governanceVerification` and `governanceValid` next to `verified`. | block 2 (5 tests); API tests 2-3; workspace tests 2-3 | Roles are declared by the person recording; only a trusted signature (6.5) ties a role to a key. |
| 3. Corrections and supersession | Redaction kept originals (`redactedViews`), but an entry could not be corrected. | `recordEvidenceCorrection` appends a new entry (`metadata.correctionOf`, `correctionVersion`) and a `SUPERSEDED` event linking both hashes, with reason, actor and the review that asked for it. `getEntryVersionHistory`, `getEffectiveEntries`. | block 3 (2 tests); workspace test 4 | None in this scope. |
| 4. Signing and key governance | SHA-256 chain only; the UI and docs already said it is not legal certification. | Optional ECDSA P-256 signature per event (`signature` field, excluded from the event hash). Trusted signer registry with key id, key version, actor binding, roles, validity, rotation and revocation. `IDENTITY_AND_AUTHENTICITY_NOTICE` in verification results, exports and the API. | block 4 (4 tests); API tests 4-5 | No key issuance, enrolment or hardware-backed keys; the trusted list is configured by the deployer (6.5). |
| 5. Durable audit storage | `localStorage` with a silent in-memory fallback. | Read-back check after every write (`CustodyPersistenceError` instead of silent loss), safe concurrent appends, `getCustodyPersistenceStatus` (degraded mode shown in the UI), `requestPersistentCustodyStorage`, verified backup and restore with fork detection, import that refuses to drop newer local events. | block 5 (5 tests); workspace test 6 | **Server-side, access-controlled storage is not built.** Proposed design in 6.6; it needs a maintainer decision because it changes ADR Invariant 3. |
| 6. Access, retention and deletion | Bundles scoped by `userId`; `deleteExistingBundle` left the ledger behind. | Role permission matrix (`CUSTODY_ROLE_PERMISSIONS`), `getCustodyLedgerForActor`, purpose-limited export, `DELETED` events for attachment files and redacted views, `deleteBundleWithCustodyRecord` (bundle, files, audits and ledger, plus a hash-sealed tombstone), legal hold while an appeal is pending, `evaluateRetention` / `applyRetentionPolicy`. Storage keys registered in the privacy registry and `DATA_RETENTION.md`. | block 6 (4 tests); workspace test 5 | Default retention limits are `null` (keep until the owner deletes); real limits are a policy decision. Ledgers are not scoped per user on a shared device (6.7). |
| 7. Reliability and manual fallback | None documented. | Idempotency keys on custody events, `verifyBundleWithServerFallback` (retry with backoff and `Retry-After`, then local check marked `degraded`), `recordManualCustodyEntry` for paper custody forms, API single-flight fix. Runbook in 6.8. | block 7 (4 tests); API test 6; workspace test 6 | None in this scope. |

Two bugs found on the way are fixed in the same change:

- `detectForbiddenPII()` rejected about 3% of valid custody events: a SHA-256 hex digest contains a
  10-digit run that matches the phone pattern (measured 0.0299 over 20,000 random digests). 64-character
  hex digests are now masked before the personal-data patterns run. Real phone numbers are still caught.
- The API's single-flight shared a promise keyed by `bundleId` and manifest seal, and only the first
  caller's response object was written: a second identical request that arrived at the same time never
  got a reply, and a request with the same manifest but different files or custody ledger could get the
  first request's result. The key is now
  the bundle id plus the SHA-256 of the whole request body, and each caller writes its own response.

### 6.2 Consent lifecycle

- Purposes: `REVIEWER_VERIFICATION`, `AUTHORITY_SUBMISSION`, `LEGAL_AID_SUPPORT`.
- Scopes: `MANIFEST_AND_CUSTODY` (always required) and optionally `ATTACHMENT_FILES`.
- Each grant gets the next version number for its purpose and supersedes the previous one
  (status `SUPERSEDED`). A withdrawal marks the active version `WITHDRAWN` with time, actor and reason.
  A consent past `expiresAt` reads as `EXPIRED`. Nothing is deleted from the history.
- Only an owner of the evidence (the person who captured an entry, or who owns the bundle) can grant or
  withdraw consent.
- Reviews need an active consent for their purpose at the time of the decision. `exportBundleForPurpose`
  needs an active consent and includes attachment files only when the consent scope says so.
- Consent records hold pseudonymous ids, purposes and reasons only. Reasons go through the same
  personal-data guard as every custody event.

### 6.3 Human review, overrides and appeals

| Step | Who (`CUSTODY_ROLES`) | Rules |
| :--- | :--- | :--- |
| `REVIEW_DECISION` (`APPROVED`, `REJECTED`, `CORRECTION_REQUESTED`) | `REVIEWER` or `SUPERVISOR` | Active consent for the purpose; a named person (not `system`, `automated`, `bot`, `anonymous_local`...); `decidedBy: 'HUMAN'`; reason required unless approving; the reviewer did not capture or own the evidence; one decision per entry (later changes go through override or appeal); a superseded entry cannot be reviewed. |
| `REVIEW_OVERRIDE` | `SUPERVISOR` | Must reference the current decision, be taken by a different person, change the outcome, give a reason, and not run while an appeal is pending. |
| `APPEAL_FILED` | `OWNER` | Only against a current `REJECTED` or `CORRECTION_REQUESTED`; one appeal per decision; one pending appeal per entry. |
| `APPEAL_DECISION` (`DECISION_CONFIRMED`, `DECISION_REVERSED`) | `APPEAL_OFFICER` | Must reference the pending appeal; the officer took no part in the appealed decision and is not the appellant or an owner; reason required. A reversal makes the entry `APPROVED`. |

Every decision keeps its full history (`getReviewState(...).history`). Nothing in the app takes a
decision on its own; the rules refuse any decision not marked as taken by a person. Unsigned decisions
are reported as a warning: the reviewer id was typed in and is not proven.

### 6.4 Corrections and supersession

- `recordEvidenceCorrection()` checks the rules first, then appends a corrected entry through the
  existing `addEvidenceEntry()` (so the entry hash chain and Merkle root cover it) and records a
  `SUPERSEDED` event: `originalHash` is the original entry hash, `resultingHash` the corrected one.
- The original entry, its hash and its attachment hash are never changed. If no new file is given,
  the corrected entry carries the original attachment hash and says so (`attachmentCarriedFrom`).
- A correction can link to the `CORRECTION_REQUESTED` review that asked for it; the reviewer is then
  credited (`correction.requestedBy`). A link to anything else is refused.
- Only one correction per version (no forks), and a reason is required. Superseded entries are shown
  in the workspace as "Replaced by correction #n (kept for the record)".

### 6.5 Signing and key governance

What the hash chain proves, and what it does not, is stated in `IDENTITY_AND_AUTHENTICITY_NOTICE`,
which is now part of every custody verification result, every export and every API response:

> A valid SHA-256 hash chain shows only that the recorded content has not changed since it was
> recorded. It does not show who recorded it, and it does not show that the reported civic event
> happened. A valid signature from a trusted key shows only that the holder of that key signed the
> event; it is not proof of legal identity or of the facts reported.

- **Algorithm**: ECDSA P-256 with SHA-256 (WebCrypto, no new dependency). The signed message is a fixed
  context string followed by the custody event hash, so a signature cannot be replayed for another use.
- **Event format**: `signature: { algorithm, keyId, keyVersion, signedDigest, value }`. The `signature`
  field is excluded from the event hash, so signing does not change the chain.
- **Trusted signer registry** (`createTrustedSignerRegistry`): public keys only (a JWK with a private
  `d` is refused), each with `keyId`, `keyVersion`, `actorId`, `roles`, `validFrom`, `validUntil`,
  `status`, and a `registryVersion`.
- **Rotation** (`rotateTrustedSigningKey`): the old version becomes `ROTATED` with `validUntil` set to
  the rotation time; signatures made before that stay trusted. **Revocation**
  (`revokeTrustedSigningKey`) is for a lost or leaked key: every signature from that version becomes
  `REVOKED_KEY`, including old ones.
- **Statuses**: `TRUSTED`, `UNSIGNED`, `UNSUPPORTED_ALGORITHM`, `DIGEST_MISMATCH`, `UNKNOWN_KEY`,
  `INVALID_SIGNATURE`, `REVOKED_KEY`, `KEY_NOT_VALID_AT_EVENT_TIME`, `SIGNER_MISMATCH` (key belongs to
  another actor), `ROLE_NOT_ALLOWED`. `verifyCustodyLedgerSignatures(..., { requireSignedEventTypes })`
  can require signatures for chosen event types.
- **Server configuration**: the API reads the trusted list from `EVIDENCE_CUSTODY_TRUSTED_SIGNERS_JSON`
  (see `.env.example`): either an array of keys or `{ "registryVersion": n, "keys": [...] }`. Missing
  means `NOT_CONFIGURED` (signatures are counted, none trusted); a list that does not parse or holds a
  private key means `INVALID` (nothing is trusted). `verified` keeps its meaning: integrity of the
  manifest and the custody chain. Signatures and rules are reported in their own fields.
- **Compatibility**: a verifier from before #2766 hashes the `signature` field too, so it reports
  signed events as hash mismatches. Unsigned events verify the same as before.
- **Not done**: issuing keys to reviewers, enrolment, device or hardware-backed key storage, and a
  published registry. Until a deployer configures a trusted list, every reviewer id is unproven.

### 6.6 Durable audit storage: what changed and what is proposed

Changed (client side, no new infrastructure):

- `recordCustodyEvent()` re-reads the ledger after hashing and retries if another write landed first,
  then reads its own event back. If storage refused the write (full, blocked, private mode), it throws
  `CustodyPersistenceError` instead of keeping the event only in memory.
- `getCustodyPersistenceStatus()` reports `LOCAL_STORAGE`, `CUSTOM_STORAGE` or `MEMORY_ONLY`
  (degraded). The workspace shows the message and offers "Ask the browser to keep this data"
  (`navigator.storage.persist`) and "Download custody backup".
- `createCustodyLedgerBackup()` / `restoreCustodyLedgerFromBackup()`: a restore must pass the hash-chain
  check, is refused when the device has newer events or the two copies fork, and records a `VERIFIED`
  event saying it was restored.
- `importBundleWithCustodyVerification(..., { rejectLedgerConflicts: true })` (used by the workspace)
  refuses an archive whose ledger is older than, or forks from, the one on the device.

Proposed, **not built** (needs a maintainer decision, because ADR Invariant 3 keeps evidence on the
device): a Firestore collection `evidenceCustodyEvents/{bundleId}/events/{sequence}` written only
through an API handler, with create-only security rules (no update or delete), the document id equal
to the sequence number so a second writer for the same sequence fails, the server re-checking the
hash link and governance rules before accepting an event, read access limited to the owner and to
reviewers holding an active consent for the bundle, and attachment bytes never uploaded. Until then,
the backup file is the recovery path.

### 6.7 Access, retention and deletion

- **Roles**: `OWNER` (consent, appeal, correction, deletion), `REVIEWER` (decision), `SUPERVISOR`
  (decision, override), `APPEAL_OFFICER` (appeal outcome), `AUDITOR` (read only).
  `canRolePerform(role, eventType)` is the single permission table.
- **On this device**: bundles are scoped by user id. `getCustodyLedgerForActor()` returns a ledger only
  when the bundle is stored for that user. The ledger map itself is one `localStorage` key for all users
  of the browser (as in #1425); per-user encryption on shared devices is not done.
- **Purpose limitation**: exports for a purpose need the matching consent; the consent scope decides
  whether attachment files leave the device.
- **Deletion of parts**: `deleteEvidenceArtifact()` deletes an attachment file or a redacted view after
  recording a `DELETED` event (artifact, reason, actor, retention policy version, hash of what was
  deleted). The entry and its hashes stay, so the bundle still verifies.
- **Deletion of a bundle**: `deleteBundleWithCustodyRecord()` writes a tombstone first (bundle id, time,
  actor, reason, entry and event counts, final custody hash, manifest seal, and a hash over all of it;
  `verifyDeletionTombstone()` checks it), then deletes the bundle, files, audit records and ledger. If the
  tombstone cannot be saved, nothing is deleted. Anyone holding an exported copy can match its final
  custody hash against the tombstone.
- **Legal hold**: nothing under a pending appeal can be deleted, by hand or by retention.
- **Retention**: `DEFAULT_RETENTION_POLICY` keeps everything until the owner deletes it (limits `null`).
  `evaluateRetention()` lists what a policy makes due (and what is held); `applyRetentionPolicy()` deletes
  it with `DELETED` events that name the policy version.

### 6.8 Reliability, idempotency and manual fallback runbook

- **Idempotency**: any custody event can carry an `idempotencyKey` (8-128 of `A-Z a-z 0-9 . _ : -`).
  Repeating a call with the same key returns the first event; reusing a key for a different step throws
  `IDEMPOTENCY_KEY_REUSED`.
- **Server check with retry**: `verifyBundleWithServerFallback()` posts to
  `/api/verifiable-evidence-bundles` (with the CSRF header), retries `408`, `425`, `429` and `5xx` and
  network errors up to 3 times with 0.5 s, 1 s ... backoff (capped at 5 s, `Retry-After` honoured), and
  otherwise checks the bundle on the device and marks the result `LOCAL_FALLBACK`, `degraded: true`.
- **Degraded storage**: when storage is `MEMORY_ONLY`, the workspace shows an alert. Download a custody
  backup before closing the page, then restore it once storage works.
- **Paper custody (manual fallback)**: when the app cannot be used (no device, no storage, outage), the
  person handling the evidence fills a paper custody form with: form reference (for example
  `CF/2026/0042`), bundle and entry reference, step (captured, annotated, transformed, exported,
  imported, verified), time, pseudonymous actor id and what was done. Consent, review, correction and
  deletion are not done on paper: wait for the app. Once the app is back, copy each line with
  "Copy a paper custody record" (`recordManualCustodyEntry`). The event is marked
  `metadata.manualFallback` with the form reference, the time written on paper and who typed it in, and
  copying the same line twice records it once. `verifyCustodyGovernance()` lists these events and warns
  that they were copied after the fact. Keep the paper form with the case file.
- **Rollback**: remove the `CustodyGovernancePanel` from the workspace and the extra response fields
  from the API. Ledgers written with governance events remain valid #1425 ledgers.

### 6.9 Threat notes

| Threat | What happens |
| :--- | :--- |
| Owner approves their own evidence | Refused when recorded; flagged by `verifyCustodyGovernance()` if written into the ledger by hand; `governanceValid: false` from the API while `verified` stays true. |
| Typed-in reviewer id | Reported as an unsigned decision. Only a signature from a trusted key with the matching actor and role is `TRUSTED`. |
| Signature moved to another event | `DIGEST_MISMATCH`. |
| Stolen signing key | Revoke the key version: all its signatures become `REVOKED_KEY`. |
| Deleting evidence to defeat an appeal | Legal hold while an appeal is pending. |
| Rewriting history by correction | Originals stay in the bundle; the `SUPERSEDED` event links both hashes; forks are refused. |
| Restoring an old backup over newer events | Refused (`LOCAL_IS_NEWER`, `LEDGER_FORK`). |
| Personal data in reasons | Refused by the same guard as every custody event. |

### 6.10 Tests

```bash
npx vitest run src/services/evidenceCustodyGovernance.test.js                # one block per maintainer item (28 tests)
npx vitest run tests/evidence-custody-governance-api.test.js                 # API governance, signatures, concurrency (6 tests)
npx vitest run src/pages/VerifiableEvidenceBundleWorkspace.governance.test.jsx # workspace controls in jsdom (6 tests)
```
