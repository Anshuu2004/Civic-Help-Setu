# Illegal-dumping reports and hotspot inspection workflow (#2745)

Status: wired into the app. Residents report dumping, staff review reports and suggested hotspots, and a
supervisor approves inspection tasks. Builds on the hotspot service from #2725
(`src/services/dumpingHotspotService.js`, see `docs/illegal-dumping-hotspot-discovery.md`). Last verified:
2026-12-09.

Page: `/illegal-dumping` (also `/illegal-dumping-hotspots`). API: `/api/illegal-dumping-hotspots`.

## What is included

- A report form: ward, location (typed or "Use my current location"), waste category, date seen and a
  short description. No photo upload.
- A ward hotspot view built from the existing ward heatmap: a simple SVG overview plus a table with the
  same numbers. No map library.
- "Your reports" with a plain-language status for each report, and in-app notifications.
- A staff dashboard: reports waiting for review, suggested hotspots (confirm, reject, correct the
  boundary), inspection task approval and inspection status updates.
- A Firestore store with an in-memory fallback for development.

## Files

| File | Role |
| --- | --- |
| `src/services/dumpingHotspotService.js` | Existing rules, review queue, audit chain. Extended additively for #2745. |
| `src/services/illegalDumpingWorkflowService.js` | Glue: wards, pseudonyms, staff roles, rebuild and export state, notifications, views. |
| `api/_lib/handlers/illegal-dumping-hotspots.js` | HTTP routes. Registered in `api/[...path].js`. |
| `api/_lib/illegalDumpingHotspotStore.js` | Firestore and in-memory stores. |
| `src/services/illegalDumpingHotspotApi.js` | Browser client: bearer token, CSRF header, same-origin cookies. |
| `src/pages/IllegalDumpingHotspotWorkspace.jsx` | The page. |

## Data flow

```
resident form -> POST /reports
  -> closed schema, forbidden-content scan, location inside the ward box, date within 30 days
  -> validateCitizenReport + submitCitizenReport   location coarsened to 3 decimals, triage mode
                                                   "manual_fallback": NOT strong evidence
reviewer -> POST /reports/:id/review (dumping | not_dumping)
  -> reviewReport, then the deterministic rules run again (analyze)
  -> if a cluster meets the rule: hotspot PROPOSED, review item created, staff notified
reviewer or supervisor -> POST /hotspots/:key/decide (confirmed | dismissed | corrected)
  -> claim (if free) + decide + applyReview: hotspot confirmed or false_positive
supervisor -> POST /hotspots/:key/task
  -> rule re-checked on the current members, then createTask (site_inspection only)
supervisor or inspector -> POST /tasks/:id/status
  -> open -> scheduled -> in_progress -> completed (with outcome) | cancelled
every step -> hash-chained audit event -> notifications for staff (ward feed) and the reporters involved
```

Nothing consequential happens automatically. The rules can only suggest a hotspot. A person confirms the
hotspot, a supervisor approves the inspection task, and staff record the inspection progress.

## Rules

Unchanged from #2725, applied to the citizen reports in the last 30 days:

- Clustering: DBSCAN, 150 m radius, at least 3 reports.
- A hotspot is suggested when a cluster has at least 3 distinct reporters, 2 distinct days and 2 strong
  reports. Form reports are never strong on their own: a reviewer has to mark them as dumping. So a
  suggestion always needs at least two human-confirmed reports.
- Reports marked "not dumping" no longer count.
- The same person reporting the same place, day and category twice is rejected as a duplicate.
- Before a task is created the rule is checked again on the hotspot's current members.

Limits on input: description 10 to 500 characters, date seen within the last 30 days and not in the
future, at most 5 reports per resident in 24 hours, 60 requests per minute per client.

## API

All responses are JSON with `Cache-Control: no-store`. POSTs go through the dispatcher's CSRF and Origin
checks (`api/_lib/requestSecurity.js`); the browser client sends `X-CSRF-Token` and the Clerk session token.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | Wards, waste categories, rules, storage kind |
| `GET /summary` | anyone | Ward heatmap (small cells withheld) and confirmed hotspots, no ids |
| `GET /me` | signed in | Staff role and wards, if any |
| `POST /reports` | signed in | Send a report |
| `GET /reports/mine` | signed in | Own reports with status |
| `GET /notifications` | signed in | Own notifications, plus ward feeds for staff |
| `GET /dashboard` | staff | Review queue, hotspots and tasks in the actor's wards |
| `POST /analyze` | reviewer, supervisor | Run the rules now |
| `POST /reports/:id/review` | reviewer, supervisor | `{ label: "dumping" or "not_dumping", note? }` |
| `POST /hotspots/:key/decide` | reviewer, supervisor | `{ decision: "confirmed", "dismissed" or "corrected", finalLabel?, note? }` |
| `POST /hotspots/:key/boundary` | supervisor | `{ vertices: [{ lat, lon }, ...], note? }` (3 to 12 vertices) |
| `POST /hotspots/:key/task` | supervisor | Approve an inspection task |
| `POST /tasks/:id/status` | supervisor, inspector | `{ status, outcome?, scheduledFor?, note? }` |
| `GET /audit` | supervisor, auditor | Recent audit events and whether that window's chain links verify |

`POST /reports` body: `{ submissionId, wardId, location: { lat, lon }, observedOn: "YYYY-MM-DD",
wasteType, description }`. `submissionId` is generated by the page; sending the same one again returns
the stored report (`200`, `replay: true`) instead of a second copy.

Error codes worth knowing: `400 invalid_report`, `400 location_outside_ward`, `400 personal_data_rejected`,
`401 unauthenticated`, `403 forbidden`, `403 out_of_ward`, `409 duplicate_report`, `409 bad_state` (someone
else is reviewing the item), `409 rule_not_met`, `409 version_conflict`, `429 daily_limit`,
`503 storage_unavailable`, `503 pseudonym_salt_missing`.

## Roles

Staff are Clerk users whose `publicMetadata.role` resolves to `admin`. Then:

- `publicMetadata.dumpingHotspotRole`: `reviewer` (default), `supervisor`, `inspector` or `auditor`.
- `publicMetadata.dumpingWardIds` (or `wardIds`): the wards they work on. Missing means all wards.

`dumpingHotspotRole` on a non-admin account is ignored. Permissions come from `ROLE_PERMISSIONS` in the
service: reviewers review reports and decide on hotspots; supervisors also correct boundaries, approve
tasks and update them; inspectors only update tasks; auditors only read the audit log.

## Storage

`FirestoreIllegalDumpingStore` is used when Firebase Admin is configured (`FIREBASE_SERVICE_ACCOUNT`).
Collections, all server-only (the default deny rule in `firebase/firestore.rules` covers them):

| Collection | Content |
| --- | --- |
| `illegalDumpingMeta/state` | version, audit head (seq and hash) |
| `illegalDumpingReports` | reports (coarse location, pseudonymous reporter bucket) |
| `illegalDumpingHotspots` | hotspots, boundaries, rule results |
| `illegalDumpingTasks` | inspection tasks and their history |
| `illegalDumpingReviewItems` | hotspot review items |
| `illegalDumpingAudit` | hash-chained audit events, document id = zero-padded seq |
| `illegalDumpingNotifications` | in-app notifications |

Each request loads the state, runs one operation and commits what changed in one transaction. The
transaction checks the version in the meta document. If another request committed first, the handler
retries (3 attempts) and then answers `409 version_conflict`. The audit chain continues from the stored
head; a commit whose first new event does not link to it is refused.

Two composite indexes on `illegalDumpingNotifications` are in `firebase/firestore.indexes.json`
(`recipient` + `seq` desc, `audience` + `seq` desc). Deploy them with the other indexes.

Without Firestore:

- Development and preview: an in-memory store seeded with synthetic demo data. Records are lost when the
  process restarts, and each serverless instance has its own copy. The page shows a banner saying so.
- Production (`VERCEL_ENV=production`): the API answers `503 storage_unavailable` and saves nothing,
  unless `ILLEGAL_DUMPING_ALLOW_MEMORY_STORE=true` is set on purpose.

## Privacy

- Account ids are never stored. Reporters and staff are recorded as salted pseudonyms (`rb-...`,
  `st-...`). Set `ILLEGAL_DUMPING_PSEUDONYM_SALT` (16 or more characters, the same on every instance). In
  production, signed-in routes answer `503 pseudonym_salt_missing` until it is set. Development uses a
  fixed public salt.
- The existing safeguards stay: closed schema, a forbidden-content scan on request bodies (identifying
  field names such as name, phone, face or plate; phone numbers, email addresses and embedded media in
  values), the same contact-detail check on notes and descriptions, locations coarsened to 3 decimals, no
  photos.
- Staff views do not show the reporter pseudonym. The public summary shows only confirmed hotspots, with
  no ids, and withholds heatmap cells with fewer than 3 distinct reporters.
- Hotspots and tasks are about places. There is no fine, penalty or identification path.
- The demo data and all test data are synthetic.

## Notifications

In-app only. Generated from audit events in the same commit:

- To the reporter: their report was reviewed; a hotspot they contributed to was confirmed or rejected; an
  inspection task was created or its status changed.
- To staff (ward feed `staff:<wardId>`): a hotspot was suggested, confirmed or rejected; a task was
  created or changed.

## Accessibility

Labels on every field, an error summary that takes focus, `aria-invalid` and `aria-describedby` on fields
with errors, live regions for status messages, a text table alongside the SVG overview, 44 px touch
targets, visible focus and a single-column layout under 600 px. Messages come from a catalog with a locale
hook; only English is provided.

## Setup

1. Set `FIREBASE_SERVICE_ACCOUNT` and `ILLEGAL_DUMPING_PSEUDONYM_SALT` in server settings (never `VITE_`).
2. Deploy `firebase/firestore.indexes.json`.
3. Give staff accounts `role: "admin"`, a `dumpingHotspotRole` and, if needed, `dumpingWardIds`.

## Limits and not included

- No appeal route or UI (the service supports appeals), and a claimed review item cannot be released.
- Notifications are in-app only: no email, SMS or push, and no read or unread state.
- No retention purge job. The retention schedule from #2725 is not applied to stored records yet.
- Each request loads up to 5000 reports, 2000 hotspots and 2000 tasks. Clustering is O(n squared).
  Fine for a pilot ward, not for a whole city.
- Ward boxes come from the existing heatmap data and are approximate rectangles, not legal boundaries.
- The Firestore store is tested against a fake, not the emulator or a real project.
- English only.

## Rollback

Remove the route from `src/App.jsx` and the handler from `api/[...path].js`. The service changes are
additive. Stored data stays in the `illegalDumping*` collections until deleted.
