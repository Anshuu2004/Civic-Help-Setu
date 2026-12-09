# Traffic-signal outage and crossing visibility reports: end-to-end workflow (#2743)

Status: wired end to end with demo data. Citizens report through a page, the API validates and stores the
report, municipal staff review it, the status is shown back to the reporter, and a supervisor can run an
escalation check. It builds on the core rules module from #2723 (PR #2873,
`src/services/signalCrossingMonitorService.js`, documented in `docs/signal-crossing-visibility-monitor.md`).
That module is reused, not copied; it only gained a few additive options listed below. Last verified:
2026-12-09.

All rules are fixed and deterministic. There is no model, no image processing and no AI service. Every
consequential step (confirming, correcting or dismissing a report, marking a repair, deciding an appeal) is a
human decision by a signed-in staff member.

## Files

| File | Role |
| --- | --- |
| `src/pages/SignalOutageReportWorkspace.jsx` | Page at `/signal-outage-reports` (alias `/traffic-signal-outages`) |
| `src/services/signalOutageApi.js` | Browser client: Bearer token, CSRF header, plain-language error messages |
| `src/services/signalOutageWorkflowService.js` | Pure workflow: intake, routing, permissions, views, appeal, escalation sweep |
| `src/services/signalCrossingMonitorService.js` | Core rules from #2723: validation, priority, merging, review queue, audit chain |
| `api/_lib/handlers/signal-outage-reports.js` | HTTP handler: sign-in, jurisdiction scoping, rate and size limits |
| `api/_lib/signalOutageStore.js` | Storage: Firestore, or an in-memory store with the same interface |
| `api/[...path].js` | Registers `signal-outage-reports` behind the shared CSRF, Origin and CORS checks |

## Data flow

```
citizen page --POST /reports--> handler: sign-in, size and personal-data checks, rate limit
                                  |
                                  v
                    workflow: buildCitizenReport (strict schema, synthetic asset registry)
                                  |
             store.transact(jurisdiction): load open incidents, report, audit head
                                  |
                                  v
             core engine rehydrated with that state -> submit -> merge or new incident,
             priority, review item, audit entries
                                  |
                                  v
             one transaction writes incident, report, audit entries, chain head
staff page --GET /incidents, POST /incidents/:id/{claim,decide,resolve,appeal-decision}--> same path
supervisor --POST /escalations/run--> evaluateEscalation per open incident -> notifications
citizen page --GET /reports/mine--> status per report (received, being checked, confirmed, ...)
```

Each request rebuilds the core engine from stored state, runs one step and writes the changed documents and
the new audit entries in one transaction. The engine keeps no state between requests.

## Endpoints

All paths are under `/api/signal-outage-reports`. POST bodies are JSON objects of at most 4096 characters
with a fixed list of allowed keys per endpoint; unknown keys are refused.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | Form configuration: areas, asset types, conditions, listed locations (no coordinates), notices, storage kind |
| `POST /reports` | signed in | Submit a report. Body: `jurisdiction`, `assetType`, `declaredCondition`, `observedAt` (UTC ISO), `clientRequestId`, and either `assetId` or `location` + `roadClass`; optional `note` (280 characters) |
| `GET /reports/mine` | signed in | Own reports with status and whether an appeal is possible: up to 50, newest first (with more than 50, which 50 is not guaranteed; there is no composite index) |
| `GET /incidents?jurisdiction=&view=open\|closed` | staff | Review queue for one area, sorted by tier, score and age |
| `POST /incidents/:id/claim` | reviewer, supervisor | Claim a pending review item |
| `POST /incidents/:id/decide` | the reviewer who claimed it | `decision`: confirmed, corrected (with `finalLabel`) or dismissed; optional `note` |
| `POST /incidents/:id/resolve` | maintenance, supervisor | Mark a verified incident repaired; optional `note` |
| `POST /incidents/:id/appeal` | a reporter of that incident | `reason` (500 characters) after a decision, until it is repaired |
| `POST /incidents/:id/appeal-decision` | a supervisor who did not make the first decision | `outcome`: upheld (with `finalLabel`) or rejected; optional `note` |
| `POST /escalations/run` | supervisor | Run the SLA check for one area and create notifications |
| `GET /notifications?jurisdiction=` | reviewer, supervisor, maintenance | Latest 50 in-app notifications for the area |
| `GET /audit?jurisdiction=&limit=` | supervisor, auditor | Latest audit entries, with a hash-chain check of the window |

Status codes: 400 invalid input, 401 not signed in, 403 wrong role or area, 404 unknown incident, 409 state
changed (for example the item was already claimed), 413 body too large, 422 personal data, 429 rate limit,
503 storage or configuration missing.

## Roles and Clerk metadata

The app role comes from Clerk `publicMetadata.role` (admin or citizen), as everywhere else in the app.

- A citizen is a `reporter`: can submit, see own reports and appeal.
- An admin gets the municipal role from `publicMetadata.municipalRole`: `reviewer`, `supervisor`,
  `maintenance` or `auditor`. A missing or unknown value gives `reviewer`, the least powerful staff role.
- Staff are scoped to `publicMetadata.jurisdiction` (for example `IN-DL`). Without it they are treated as
  working across all areas (`*`) and must name the area on each request. Set the jurisdiction for every staff
  account in production.

| Role | list | claim, decide | resolve repair | decide appeal | escalation check | notifications | audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| reviewer | yes | yes | no | no | no | yes | no |
| supervisor | yes | yes | yes | yes (four eyes) | yes | yes | yes |
| maintenance | yes | no | yes | no | no | yes | no |
| auditor | yes | no | no | no | no | no | yes |

A refused action is written to the audit log as `action.forbidden` with the pseudonymous actor id and role.

## Rules

- Validation, merging and priority come from the core module. A report on the same asset with the same
  condition within the de-duplication window joins the open incident; each distinct reporter raises the
  repeat factor. Priority = severity x road class x night x peak x repeat factor, giving urgent, priority or
  routine tiers (see the core doc for the weights).
- Citizen reports carry no photo. The core accepts this through the new `imageOptional` option; image
  fields are then null and the image checks are skipped. Nothing else in validation is relaxed.
- Routing (`routeIncident`, rule version `signal-outage-routing/1.0.0`): traffic signal to signal
  maintenance, zebra crossing to road markings, road sign to signage. A dark or stuck-flashing signal that
  is urgent or in a school zone also notifies the traffic police. Routing is recomputed when a reviewer
  corrects the condition, and notifications are created when an incident becomes verified.
- Escalation (`evaluateEscalation` from the core): an unverified incident older than 24 hours notifies the
  review lead; a verified incident past its SLA (urgent 4 h, priority 24 h, routine 72 h) notifies a
  supervisor, and past twice the SLA the department head. Each step notifies once per incident.
- Appeals: a reporter of the incident may appeal once a decision exists. Only a supervisor other than the
  person who made the first decision can decide it. An upheld appeal on a dismissed incident reopens it as
  verified with the corrected condition, and that is audited.

## Storage

Firestore layout (single-field queries only, no composite index needed):

```
signalOutageIncidents/{incidentId}               incident with embedded review item; queueKey "<area>|open|closed"
signalOutageReports/{reportId}                   one report; reporter stored only as an HMAC bucket
signalOutageJurisdictions/{area}                 audit chain head { auditSeq, auditHash }
signalOutageJurisdictions/{area}/audit/{seq}     hash-chained audit entries, stored exactly as hashed
signalOutageJurisdictions/{area}/notifications/{id}
```

The collections are written only through the Admin SDK. Browser clients are denied by the existing
catch-all rule in `firebase/firestore.rules` (`match /{document=**} { allow read, write: if false; }`).

Behaviour without Firestore:

- Development and tests (`NODE_ENV` not production, `VERCEL_ENV` not production or preview): an in-memory
  store. Data is lost when the server process restarts, and serverless instances do not share it. The page
  shows a "Demo storage" notice whenever storage is not persistent.
- Production or preview: the API answers 503 and the page shows the error with a retry. Nothing is accepted
  that cannot be kept. `SIGNAL_OUTAGE_ALLOW_MEMORY_STORE=true` allows the in-memory store on purpose for a
  demo preview.

At most 500 open incidents per area are loaded per request; the in-memory store holds at most 50000
documents.

## Configuration

| Variable | Needed for | Notes |
| --- | --- | --- |
| `CLERK_SECRET_KEY` | sign-in | Without it signed-in calls answer 503 |
| `FIREBASE_SERVICE_ACCOUNT` | persistent storage | Shared with the rest of the API |
| `SIGNAL_OUTAGE_ACTOR_PEPPER` | pseudonyms | Secret, at least 16 characters. Required in production (503 without it); a public development key is used locally |
| `SIGNAL_OUTAGE_ALLOW_MEMORY_STORE` | demo previews | `true` allows the in-memory store in production |

Changing the pepper breaks the link between people and their earlier reports ("My reports" and appeals).

## Privacy

- No photos, names, phone numbers, e-mail addresses or vehicle numbers are collected. Keys and values are
  scanned; a match is refused with 422 before anything is stored, and the response does not echo the value.
  The page checks notes before sending.
- The Clerk user id is never stored. The reporter bucket and the audit actor id are
  `HMAC-SHA256(pepper, "actor:" + userId)`, first 32 hex characters. The report id is an HMAC of the bucket and
  the client request id, so a retry does not create a duplicate.
- Staff views never include reporter buckets or reviewer ids; they show only "by you".
- A typed location is rounded to 4 decimal places (about 11 metres) by the core before it is stored, and the
  page rounds the device location the same way; a listed location is sent as an id only.
- Errors are logged by name and code only, never with the request body.
- Retention defaults are defined in the core (`retentionDecision`) but no purge job runs yet.

## Limits and what is not included

- In-app notifications only. There is no e-mail, SMS or push delivery.
- The escalation check runs when a supervisor presses the button; there is no scheduled job.
- The areas and assets are a synthetic demo registry in `signalOutageWorkflowService.js`, not a real
  municipal asset register.
- English only. Messages go through the core message catalog, which has a hook for other locales.
- No photo upload. The core's image and model contract is unused by this flow.
- The Firestore backend was tested through the in-memory implementation of the same API, not against a real
  Firestore instance or the emulator.

## Tests

```
npx vitest run src/services/signalCrossingMonitorService.test.js
npx vitest run src/services/signalOutageWorkflowService.test.js
npx vitest run tests/signal-outage-store.test.js
npx vitest run tests/signal-outage-reports.test.js
npx vitest run src/pages/SignalOutageReportWorkspace.test.jsx
```

The page test bridges `fetch` to the real handler with the in-memory store, so it exercises the actual
endpoints and permission checks.

## Rollout and rollback

Set the Clerk metadata (`municipalRole`, `jurisdiction`) for staff accounts and `SIGNAL_OUTAGE_ACTOR_PEPPER`
before enabling the route. Replace the demo registry with real assets for one pilot area first. To roll
back, remove the route and the dispatcher entry; the Firestore collections can stay or be deleted, nothing
else reads them.
