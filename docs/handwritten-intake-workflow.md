# Handwritten application intake at civic counters (#2756)

Counter staff type a paper application into a record, check every field themselves, and the record is kept encrypted on the counter device until it can be sent to the office's server. This builds on the counter intake core merged in #2901 (`src/services/handwrittenCounterIntakeService.js`, documented in [handwritten-counter-intake.md](handwritten-counter-intake.md)). Preprocessing, script detection, post-processing, uncertainty reasons, per-field verification, the audit chain and the offline queue all come from that module and are not repeated here.

No handwriting recogniser is bundled and no recognition accuracy is claimed. The recogniser stays a replaceable component; without one the record opens empty and staff type every field from the paper form. A digitised record never decides, promises or implies eligibility: the core's disclaimer is shown on the page and travels with every record, and the server refuses a record without it.

## Files

| File | What it does |
| --- | --- |
| `src/pages/HandwrittenIntakeWorkspace.jsx` (+ `.css`) | Staff page at `/handwritten-intake` (alias `/counter-intake`) |
| `src/components/handwrittenIntake/*` | Field review, device queue panel, received-records panel (supervisors) |
| `src/data/handwrittenIntakeForms.js` | Synthetic, illustrative form layouts, each tied to a counter of the counter journey (#843) |
| `src/data/handwrittenIntakeStrings.js` | Page text in English, Hindi, Bengali and Tamil |
| `src/services/handwrittenIntakeWorkflow.js` | Payload, server-side checks, roles and office scope, idempotent storage, deletion, retention, audit chain |
| `src/services/handwrittenIntakeSecureQueue.js` | The core's offline queue with AES-GCM sealing, a non-extractable device key and IndexedDB persistence |
| `src/services/handwrittenIntakeClient.js` | HTTP client, in-tab demo client, queue sender, recogniser hook |
| `src/services/handwrittenIntakeMemoryStore.js` | In-memory store (tests, local development, demo mode) |
| `api/_lib/handlers/handwritten-intake.js` | Sync API `/api/handwritten-intake` |
| `api/_lib/handwrittenIntakeStore.js` | Firestore store (Admin SDK transactions) and store selection |

## Data flow

```
paper form at the counter
  -> staff choose the form layout (from their office's counter journey) and its script
  -> core record: recogniser output, or empty fields for typing (no recogniser bundled)
  -> staff save corrections and mark each field as checked, one by one (no "check all")
  -> core complete() + counter context + value-free audit log  = payload
  -> payload checked in the browser with the server's own rules
  -> core offline queue, sealed with AES-256-GCM, stored in IndexedDB
  -> sent to POST /api/handwritten-intake/records when online (idempotent by record id)
  -> server checks again, stores the record and a value-free audit entry in one transaction
  -> device keeps only a status line; values are deleted on the server after the retention period
```

The counter journey page (`/counter-journey`, `/services/:serviceId/counter-journey`) links counter staff to the intake page with `?journey=<id>`, which preselects the matching form layout.

## Roles and office

Roles and office come only from Clerk `publicMetadata`, read on the server:

- `counterIntakeRole`: `counter_staff` or `supervisor`. An app admin without one is a supervisor.
- `counterOfficeId`: an office id from `src/data/civicCounterJourneyData.js` (for example `delhi-south-collectorate`). An app admin without one covers every office (`*`).

| Action | Counter staff | Supervisor |
| --- | --- | --- |
| Type, check and queue records; send and retry | yes | yes |
| See the status of one record of their office | yes | yes |
| List received records of the office (status only, no values) | no | yes |
| Delete the values of a received record (with a reason) | no | yes |
| Run retention now | no | yes |
| Read the audit log | no | yes |
| Delete another account's unsent records from the device | no | yes |

The server only accepts a record for the staff member's own office (`wrong_office`, audited). Staff without a role get `staff_role_required`; without an office, `office_required`.

## The device queue

- **Encryption.** Each payload is sealed with AES-256-GCM through Web Crypto, with a fresh 96-bit IV. The record id is bound in as additional authenticated data, so a ciphertext moved to another item does not decrypt. The algorithm constants and the availability check are reused from `civicDraftSyncExtension.js`.
- **Key.** One AES key per device queue, generated with `extractable: false` and stored as a `CryptoKey` object in IndexedDB. Page scripts can use it but cannot read its bytes, and it cannot be copied to another browser. Nothing has to be typed at the counter.
- **No plaintext fallback.** Without Web Crypto (for example a page not served over HTTPS) the queue does not open and the page does not let staff complete a record. Without IndexedDB the same encrypted queue lives in memory for this page only, and the page says so.
- **What is stored.** Ids, status, attempt counts, times, short error codes and the ciphertext. Values never appear in clear on the device. After a successful send the payload is wiped (core behaviour).
- **Account binding.** The queue records a pseudonymous reference of the account that created it (SHA-256 of the Clerk user id). Another account cannot open a queue that still holds unsent records; a supervisor can delete them from the device. A queue with nothing unsent is reset, with a new key, for the next account.
- **Sign-out.** When the account goes away, the queue and key are dropped from memory. If nothing is unsent, the whole database (key included) is deleted. Unsent records stay encrypted until the same account signs in again or a supervisor deletes them.
- **Cached role.** The role and office from the last successful sign-in check are kept in the queue's `meta` store, so the counter keeps working when the server cannot be reached. The server checks them again on every submission.
- **Demo mode** (no Clerk configured) uses a separate database (`civic_handwritten_intake_demo_v1`) and runs the same server checks in the tab on an in-memory store. Nothing is sent anywhere.

Limits: a non-extractable key protects against reading the key bytes from page script and against copying the stored queue to another browser. It does not protect against code running in this origin while the queue is open, or against someone using the unlocked device and browser profile. Device encryption, a screen lock and staff sign-out are still needed.

## Sending, failures and recovery

- The page sends due records when it opens, every minute, when the browser comes back online, and right after a record is queued. "Send now" also sends records that are still waiting for their next attempt.
- Each record id (`hci-<uuid>`) is the idempotency key. The server stores at most one record per id. The same payload again is answered `200` with `duplicate: true`; a different payload with the same id is refused (`409 idempotency_conflict`).
- Failures are retried with the core's backoff (30 s doubling, capped, 8 attempts). Refusals that a retry cannot fix (`not_verified`, `audit_invalid`, `identity_number_rejected`, `idempotency_conflict`, `wrong_office`, ...) move the record to "Needs a person" at once, with the reason in words.
- A record older than 14 days is no longer sent and is flagged for a person (core behaviour). Staff re-check the paper form, type it again if needed, and delete the old one.

| Interruption | What happens |
| --- | --- |
| Network down while sending | the item stays queued, encrypted, and is retried |
| Server stored the record but the answer was lost | the retry gets `duplicate: true` and the item is marked sent; one record on the server |
| Page closed before sending | the encrypted item is in IndexedDB and is sent the next time the page opens |
| Writing to IndexedDB fails | staff are told; the item stays in the page and is written again on the next change |
| Stored ciphertext changed or its key is gone | never sent; the item needs a person (`unseal_failed`) |
| Server storage down | `503 storage_unavailable`; nothing saved; the item is retried |
| Session expired | `401`; retried after the staff member signs in again (the dispatcher's generic Idempotency-Key cache is deliberately not used, because it would replay the 401) |

## API

All routes but the health check need a Clerk session (Bearer token). Mutations pass through `api/[...path].js`, which applies the CSRF, Origin and CORS policy. Responses are `no-store`; 60 requests a minute per client; bodies up to 64 KB.

| Method and path | Who | Result |
| --- | --- | --- |
| `GET /api/handwritten-intake` | anyone | health, form layouts, disclaimer, retention days, `recogniser: "none"` |
| `GET /api/handwritten-intake/me` | staff | role, office, permissions, storage mode, form layouts of the office |
| `POST /api/handwritten-intake/records` | staff | `{ intakeId, record }`: `201` stored, `200` duplicate |
| `GET /api/handwritten-intake/records/:intakeId` | staff of the office | status of one record, no values |
| `GET /api/handwritten-intake/records` | supervisor | recent records of the office, no values |
| `POST /api/handwritten-intake/records/:intakeId/delete` | supervisor | `{ reason }`: delete the values, keep a tombstone |
| `POST /api/handwritten-intake/retention/run` | supervisor | delete the values of records past retention (at most 200 per run) |
| `GET /api/handwritten-intake/audit-log` | supervisor | value-free audit entries and the chain check |

Errors: `401` no or invalid session, `403` `staff_role_required` / `office_required` / `wrong_office` / `forbidden`, `404` not found, `409` `idempotency_conflict`, `413` body too large, `429` rate limited, `503` `actor_salt_not_configured` or `storage_unavailable`, `400` for the rest (`not_verified`, `invalid_record`, `audit_invalid`, `identity_number_rejected`, ...). Error lists name fields, never values.

### What the server checks

The server does not trust the device. `validateIntakeRecord` checks:

- exact payload shape, a known form layout and version, the disclaimer and the core service version;
- every field present as a string, no control characters, within the core's length limit;
- the counter context matches the layout's journey, counter and office;
- the record's own audit log: only the core's value-free keys, starts with `record_started` and ends with `completed`, and its SHA-256 chain verifies (core `verifyAuditLog`);
- every field has a `verified` event after its last `edited` event (a modified client cannot skip the check);
- no Aadhaar-like or PAN-like number in a non-phone field;
- value-free analytics only.

## Storage

Firestore through the Admin SDK (`FIREBASE_SERVICE_ACCOUNT`), with every step in one transaction: a record and its audit entry are written together or not at all, and concurrent submissions of the same id create one record.

| Collection | Contents |
| --- | --- |
| `handwrittenIntakeRecords/{intakeId}` | values, layout, journey, counter, office, script, counts, value-free analytics, pseudonymous staff reference, payload hash, `receivedAtMs`, `retainUntilMs`, `expireAt` |
| `handwrittenIntakeAudit/{seq}` | value-free hash-chained entries (canonical JSON, so stored key order does not matter) |
| `handwrittenIntakeMeta/auditHead` | the chain head |

All three are server-only in `firebase/firestore.rules` (`allow read, write: if false`). Composite indexes are in `firebase/firestore.indexes.json` (`officeId` + `receivedAtMs` desc; `status` + `retainUntilMs`; `officeId` + `status` + `retainUntilMs`), and `expireAt` has a TTL field override. Without Firestore the API answers `503 storage_unavailable` in production and preview and saves nothing; in local development it uses one in-memory store per process.

Clerk user ids are never stored: staff appear as `stf-` + SHA-256 of `HANDWRITTEN_INTAKE_ACTOR_SALT` and the user id. On the device, the core's `verifiedBy` and audit `staffId` hold a separate unsalted SHA-256 reference of the account id.

## Retention and deletion

| Where | Rule |
| --- | --- |
| Device, unsent | flagged for a person after 14 days; deleted from the device after 30 days (checked when the page opens) |
| Device, sent | payload wiped at once; status line removed after 14 days |
| Device, on request | staff delete one flagged record; a supervisor deletes all intake data on the device; sign-out deletes everything when nothing is unsent |
| Server | values deleted `HANDWRITTEN_INTAKE_RETENTION_DAYS` after receipt (default 90) by "Apply retention now" (`POST /retention/run`); the `expireAt` TTL removes the whole document as a backstop |
| Server, on request | a supervisor deletes the values of one record with a reason (`entered_in_error`, `duplicate_paper_form`, `applicant_request`); a value-free tombstone and an audit entry stay |

Nothing schedules the retention run yet: a supervisor runs it from the page, or a deployment calls it from a scheduled job. The TTL needs the field override deployed (`firebase deploy --only firestore:indexes`). The 90-day default is a placeholder; the office must set the period from its record schedule. See also [DATA_RETENTION.md](DATA_RETENTION.md).

## Configuration

| Setting | Where | Notes |
| --- | --- | --- |
| `HANDWRITTEN_INTAKE_ACTOR_SALT` | server env | required in production and preview, 16+ characters, else `503` |
| `HANDWRITTEN_INTAKE_RETENTION_DAYS` | server env | 1-3650, default 90 |
| `FIREBASE_SERVICE_ACCOUNT` | server env | Firestore; without it production answers `503` |
| `CLERK_SECRET_KEY` | server env | session verification |
| `counterIntakeRole`, `counterOfficeId` | Clerk `publicMetadata` | set by an administrator per staff account |
| Firestore rules, indexes, TTL | `firebase/` | deploy before use |

## Languages and accessibility

- Page text in English, Hindi, Bengali and Tamil (follows the app language; can be switched on the page). The Hindi, Bengali and Tamil text needs review by native speakers before use at a real counter. Missing text falls back to English.
- Uncertainty is shown as words (level and reasons), never colour alone; status uses icons and words.
- Every input has a label; reasons and warnings are linked with `aria-describedby`; identity-number warnings use `role="alert"`; messages are announced through a polite live region; focus moves to the next unchecked field after "Mark as checked".
- Buttons and inputs are at least 44 px high; layout stacks on narrow screens; reduced motion is respected.

## Recogniser interface

`HandwrittenIntakeWorkspace` accepts an optional `recogniser` prop: `{ engine: { name, version }, recognise({ form, formScript }) }` returning `{ engine, fields: [{ key, text, confidence }] }`. When it is missing, throws or returns something malformed, the record opens empty for typing and the page says so. The demo mode's "synthetic sample text" is fixed hand-written text that shows each uncertainty reason; it is not a recogniser and is never used in live mode.

## Threat model

| Threat | Mitigation | Left to the deployment |
| --- | --- | --- |
| Unchecked text submitted | core needs every field verified; the server re-checks the audit chain for a `verified` after each last edit | supervisor sampling against paper forms |
| Records read on a shared or lost device | AES-256-GCM, non-extractable key, wipe after send, deletion on sign-out | device encryption, screen lock, managed browser profile |
| Another staff member sends or reads someone's queue | queue bound to the account; other accounts are refused | |
| Ciphertext tampering or swapping | GCM tag plus record id as additional data; never sent, flagged for a person | |
| Duplicate records after reconnects | record id is the idempotency key, checked in one transaction | |
| Role or office forged by the browser | role and office only from Clerk metadata on the server | metadata administration |
| Cross-site submission | dispatcher CSRF and Origin checks | |
| Identity numbers typed into fields | warning on the page; server refuses Aadhaar-like and PAN-like values | staff training |
| Staff identity in stored data | salted pseudonymous references; no Clerk ids | salt management |
| Audit log tampering | hash chain on the device record and on the server log | anchor the head off-site |
| Eligibility inferred from the record | disclaimer on every record; no eligibility logic | |

## Tests

```
npx vitest run src/services/handwrittenCounterIntakeService.test.js src/services/handwrittenCounterIntakeService.persistence.test.js
npx vitest run src/services/handwrittenIntakeWorkflow.test.js src/services/handwrittenIntakeSecureQueue.test.js src/services/handwrittenIntakeClient.test.js
npx vitest run api/_lib/handwrittenIntakeStore.test.js tests/handwritten-intake-api.test.js src/pages/HandwrittenIntakeWorkspace.test.jsx
```

The secure queue tests use Node's real Web Crypto and an in-memory IndexedDB double (`tests/helpers/fakeIndexedDb.js`). The Firestore store tests use a transactional double (`tests/helpers/handwrittenIntakeFirestore.js`), not the emulator. The Firestore rules case is in `firebase/emulator/firestore-rules.test.mjs` (`npm run rules:test`, needs the emulator). All test data is synthetic.

## Limits

- No recogniser and no accuracy figures. Form layouts are illustrative, not official forms.
- The retention run is not scheduled, and the Firestore TTL and indexes must be deployed.
- Offline reload of the page itself depends on the app shell and the sign-in library being cached by the browser; this change does not add a service worker.
- Only one record can be open at a time, and an open record is not saved until it is completed: closing the page loses it (the paper form is still there).
- Translations need native-speaker review. No screen-reader test with real users has been done.
