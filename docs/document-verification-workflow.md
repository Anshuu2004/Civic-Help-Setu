# Document verification workflow over the transparency log (#2757)

This change wires the transparency-log core from PR #2912 (`src/services/documentTransparencyLogService.js`, described in `docs/document-transparency-log.md`) into the app. It does not add a second hash registry or Merkle tree: every append, proof, signed head, status and verification goes through that core, which is unchanged.

The log stays OPTIONAL. The issuing office's usual verification process is the source of truth. When the log, its keys or the browser's Ed25519 support are unavailable, the citizen page says so and points to that process.

All offices, documents, accounts and keys in this repository are SYNTHETIC. No real issuer, key or record is included.

## Pieces

| Piece | File |
| --- | --- |
| Workflow (roles, validation, persistence, signed heads, lookups, mirror sync) | `src/services/documentVerificationWorkflow.js` |
| In-memory store (development, demo, tests) | `src/services/documentTransparencyLogMemoryStore.js` |
| Firestore store (production) | `api/_lib/documentTransparencyLogStore.js` |
| Signing-key loading and checks | `api/_lib/documentLogSigning.js` |
| API handler | `api/_lib/handlers/document-verification.js`, routed by `api/[...path].js` |
| Tree-head comparison for monitors | `src/services/documentLogMonitor.js` |
| Browser client, local hashing, demo client, citizen check | `src/services/documentVerificationClient.js` |
| Citizen page | `src/pages/DocumentVerificationWorkspace.jsx` (`/document-verification`, `/verify-document`) |
| Issuer and admin dashboard | `src/pages/DocumentIssuerWorkspace.jsx` (`/document-verification/issuers`, `/document-issuer-dashboard`) |
| Issuers and document types (synthetic) | `src/data/documentVerificationIssuers.js` |
| Interface text (en, hi, bn, ta) | `src/data/documentVerificationStrings.js` |
| Tools | `scripts/document-log-keygen.mjs`, `scripts/document-log-monitor.mjs`, `scripts/document-log-mirror-sync.mjs` |

The pages have no navbar link. They are linked from the document authenticity guide (`/document-authenticity`, new "Check a file against its issuer's record" section) and from the vault's document preview ("check the original file against the issuer's record").

## Data flow

```
issuer's browser: file --SHA-256 (Web Crypto)--> fingerprint --POST /issue (session, CSRF)--> API
API: role check -> PII check -> core log append -> Firestore (transaction at the next seq) -> sign new head
citizen's browser: file --SHA-256--> fingerprint --GET /lookup?prefix=<first 4 hex>--> proof bundles + signed head
citizen's browser: core verifyProofBundle(bundle, signed head, public keyring) -> valid / revoked / replaced / unknown / stale
monitor: GET /head, /consistency on primary and mirror -> compareTreeHeads -> consistent / lagging / stale / inconsistent
```

The file never leaves the device. For a check, only the first 4 hex characters of the fingerprint are sent, and the server answers with every record under that prefix (at most 16, with a `truncated` flag; the client then asks again with 8 and finally 64 characters). The server cannot tell which document was checked.

## API

Public and read-only (no sign-in, nothing personal stored or returned): `GET /api/document-verification` (health, mode, issuers, document types, reason codes), `/keys`, `/head`, `/lookup?prefix=`, `/consistency?from=&to=`, `/export?from=&limit=` (at most 500 entries), `/checkpoints?from=&limit=`.

Signed in (Clerk session token as `Authorization: Bearer`): `GET /me`, `/records`, `/audit`; `POST /issue`, `/revoke`, `/replace`, `/key-rotation`.

Every response has `Cache-Control: no-store`. Requests are rate limited (60 a minute per client, `429` with `Retry-After`). Bodies over 4000 characters are refused. POSTs go through the app's request-security wrapper (Origin check and CSRF double-submit token), like every other route in `api/[...path].js`.

| Status | Codes |
| --- | --- |
| 400 | `invalid_body`, `invalid_entry` (with `errors`), `personal_data_rejected`, `invalid_prefix`, `invalid_range`, `invalid_path` |
| 401 | `authentication_required`, `invalid_token` |
| 403 | `log_role_required`, `forbidden`, `issuer_not_registered`, `issuer_suspended`, `synthetic_issuer_not_allowed` |
| 404 | `not_found`, `unknown_document` |
| 405 | `method_not_allowed`, `read_only_mirror` |
| 409 | `already_issued`, `bad_state`, `conflict` |
| 429 | `rate_limited` |
| 503 | `storage_unavailable`, `signing_unavailable`, `log_integrity_error`, `signing_misconfigured`, `actor_salt_not_configured`, `issuer_registry_invalid`, `log_id_invalid`, `no_signed_head`, `log_full` |

## Roles

The role comes only from server-side Clerk metadata: `publicMetadata.documentLogRole` (`issuer`, `log_admin`, `auditor`) and, for issuers, `publicMetadata.documentIssuerId`. Nothing in a request body can set a role. An app administrator without a log role gets read-only `auditor` access.

| Role | Can |
| --- | --- |
| `issuer` | see its own office's records; issue under its own office; revoke or replace its own office's documents |
| `log_admin` | see all records and the audit trail; revoke or replace any document; record a key rotation. Cannot issue |
| `auditor` | see all records and the audit trail. Cannot write |

The core enforces the same rules again (issuer can only touch its own documents). Every write and every refused write goes to the audit trail (`documentLogAudit`) with the action, outcome, code and entry number.

People are never named in the log. Each entry and audit event carries `act-` plus 24 hex characters of SHA-256 over a server-side salt (`DOCUMENT_LOG_ACTOR_SALT`) and the account id. The log operator, who holds the salt, can trace an entry to an account; the public cannot. Without a salt of at least 16 characters a deployed server refuses signed-in routes (`actor_salt_not_configured`).

## Rules for entries

- Issue and replace need `nonceAttested: true`: the office confirms the document carries a random number of at least 128 bits, so its fingerprint cannot be guessed by hashing candidate documents. This is a policy statement by the office; the server cannot check it.
- Only known fields are accepted. Field names that suggest personal data or document contents (`name`, `phone`, `email`, `aadhaar`, `pan`, `address`, `dob`, `file`, `content`, `base64` and similar, at any depth) are refused with `personal_data_rejected`, as are e-mail addresses, long numbers, PAN-like and Aadhaar-like strings in `reasonText` and `ref`. Refused values are never echoed back.
- Revoke and replace need a reason code from the core's list and a short public text. The text must not describe a person.
- A retried request that already succeeded returns the stored entry with `duplicate: true` and changes nothing.
- A suspended office cannot issue. Synthetic offices cannot write on a deployed server unless `DOCUMENT_LOG_ALLOW_SYNTHETIC_ISSUERS=true` is set on purpose (for a staging deployment).

## Storage

Firestore collections, all server-only (`firebase/firestore.rules` denies every client read and write; covered by `firebase/emulator/firestore-rules.test.mjs`):

| Collection | Content |
| --- | --- |
| `documentLogEntries` | one document per entry, keyed by zero-padded sequence number: `seq, entry, by, loggedAt, leafHash, issuerId` |
| `documentLogCheckpoints` | signed tree heads, in order |
| `documentLogMeta/state` | `size`, `checkpointCount`, latest checkpoint |
| `documentLogAudit` | audit events (no account ids) |

A new entry is written in a transaction that only succeeds at the next sequence number, so two server instances cannot both write entry N. The loser re-reads and retries (up to 3 times, then `409 conflict`). A new signed head is never older or smaller than the stored one.

On start, the server replays every stored entry through the core with the stored time and checks that each recomputed leaf hash matches the stored one. Any mismatch, gap or a stored head whose root does not match the replay stops the server with `503 log_integrity_error`, so an edited database is not served. After that, each request reads only the entries added since.

Development and tests use the in-memory store. A deployed server (`NODE_ENV=production`, or `VERCEL_ENV` set to `production` or `preview`) without Firestore answers `503 storage_unavailable` and never falls back to memory. The composite index `documentLogEntries (issuerId ASC, seq DESC)` is in `firebase/firestore.indexes.json`.

## Signing-key custody

- The private key is an Ed25519 JWK in `DOCUMENT_LOG_SIGNING_KEY`, set in the hosting provider's secret store (or a secret manager that injects it as an environment variable). It is imported as non-extractable and never logged or returned. `createSigner` in `loadDocumentLogKeys` is the hook for a KMS or HSM that signs without exposing the key.
- The public keyring is `DOCUMENT_LOG_PUBLIC_KEYRING`, a JSON array of `{ keyId, publicKeyHex, validFrom, validTo?, compromisedFrom? }`, served at `GET /keys` with a short fingerprint of each key.
- On load the server checks that the private key's id is in the keyring with the same public key, then signs and verifies a probe message. Every new head is verified against the keyring before it is stored. Any failure disables writes (`signing_key_not_in_keyring`, `signing_key_invalid`, `signing_key_probe_failed`, `signing_misconfigured`) instead of publishing heads nobody can verify.
- A deployed server without a key does not write (`signing_unavailable`). Only in development, the server makes an ephemeral key and says so (`ephemeral: true`; the citizen page shows "Development or demo key").
- Verifiers should not trust `/keys` from the same server alone. The app can pin the published keyring at build time with `VITE_DOCUMENT_LOG_PUBLIC_KEYS` (public keys only); the citizen page then uses the pinned keys and warns when the server's keys differ. Offices should also publish the key fingerprints on their official website and at the counter.
- Generate keys with `node scripts/document-log-keygen.mjs <keyId>` on a trusted machine. It prints the private JWK and the public keyring entry and writes nothing to disk. No real keys are committed; the tests generate keys per run.

### Rotation (planned)

1. Generate the new key. Add its public entry to `DOCUMENT_LOG_PUBLIC_KEYRING` (and `VITE_DOCUMENT_LOG_PUBLIC_KEYS`) with `validFrom` at the switch time, and set `validTo` on the old entry to the same time. Publish the new fingerprint on the official channels. Deploy.
2. Replace `DOCUMENT_LOG_SIGNING_KEY` with the new private key. Deploy. The server refuses to start signing if the new key is not in the keyring.
3. A log administrator records the rotation on the dashboard (or `POST /key-rotation`). The server checks that the new key is in the keyring with the same public key.
4. Delete the old private key from the secret store. Keep the old public entry in the keyring forever: heads it signed stay verifiable.

The API test "follows the rotation procedure" runs these steps.

### Recovery

- Lost key (not leaked): rotate as above. Earlier heads stay valid. Nothing in the log needs rewriting.
- Leaked or suspected key: set `compromisedFrom` on the old keyring entry to the earliest time the key may have been exposed, rotate at once, and record the rotation. The core rejects heads signed with that key at or after `compromisedFrom`. Re-sign the current tree with the new key (the next request does this). Heads signed between the leak and `compromisedFrom` are a policy question: if in doubt, set `compromisedFrom` earlier, and compare with the heads that independent mirrors and monitors kept.
- Lost database: restore from a backup or a mirror (`scripts/document-log-mirror-sync.mjs` against the backup copy). The server replays and checks every entry and refuses a history that does not match the signed heads. Never "fix" an entry in place; that is exactly what the checks are designed to catch.
- Keep at least two people on the secret store, with access logged, and the keygen machine offline.

## Read-only mirrors and monitoring

A mirror is the same app deployed with `DOCUMENT_LOG_MODE=mirror`, its own Firestore project and the published keyring, and no signing key. It serves the public read endpoints and refuses every write (`405 read_only_mirror`). `node scripts/document-log-mirror-sync.mjs --primary <url>` runs on the mirror operator's side on a schedule: it fetches the primary's signed heads, checks their signatures and log id, refuses heads that go back in size or time, fetches the new entries, replays the whole history through the core, and stores the entries only if every signed root matches its own replay. A rewritten history is reported as `fork_detected` and nothing is stored.

`node scripts/document-log-monitor.mjs --primary <url> --mirror <url> [--keyring published.json]` compares two views with `compareTreeHeads`: both heads must verify against the published keyring, belong to the same log, and the smaller must be a prefix of the larger (core consistency proof). It reports `consistent`, `lagging` (mirror behind by up to 1000 entries or 6 hours), `stale` (a head older than 24 hours), `inconsistent` (different roots at the same size, or the newer tree is not an extension: a possible fork) or `unverifiable`/`unreachable`, and exits 0, 1 or 2 for alerting. Run it from an account the log operator does not control.

The citizen page compares with a mirror when `VITE_DOCUMENT_LOG_MIRROR_URL` is set, and shows "The log copies do not agree" (never "forged") when the views are inconsistent. The page reads the mirror with plain GET requests (no custom headers, no credentials), but a mirror on another origin still needs two settings: the app's Content-Security-Policy `connect-src` (in `vercel.json`) must list the mirror's origin, and the mirror deployment must allow the app's origin for CORS (`APP_ALLOWED_ORIGINS`). Neither is set in this change, because no mirror exists yet.

## Issuers and document types

`src/data/documentVerificationIssuers.js` holds three SYNTHETIC offices (`demo-municipal-office-a`, `demo-revenue-office-b`, and a suspended `demo-closed-office-c`), each labelled "(synthetic)", with no contact details and no source. The document types (birth, death, residence, income and caste certificates, trade licence, property tax receipt) are generic categories, not a statement that any office issues them under this log.

A deployment supplies its real registry in `DOCUMENT_VERIFICATION_ISSUERS_JSON`. The server validates it and refuses to start with an invalid one (`503 issuer_registry_invalid`): every non-synthetic office needs `source.url` on an official `https://*.gov.in` or `*.nic.in` site, the day it was checked and the publishing authority; a published `conventionalChannel.url` must also be official. No real office is listed here because none has agreed to publish fingerprints, and listing one would suggest it has.

## Accessibility and languages

Both pages use labelled controls, fieldsets and legends, visible focus, 44 px touch targets, wrapping for long fingerprints and tables in focusable scroll regions. Results and errors are announced (`role="status"` and `role="alert"`), and focus moves to the result heading after a check. Text is in English, Hindi, Bengali and Tamil, follows the app language when the page runs inside the language provider, and has its own language picker. The wording never calls an unknown or stale result forged; every result other than a current record shows how to confirm with the office.

## Privacy, retention and legal review

- Public: fingerprints, office ids, document types, issue dates, times, coded reasons, reason texts, pseudonymous actor references and signed heads. Private to the operator: the salt that links an actor reference to an account, and the audit trail.
- Never collected: files, document contents, names, contact details, ID numbers. The server refuses them.
- A revoked fingerprint is public forever. Reason texts must not describe a person; staff guidance and periodic review of reason texts are needed.
- Fingerprints of low-entropy documents can be guessed if the office skips the nonce. This is an office policy commitment (`nonceAttested`), not something the server can check.
- Retention: log entries and signed heads are append-only by design and cannot be deleted without breaking every later proof. Before any real use, a legal review must decide whether any erasure duty (for example under the Digital Personal Data Protection Act, 2023) can apply to a fingerprint and reason text, and document the answer. The audit trail has no automatic expiry yet; the operator should set a retention period (for example the office's record-retention schedule) and delete older audit events with a scheduled job.
- Lookup privacy: a 4-character prefix narrows a check to about 1/65536 of the log. With a very small log, a prefix can still point at one record; that is acceptable only because entries are public anyway.
- Needed before production: a privacy impact assessment, legal review of the wording ("a technical check, not a legal decision"), agreement with each office on what it publishes, and a decision on who runs the independent monitors.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `DOCUMENT_LOG_SIGNING_KEY` | server secret | Ed25519 private JWK with `kid` |
| `DOCUMENT_LOG_SIGNING_KEY_ID` | server | optional key id override |
| `DOCUMENT_LOG_PUBLIC_KEYRING` | server | JSON array of public keyring entries |
| `DOCUMENT_LOG_ACTOR_SALT` | server secret | at least 16 random characters, stable across instances |
| `DOCUMENT_LOG_ID` | server | log id signed into every head (default `civic-doc-log-dev`) |
| `DOCUMENT_LOG_HEAD_REFRESH_MINUTES` | server | re-sign the head at least this often (default 60) |
| `DOCUMENT_LOG_MODE` | server | `mirror` for a read-only mirror |
| `DOCUMENT_VERIFICATION_ISSUERS_JSON` | server | issuer registry (validated) |
| `DOCUMENT_LOG_ALLOW_SYNTHETIC_ISSUERS` | server | `true` only on a staging deployment |
| `FIREBASE_SERVICE_ACCOUNT` | server secret | existing Firestore admin credentials |
| `VITE_DOCUMENT_LOG_PUBLIC_KEYS` | build, public | pinned public keyring for the citizen page |
| `VITE_DOCUMENT_LOG_MIRROR_URL` | build, public | https URL of an independent mirror's `/api/document-verification` |

Never put a private key or the salt under a `VITE_` name.

## Limits and measured scale

Measured with `tests/document-verification-scale.test.js` on a developer laptop (Node 24, in-memory store):

| Records | Cold rebuild from storage | Mirror sync of the whole log | Inclusion proof | Consistency proof |
| --- | --- | --- | --- | --- |
| 5000 | under 1 s | under 1 s | at most 13 hashes | at most 26 hashes |
| 99999 | about 9 s | about 10 s | at most 17 hashes | at most 34 hashes |

- The core caps a log at 100000 entries (`DEFAULT_CONFIG.maxEntries`); after that writes fail with `503 log_full`. A real deployment needs a rollover plan (a new log id per period, with the old log kept read-only).
- The rebuild cost is linear in the log size and is paid once per server instance (serverless cold start). Beyond a few tens of thousands of entries a snapshot of the replayed state, or a long-running server, is advisable.
- Lookups return at most 16 bundles; export pages at most 500 entries.

## Threats added by this layer

| Threat | Mitigation | Remaining risk |
| --- | --- | --- |
| Someone edits Firestore directly | replay and leaf-hash check at load, signed heads, mirrors and monitors | detected, not prevented; service stops with `log_integrity_error` until restored |
| Stolen session of an issuer | role from server metadata only, per-office ownership, audit trail, rate limit | the attacker can issue or revoke for that office until the session is revoked |
| Forged request from another site | Origin check and CSRF token on POST (tested), Bearer token required | none known |
| Signing key misconfigured | key must be in the published keyring; probe and per-head verification | none known |
| Server serves a split view | pinned keys, mirror comparison on the citizen page, independent monitor | a citizen without a mirror configured sees one view |
| Personal data typed by staff | field and pattern checks | free text can still hold a name; staff guidance and review |

## Not done here

- No real issuer, document type mapping or office agreement; the registry is synthetic.
- No deployed primary, mirror or monitor; the mirror and monitor scripts were tested in-process only.
- No KMS or HSM integration (the `createSigner` hook is there).
- No Firestore emulator run in this change (the rules test was added; the store is tested against a fake with the same query and transaction rules).
- No native-speaker review of the Hindi, Bengali and Tamil text, and no manual screen-reader test.
- No legal or privacy review.
