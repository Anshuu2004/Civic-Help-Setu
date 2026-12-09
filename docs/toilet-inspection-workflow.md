# Public toilet inspection workflow (#2746)

Status: wired. Staff fill in a checklist, a supervisor confirms or corrects it, confirmed problems
become maintenance tickets, and maintenance staff update ticket status. Page `/toilet-inspections`,
API `/api/toilet-inspections`, Firestore storage. Last verified: 2026-12-09.

This builds on the inspection service merged for #2726 (`src/services/toiletInspectionService.js`, see
[public-toilet-inspection-assistant.md](public-toilet-inspection-assistant.md)). The service is not
copied or rewritten. Its scoring, roles, validation and audit helpers are used as they are, and it was not
changed.

There is no photo capture and no image analysis. The checklist is the only input. Scores and tickets come
from fixed rules, and a person confirms every inspection before anything happens.

## Data flow

```
inspector: checklist form (5 items, optional note)
  -> POST /api/toilet-inspections/inspections        status "submitted", provisional score only
       supervisors in the jurisdiction get an in-app notification
supervisor: review queue (not their own inspections)
  -> POST /api/toilet-inspections/inspections/:id/review
       reject  -> status "rejected", reason required, no tickets
       confirm -> final states (corrections allowed, reason required for corrections)
                  computeScore on the final states
                  one ticket per item at or below the ticket level
                  inspector and maintenance get in-app notifications
maintenance: ticket list
  -> POST /api/toilet-inspections/tickets/:id/status open -> in_progress -> done
       supervisors get an in-app notification
everyone with view rights: facility conditions, score history, open tickets
auditor: hash-chained audit log with a chain check
```

Each POST step runs in one store transaction. The inspection, its tickets, its notifications and its audit
entries are saved together or not at all.

## What is reused and what is new

Reused from `toiletInspectionService.js`, unchanged: `DEFAULT_SCORING`, `DEFAULT_POLICY`,
`ROLE_PERMISSIONS`, `computeScore`, `validateScoringConfig`, `scoringConfigHash`, `sanitizeNote`,
`findForbiddenContent`, `isOpaqueId`, `parseIsoUtc`, `sha256Hex`, `stableStringify`, `verifyAuditChain`,
`createMessageCatalog`, `MESSAGES` and `createOfflineQueue` (with its retry schedule). The ticket rule is
the same as the service's `createTickets`: an item whose confirmed state value is at or below
`ticketAtOrBelow` gets a ticket, and critical states get priority `urgent`.

The service's draft format expects photos for every item, and its `createWorkflow` is an in-memory
object. Neither fits a checklist-only API with storage, so a thin layer sits on top:

| File | Purpose |
| --- | --- |
| `src/services/toiletInspectionWorkflow.js` | checklist validation, review, ticket updates, notifications, audit chaining, the workflow over a store |
| `src/services/toiletInspectionMemoryStore.js` | in-memory store with the same interface as the Firestore store |
| `api/_lib/toiletInspectionStore.js` | Firestore store and the store selector |
| `api/_lib/handlers/toilet-inspections.js` | HTTP handler, sign-in check, rate limit |
| `src/services/toiletInspectionClient.js` | browser client for the API, and the demo client |
| `src/pages/ToiletInspectionWorkspace.jsx` | the page |

### Why `publicToiletStore.js` is not reused

`api/_lib/publicToiletStore.js` is the moderation queue for anonymous citizen reports (#758, #1126). It
has a different record type (a citizen report with an idempotency key and a moderation status) and a
different lifecycle. Inspections need staff identities, a review step, tickets linked to the inspection,
notifications and a hash-chained audit log, written together in one transaction. Putting these in the
citizen store would mix two access models in one place. The new store follows the same patterns
(`getFirestoreAdmin`, transactions, idempotent create, no memory fallback in production) and reuses its
`ToiletStoreError` class.

## Checklist

The items, weights and state values come from `DEFAULT_SCORING` (version `toilet-scoring/1`).

| Item | Weight | States (value) | Critical |
| --- | --- | --- | --- |
| Water availability | 0.25 | available (1), intermittent (0.5), none (0) | none |
| Broken fixtures | 0.20 | intact (1), minor_damage (0.6), broken (0.1) | - |
| Cleanliness | 0.30 | clean (1), acceptable (0.6), dirty (0.1) | - |
| Accessibility | 0.15 | accessible (1), partial (0.5), not_accessible (0) | not_accessible |
| Lighting | 0.10 | good (1), dim (0.5), none (0) | - |

A submission is `{ inspectionId, facilityId, startedAt, states, note?, schemaVersion?,
deviceClockOffsetSeconds? }`. All five items are required. Unknown fields are rejected, and `photos` gets
the message "photos are not accepted: use the checklist only". `startedAt` must not be in the future or
more than 14 days old (`DEFAULT_POLICY.maxDraftAgeDays`). The note is optional, at most 500 characters, and
is checked by `sanitizeNote` plus a PAN check.

## Scoring and tickets

Score = sum of weight x state value, as a percentage. Grades: `good` from 75, `fair` from 50, `poor` below
that, and `critical_attention` whenever a critical state is present. The submitted states give a
provisional score that is shown as "not final". Only the score computed from the confirmed states counts.
It is saved with the scoring config version and its SHA-256.

Tickets are created only when a supervisor confirms, one per item at or below 0.5:

| Confirmed state | Ticket | Priority |
| --- | --- | --- |
| water none | yes | urgent |
| water intermittent | yes | normal |
| fixtures broken | yes | normal |
| cleanliness dirty | yes | normal |
| accessibility not_accessible | yes | urgent |
| accessibility partial | yes | normal |
| lighting none or dim | yes | normal |
| any other state | no | - |

Ticket ids are derived from the inspection id and the item, so a ticket cannot be created twice.

## Roles and jurisdiction

| Role | Can do |
| --- | --- |
| inspector | submit inspections, see their own inspections, see facilities |
| supervisor | submit, see all inspections in the jurisdiction, confirm or reject, see tickets and facility history |
| maintenance | see and update tickets in the jurisdiction |
| auditor | see all inspections, facility history and the audit log; cannot change anything |

The role and the jurisdiction are read on the server from Clerk `publicMetadata`, which the browser
cannot change:

```json
{ "role": "citizen", "toiletInspectionRole": "inspector", "jurisdiction": "demo-ward-a" }
```

- `toiletInspectionRole` must be one of the four roles. Otherwise the account has no inspection role and
  every call except the public health check gets `403 staff_role_required`.
- An app admin (`role: "admin"`) without `toiletInspectionRole` acts as supervisor.
- `jurisdiction` limits what the account can see and change. An admin without one gets `*` (all). Other
  staff without one see nothing. A request for a record in another jurisdiction gets
  `403 wrong_jurisdiction` and is audited.

## Review rules

- Only a `submitted` inspection can be reviewed. A second review gets `409 already_reviewed`.
- A supervisor cannot review their own inspection (`403 self_review_not_allowed`, audited).
- Confirm requires a final state for all five items. If any final state differs from the submitted one,
  the change is recorded as a correction (item, reported, final) and a reason of at least 5 characters is
  required.
- Reject requires a reason and creates no tickets.
- Nothing is automatic: no ticket, score or notice exists for an inspection that nobody confirmed.

## Ticket lifecycle

`open -> in_progress -> done`, or `open -> done`. `done` is final. Each change is stored in the ticket's
history (status, time, staff ref, optional note), up to 50 entries. A change that is not allowed gets
`409 bad_state`, and a change to the current status gets `409 no_change`.

## Notifications

In-app only, shown on the page. There is no email, SMS or push delivery, and no read or unread state.

| Event | Who is told |
| --- | --- |
| inspection submitted | supervisors in the jurisdiction |
| inspection confirmed or rejected | the inspector who submitted it |
| ticket created | maintenance in the jurisdiction |
| ticket status changed | supervisors in the jurisdiction |

Notifications carry ids, the item, the state and counts. They do not carry notes.

## API

All routes are under `/api/toilet-inspections`, go through the shared dispatcher (Origin check, CSRF token
for POST, CORS) and send `Cache-Control: no-store`. The rate limit is 60 requests per minute per client.
Bodies are JSON, at most 8000 characters. Signed-in routes need `Authorization: Bearer <Clerk session
token>`.

| Method and path | Who | Result |
| --- | --- | --- |
| `GET /` | anyone | health, checklist and scoring config; no records |
| `GET /me` | staff | role, jurisdiction, permissions, storage mode |
| `GET /facilities` | staff | facilities in scope; with summaries for supervisor and auditor |
| `GET /facilities/:id/history` | supervisor, auditor | latest confirmed condition, score history, tickets |
| `GET /inspections?status=&facilityId=&limit=` | inspector (own), supervisor, auditor | list, newest first |
| `GET /inspections/:id` | as above | the inspection and its tickets |
| `POST /inspections` | inspector, supervisor | 201 created, 200 for an exact resend, 409 `conflict` for the same id with different content |
| `POST /inspections/:id/review` | supervisor | `{ decision: "confirm" \| "reject", finalStates?, note? }` |
| `GET /tickets?status=&facilityId=&limit=` | maintenance, supervisor, auditor | list, newest first |
| `POST /tickets/:id/status` | maintenance | `{ status: "in_progress" \| "done", note? }` |
| `GET /notifications?limit=` | staff | notifications for the caller's role and jurisdiction, and for the caller |
| `GET /audit-log?limit=` | auditor | latest entries and the result of the chain check |

Errors are `{ ok: false, code, error, errors? }`. Status codes: 400 invalid input or
`personal_data_rejected`, 401 not signed in or `invalid_token`, 403 `staff_role_required`, `forbidden`,
`wrong_jurisdiction` or `self_review_not_allowed`, 404 `not_found`, 405 other methods, 409 `conflict`,
`already_reviewed`, `bad_state` or `no_change`, 429 `rate_limited`, 503 `storage_unavailable` or
`authentication_not_configured`.

## Privacy

- Records, tickets, notifications and audit entries hold a staff reference (`stf-` plus letters), not the
  Clerk account id. The reference is derived from a SHA-256 of the account id, so it is pseudonymous, not
  anonymous: someone who has the account id can recompute it.
- Request bodies are scanned before use. Personal keys (name, phone, mobile, email, address, Aadhaar,
  contact, birth, gender, caste, religion, selfie) and the core service's value checks (phone numbers,
  email addresses, identity numbers, data URIs) give `400 personal_data_rejected`. Notes are also checked
  for PAN numbers.
- Audit entries hold the event type, staff ref, role, record id and counts. They do not hold notes.
- No information about facility users is collected.
- The demo uses synthetic facilities (`TF-DEMO-A1`, `TF-DEMO-A2`, `TF-DEMO-B1`) and synthetic staff.

## Audit log

Every step, and every denied request, adds an entry hashed onto the previous one (`seq`, `prevHash`,
`hash`), in the format `verifyAuditChain` from the core service checks. The audit-log route returns the
latest entries and checks the links inside that window. An external anchor is not included; anchor the
latest hash if one is needed.

## Storage

| Collection | Content |
| --- | --- |
| `toiletInspections` | inspections, document id = inspection id |
| `toiletMaintenanceTickets` | tickets, document id = ticket id |
| `toiletInspectionNotifications` | in-app notifications |
| `toiletInspectionAudit` | audit entries, document id = sequence number padded to 12 digits |
| `toiletInspectionMeta/auditHead` | latest audit sequence number and hash |

The composite indexes for the list queries are in `firebase/firestore.indexes.json`. A test checks that
every query the store can make has an index. All five collections are server only: the Admin SDK writes
them, and `firebase/firestore.rules` refuses every browser read and write with an explicit
`allow read, write: if false` block for each (listed in [FIREBASE_RULES.md](FIREBASE_RULES.md), with an
emulator test case).

Without Firestore (no `FIREBASE_SERVICE_ACCOUNT`):

- production and preview (`NODE_ENV=production`, or `VERCEL_ENV=production` or `preview`): every
  signed-in route answers `503 storage_unavailable` and nothing is saved. There is no silent fallback.
- anything else (local development, tests): one in-memory store per server process. Data is lost when
  the process stops, and `GET /me` reports `storage: "memory"`.

## The page

`/toilet-inspections` (also `/public-toilet-inspections`) shows only the sections the role can use:
checklist form, review queue, facility conditions and history, tickets, notifications and the audit log.

- Live mode, when Clerk is configured: the page calls the API with the session token.
- Demo mode, when Clerk is not configured: the same workflow runs inside the browser tab with synthetic
  facilities, synthetic seed data and a role selector. Nothing is sent to a server.
- Offline: in live mode a submission that fails with a network error is kept in local storage
  (`civic_toilet_inspection_queue_v1`, deleted by "Clear my data") and sent again when the browser is online, using the core
  service's retry schedule. The page must have loaded once while online to get the facility list. A
  resend of the same inspection is accepted once. A changed resend is reported as a conflict for a
  supervisor to look at.
- Accessibility: each checklist item is a fieldset with a legend and labelled radio buttons, hints are
  linked with `aria-describedby`, results are announced in a status region and errors as alerts, buttons and inputs are at least
  44 px high, and wide tables scroll inside a focusable region. Checked in Chromium at 1280 px and 390 px
  wide: no horizontal page scroll, no unlabelled controls, keyboard order follows the form.

## Setup

| Variable | Needed for |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Firestore storage (server) |
| `CLERK_SECRET_KEY` | checking session tokens (server); without it signed-in routes answer `503 authentication_not_configured` |
| `VITE_CLERK_PUBLISHABLE_KEY` | live mode in the browser; without it the page runs in demo mode |

Deploy the indexes with `firebase deploy --only firestore:indexes` (from the `firebase/` folder), then set `toiletInspectionRole` and
`jurisdiction` in each staff member's Clerk `publicMetadata`.

The facility list is the synthetic `DEMO_FACILITIES`. A deployment passes its own list
(`{ id, label, jurisdiction }`) with `createToiletInspectionsHandler({ facilities })`.

## Tests

```
npx vitest run src/services/toiletInspectionWorkflow.test.js
npx vitest run api/_lib/toiletInspectionStore.test.js
npx vitest run tests/toilet-inspections-api.test.js
npx vitest run src/pages/ToiletInspectionWorkspace.test.jsx
npx vitest run src/services/toiletInspectionService.test.js
```

The API tests cover requests without a token, accounts without an inspection role, each role trying an
action it does not have, wrong jurisdiction, self-review, invalid and oversized bodies, personal data,
photos, conflicts, the full flow through confirmation and ticket updates, and routing through the
dispatcher with the Origin and CSRF checks. The store tests run the same contract against the memory
store and a Firestore fake.

## Limits

- Lists return the newest 100 items at most, with no paging. Facility summaries look at the newest 200
  inspections and tickets in the jurisdiction.
- Filtering by jurisdiction, facility and status together would need one more Firestore index; the API
  does not send that combination.
- Ids are 1 to 64 letters, digits, `-` and `_`, and must not contain 10 or more digits in a row (a `-`
  between digits does not break the run): the core service's phone-number check rejects such values. The
  page and the demo create ids from letters only.
- The audit log is one chain for all jurisdictions. An auditor sees entries from every jurisdiction; the
  entries contain no notes or account ids.
- The rate limiter is per server instance.
- Messages are English only, through the core service's message catalog.
- No retention job. The core service's retention helpers are not applied to stored records yet.
- The facility list is synthetic until a registry is connected.
- Calling the default export of `api/[...path].js` inside a test process recurses through the gateway.
  This also happens on the main branch with the existing public toilet route. The dispatcher tests here
  use the dispatcher without the gateway and backpressure middleware, wrapped in `withRequestSecurity`.
