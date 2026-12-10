# Tree health reporting workflow (#2747)

Status: page, API and storage for citizen tree-health reports and arborist inspection. Built on the
merged core in `src/services/treeHealthReportingService.js` (#2727, PR #2913), which it uses without
copying it. Last verified: 2026-12-09.

Page: `/tree-health-reports`. API: `/api/tree-health-reports`. The tree inventory page
(`/tree-health`) links to it.

## What it adds

| Request in #2747 | Where |
| --- | --- |
| Citizen report form for damaged trees, fallen or hanging branches, visible health problems | `src/components/trees/TreeHealthReportForm.jsx` |
| Service connected to the app | `src/services/treeHealthReportWorkflow.js` (pure), route in `src/App.jsx` |
| Backend API and persistent storage | `api/_lib/handlers/tree-health-reports.js`, `api/_lib/treeHealthReportStore.js` |
| Reported trees on a dashboard | "Reported trees" tab: list with tier counts, OpenStreetMap link per case (no map library) |
| Arborist dashboard: review, confirm, correct, dismiss | `src/components/trees/TreeHealthArboristPanel.jsx` |
| Urgency and priority rules | `computeUrgency` and `DEFAULT_POLICY` from the core, unchanged |
| Tree registry and weather | Registry: the tree inventory demo register (`src/data/treeInventoryData.js`). Weather: alerts entered by a supervisor; a feed can be plugged in behind the same provider |
| Inspection status and notifications | Status derived from the case; in-app notices on each change, shown in "My reports" |
| Mobile-friendly, multilingual, accessible | One-column layout on small screens, labelled fields, keyboard tabs, English and Hindi text |

## Data flow

```
citizen form ──POST /reports──> handler ──> prepareCitizenReport (closed keys, personal-data scan)
                                         ──> core validateReport, matchTree, computeUrgency,
                                             createTreeCaseService.ingest (new case or merge)
                                         ──> store.commitCase (case + audit entries, one transaction)

arborist ──POST /cases/:id/actions──> handler ──> applyCaseAction
                                               ──> core review queue (claim, decide),
                                                   applyReview, assess, secondApproval, close
                                               ──> store.commitCase (version check)
```

The core services keep state in memory. For each request the handler loads the stored case, builds the
core services from it (the additive `initialCases`, `initialItems` and `newCaseId` options), runs one
action and stores the result. Audit entries written during the request are re-hashed onto the stored
chain head, so the log stays one hash chain across requests.

No image is uploaded or analysed. The core's classification step is skipped and every case goes to an
arborist with the core's `manual_fallback` reason. There is no model, no image processing and no AI
dependency in this change.

## API

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /api/tree-health-reports` | anyone | service info, storage mode, form options |
| `GET /public?jurisdictionId=&cursor=` | anyone | open cases, locations rounded to 3 decimals (about 100 m), no reporter data |
| `GET /registry?jurisdictionId=` | anyone | registered trees: code, species, ward, locality, protected flag; no precise position |
| `GET /weather?jurisdictionId=` | anyone | current and upcoming alerts |
| `POST /reports` | signed in | 10 per hour per account; replaying the same `reportId` returns the stored case |
| `GET /reports/mine` | signed in | the caller's cases with notices |
| `GET /cases?jurisdictionId=&open=` | tree staff | sorted by urgency score; overdue counts |
| `GET /cases/:id` | tree staff | full case, trace and audit entries for the case |
| `POST /cases/:id/actions` | tree staff | `claim`, `decide`, `schedule`, `assess`, `second_approval`, `close`; optional `expectedVersion` |
| `POST /weather` | supervisor | stores an alert and re-ranks up to 200 waiting cases |
| `GET /audit?subjectId=` | supervisor, auditor | entries and a chain check |

All routes: 60 requests per minute per client. Every POST body is scanned with the core's
`findForbiddenContent`; a body with a phone number, e-mail address, vehicle number or similar is refused
with `400 personal_data_rejected` and nothing is stored. Mutations go through the dispatcher's CSRF and
Origin checks. Every case response has `removalAuthorized: false`.

## Roles and jurisdictions

Sign-in is Clerk (`CLERK_SECRET_KEY`). The role mapping follows `src/services/treeAccessControl.js`:

| Clerk public metadata | Role here | Scope |
| --- | --- | --- |
| not `admin` | reporter | own reports |
| `admin` + `treeRole: arborist` | arborist | `jurisdictionId` |
| `admin` + `treeRole: reviewer` | reviewer | `jurisdictionId` |
| `admin` + `treeRole: supervisor` | supervisor | `jurisdictionId` |
| `admin` + `treeRole: operator` | auditor (read only) | `jurisdictionId` |
| `admin` without a tree role | supervisor | `jurisdictionId` if set, otherwise all |

A citizen account that claims a tree role in its metadata stays a reporter. Tree staff with a tree role
but no jurisdiction are refused every jurisdiction. Staff only see and change cases in their jurisdiction; a refused request
writes an `access.denied` audit entry.

What each role may do comes from the core's `ROLE_PERMISSIONS` (claim and decide: reviewer, arborist,
supervisor; assess: arborist, supervisor; second approval: supervisor, and not the person who recorded
the assessment). This layer adds: plan a field visit (arborist, supervisor), record a weather alert
(supervisor), read the audit log (supervisor, auditor).

## Rules reused from the core

- Score = severity x exposure x weather x repeat reports (`computeUrgency`). Tiers: urgent from 120,
  priority from 60, otherwise routine. Field inspection due within 4, 24 or 120 hours.
- A second report about the same registered tree, or within 15 m for an unregistered tree, within
  24 hours, joins the open case. Each extra distinct reporter adds 10 % to the score, for up to 5 extra
  reporters.
- A removal assessment on a protected or unregistered tree waits for a second supervisor.
- Review overdue: the core's `evaluateEscalation` (24 hours). Inspection overdue: past the due time with
  no assessment.
- Observed signs (near power lines, cracks, and so on) are stored for the arborist. They do not change
  the score, because the core's rule table has no weight for them.

## Inspection status and notices

`reported` -> `under_review` -> `inspection_pending` -> `inspection_scheduled` -> `assessed` (or
`awaiting_second_approval` first) -> `closed`. A dismissed case shows `dismissed` and leaves the public
list. Each change adds a notice to the case (at most 30 kept), which the reporter sees in "My reports".
Notices are in-app only: no e-mail, SMS or push is sent.

## Storage

`getProductionTreeHealthStore()` picks the store:

| Situation | Store |
| --- | --- |
| Firestore Admin configured (`FIREBASE_SERVICE_ACCOUNT`) | Firestore |
| no Firestore, `VERCEL_ENV=production` | none: the API answers `503 storage_unavailable`, nothing is accepted |
| no Firestore, anywhere else (local, preview, tests) | in memory, per server instance, lost on restart; the page shows a warning |

Firestore collections (server only, closed to clients in `firebase/firestore.rules`):

- `treeHealthCases`: one document per case, with a `version` checked on every write.
- `treeHealthAudit`: audit entries, document id = sequence number; `treeHealthAuditHead/head` holds the
  last sequence and hash. A case and its audit entries are written in one transaction.
- `treeHealthWeatherAlerts`: alerts, written once per id.

Composite indexes (in `firebase/firestore.indexes.json`): `treeHealthCases` on jurisdictionId, open,
urgencyScore desc, id; and on jurisdictionId, open, lastReportAt.

## Configuration

| Variable | Use |
| --- | --- |
| `CLERK_SECRET_KEY` | verify sign-in; without it signed-in routes answer 503 |
| `FIREBASE_SERVICE_ACCOUNT` | Firestore Admin credentials |
| `TREE_HEALTH_ID_SALT` | salt for pseudonymous actor ids; set a secret value in production |

## Privacy and audit

- Cases, traces and audit entries hold `a_` + 32 letters, a salted SHA-256 of the sign-in id, never the
  account id, name or e-mail. Staff and public views drop the reporter references.
- The citizen form has no free-text field. Staff notes are scanned for personal data.
- The public list rounds locations; the registry endpoint returns no precise coordinates.
- All ids are letters only so the core's phone-number check does not flag them.
- Demo data is synthetic (the tree inventory demo register).

## Accessibility and language

Labelled fields, fieldsets with legends, an error summary that takes focus, `role="status"` and
`role="alert"` messages, keyboard tabs (arrow keys, Home, End), 44 px touch targets, no colour-only
information. Text is in `src/data/treeHealthReportingMessages.js` through the core's message catalog:
English and Hindi. Bengali and Tamil fall back to English and the page says so. The Hindi text needs a
native-speaker review.

## Limits

- In-memory store: 5000 cases, 50000 audit entries, 500 alerts per instance.
- The arborist dashboard shows the first 50 cases by urgency; the API pages further, the page does not.
- 200 reports per case. Pages of up to 50 cases.
- Weather alerts last at most 168 hours. Field visits can be planned up to 60 days ahead.
- Two people reporting the same new tree at the same moment can create two cases; arborists can dismiss
  the duplicate.

## Not done

- No photo upload, masking or model (the core's classification contract stays unused).
- No weather feed: supervisors enter alerts by hand.
- The registry is the tree inventory demo register, not a server-side register.
- Geotag correction and appeals from the core are not exposed in the API or page.
- No e-mail, SMS or push notifications.
- No check that a location lies inside the chosen city.
- The Firestore store is tested against a test double, not the emulator or a real project.
- Thresholds, weights and SLAs are the core's placeholders and need arboricultural review.

## Tests

```
npx vitest run src/services/treeHealthReportingService.test.js
npx vitest run src/services/treeHealthReportWorkflow.test.js
npx vitest run tests/tree-health-report-store.test.js
npx vitest run tests/tree-health-reports.test.js
npx vitest run src/pages/TreeHealthReportingWorkspace.test.jsx
```
