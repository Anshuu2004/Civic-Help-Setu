# Streetlight outage reporting workflow (#2744)

Status: working end to end on synthetic data. Citizens report an outage and track it with a code, anyone
can see reported outages and their status, and municipal staff verify, update and resolve them. Last
verified: 2026-12-09.

This builds on the core service merged in #2882 for #2724 (`src/services/streetlightOutageService.js`,
documented in [streetlight-outage-detection.md](streetlight-outage-detection.md)). It does not replace or
copy that service; it calls its functions. The logic is simple and rule based: no photos, no image
processing, no model, no AI dependency. A person verifies every report.

The older `/streetlights` dashboard (#756) is a separate client-side demo and is unchanged.

## What was added and what it reuses

| Piece | File | Reuses from the core service |
| --- | --- | --- |
| Workflow rules on plain records | `src/services/streetlightOutageWorkflow.js` | `findForbiddenContent`, `sanitizeNote`, `coarsenLatLon`, `buildTriage`, `explainTriage`, `isNightCapture`, `matchDarkZone`, `matchPole`, `computeOutageTier`, `evaluateEscalation`, `buildNotification`, `groupOutages`, `createMessageCatalog` + `MESSAGES`, `ROLE_PERMISSIONS`, `DEFAULT_POLICY`, audit hash format and `verifyAuditChain` |
| API handler | `api/_lib/handlers/streetlight-outage-reports.js`, route `streetlight-outage-reports` in `api/[...path].js` | |
| Storage | `api/_lib/streetlightOutageReportStore.js` (Firestore and in-memory, same interface) | |
| Page | `src/pages/StreetlightOutageReportingWorkspace.jsx`, routes `/streetlight-outage-reports` and `/report-streetlight` | |
| Browser client | `src/services/streetlightOutageReportsApi.js` | |
| Synthetic inventory | `src/data/streetlightOutageJurisdictions.js` | |

Why a separate workflow module: the core's `createOutageStore` and `createReviewQueue` keep state in one
process's memory. A serverless API needs the same rules as pure functions on records that a database
holds between requests. The record fields are the core's outage fields, so the core's tier, escalation,
grouping and analytics functions accept them unchanged.

## Data flow

```
citizen: page "Report an outage"
  -> POST /api/streetlight-outage-reports/reports   Clerk sign-in; dispatcher CSRF/Origin/CORS checks
  -> validateCitizenReport   personal-data scan (core), fields, area radius, last 14 days, not in the future
  -> assessCitizenReport     core buildTriage in manual fallback, isNightCapture, matchDarkZone, matchPole
  -> store.ingestReport      one transaction: create or merge (planIngest), receipt, pole slot, audit entry
  <- tracking code + status message + the core's explanation lines

anyone: GET /outages (status list), GET /track/:code (status timeline for one report)

staff: page "Municipal review"
  -> GET /review-queue       staff view sorted by priority, escalation notices, possible feeder faults
  -> POST /outages/:id/verify | update | resolve     one transaction each, with an audit entry
```

## Endpoints

All under `/api/streetlight-outage-reports`. Responses are JSON with `Cache-Control: no-store`.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | Areas, poles (no feeders), options, policy numbers, `storage: { available, persistent }` |
| `GET /outages?jurisdiction=&state=open\|closed&limit=` | anyone | Public view: status, repair stage, ward, pole, critical class, priority band, location rounded to 3 decimals |
| `GET /track/:trackingCode` | anyone with the code | Public view plus the status timeline and the caller's own report |
| `POST /reports` | signed in | `{ reportId, jurisdiction, location: { lat, lon }, observedAt, poleCode?, declaredState }`. 201 new, 200 replay |
| `GET /review-queue?jurisdiction=&state=` | reviewer, operator, supervisor, auditor | Staff view, `notifications`, `clusters` |
| `POST /outages/:id/verify` | reviewer, operator, supervisor | `{ decision: confirmed\|corrected\|dismissed, finalLabel?, note?, expectedVersion? }` |
| `POST /outages/:id/update` | reviewer, operator, supervisor | `{ workStage?, poleId?, note?, expectedVersion? }` |
| `POST /outages/:id/resolve` | operator, supervisor | `{ note?, expectedVersion? }` |
| `GET /audit-log?jurisdiction=&limit=` | supervisor, auditor | Newest entries (max 200) and the chain check result |

Error codes: 400 invalid input (`ERR_INVALID_REPORT`, `ERR_PERSONAL_DATA`, `note_required`, ...), 401 not
signed in, 403 role or area (`forbidden`, `jurisdiction_forbidden`), 404, 409 state or version conflicts
(`bad_state`, `stale_version`, `pole_has_open_outage`, `idempotency_conflict`), 429 rate limits, 503 storage.

## Roles

Staff roles come only from Clerk `publicMetadata`, which only the backend or the Clerk dashboard can set:

```json
{ "role": "admin", "streetlightRole": "reviewer", "jurisdiction": "ward-1" }
```

- Only accounts with `role: "admin"` get a staff role. `streetlightRole` picks `reviewer`, `operator`,
  `supervisor` or `auditor`; it defaults to `operator`. A citizen account with a `streetlightRole` is still
  a citizen.
- Permissions are the core's `ROLE_PERMISSIONS`: reviewer can list, verify and update; operator also
  resolves; supervisor also resolves and reads the audit log; auditor lists and reads the audit log.
- `jurisdiction` is `*` (all areas), an area id (`demo-city`) or a ward id (`ward-1`). Ward staff see and act
  only on outages in their ward; outages with no matched pole have no ward and need area-level staff. A
  missing value means `*`, the same default as the other handlers (for example `school-defect-register`);
  set it for ward staff.
- Everyone signed in can report. Tracking and the public list need no sign-in.

## Statuses and actions

```
open_unconfirmed --verify confirmed, or corrected to "failed"--> confirmed --resolve--> resolved
       |                                                          |
       +--verify dismissed, or corrected to another label--> dismissed
                                          confirmed: workStage awaiting_crew -> crew_assigned -> repair_in_progress
```

- Verify follows the core's `applyReview` outcome: a defect label (`failed`) confirms, any other label
  (`working`, `intentionally_dark`, `glare_artifact`, `camera_artifact`) or a dismissal closes the report.
- A reason note is required to dismiss or correct, and to confirm a report inside an intentionally dark zone.
- Update moves the repair stage of a verified outage and can correct the pole (the core's operator override:
  ward, feeder and critical class follow the new pole). Moving onto a pole that already has an open outage is
  refused; dismiss the duplicate instead.
- Resolve closes a verified outage. Nothing is confirmed, closed or escalated to a work order automatically.
- `expectedVersion` makes an action fail with 409 if someone changed the outage first.

## Prioritisation and escalation

Deterministic, from `assessPriority` in the workflow module. Defaults come from the core's `DEFAULT_POLICY`
and are placeholders, not standards.

| Situation | Rule | Notice for |
| --- | --- | --- |
| Not verified yet | overdue after 24 h; 12 h at a critical location | review lead |
| Verified, age from verification | "priority" at 24 h, "urgent" at 72 h; half of that at a critical location | priority: ward engineer; urgent: supervisor |
| 3 or more distinct reporters | tier goes up by one (capped at urgent) | as above |

- Critical locations are the pole's `criticalClass`: junction, crossing, school, hospital_access, underpass.
- The halved verification deadline at critical locations is the one rule added here. It reuses the core's
  `evaluateEscalation` with `verificationSlaHours * criticalAgeFactor`; verified outages use the core's
  `computeOutageTier` unchanged.
- Sort score: `escalation level * 1000 + 100 for a critical location + age in hours (max 99)`, then the oldest
  first, then id. Bands: urgent (supervisor notice), high (other notice), critical location, normal.
- Notices are listed for staff in the review queue each time it loads. They do not change the outage and are
  not stored or sent anywhere.

## Merging repeat reports

- With a matched pole: the report joins the open outage on that pole, however old. There is at most one open
  outage per pole (a pole-slot document in the same transaction enforces it). This differs from the core's
  in-memory store, which merges only within 12 hours: a persisted outage can stay open for days, and new
  reports about the same light should count towards it rather than open duplicates.
- Without a pole match: the core rule, an unmatched open outage within 20 m whose last report is within 12 h.
- Distinct reporters are counted once per pseudonymous account reference, as in the core store.
- The tracking code is also the idempotency key: the same request again returns the first answer; the same
  code with different content is refused (409). The page keeps the code for retries until a report succeeds.

## Notifications and status tracking

- Citizens get a tracking code such as `SL-ABCD-EFGH-JKMN-PQRS` (16 random letters). The page saves only the
  codes in `localStorage` (`civic.streetlightOutageTracking.v1`, at most 20) and shows each report's status,
  repair stage and timeline. A "New update" badge and a polite live-region message appear when the timeline
  has more steps than at the last check, until the citizen marks it as read.
- Timeline messages come from the core message catalog plus the workflow's status messages, through the same
  locale hook (`workflowCatalog.t(locale, key)`). Only English is written.
- Staff see escalation notices in the review queue (core `buildNotification`).
- Not built: SMS, e-mail or push delivery, and a scheduled job that records escalations.

## Storage

Firestore through `getFirestoreAdmin()` when `FIREBASE_SERVICE_ACCOUNT` is set. Collections, all server only
(the deny-all rule at the end of `firebase/firestore.rules` already blocks browsers; the Admin SDK bypasses
rules, so no rule was added):

| Collection | Holds |
| --- | --- |
| `streetlightOutages/{id}` | outage record plus `stateKey`, `openKey`, `closedAtMs`, `updatedAt`, `version` |
| `streetlightOutagePoleSlots/{sha256(area\|pole)}` | the one open outage per pole |
| `streetlightOutageReceipts/{sha256(code)}` | tracking code to outage, payload hash for idempotency |
| `streetlightOutageAuditChains/{area}` and `/entries/{seq}` | chain head and hash-chained audit entries |

Every write (report, verify, update, resolve) runs in one transaction with its audit entry: either all of it is
saved or none. The closed list needs the `(stateKey, closedAtMs desc)` index added to
`firebase/firestore.indexes.json`; the other queries use single-field indexes.

When Firestore is not configured:
- `GET /` still answers, with `storage.available: false`; the page says reports cannot be saved.
- Everything else returns 503 and nothing is accepted.
- For a local demo only, `STREETLIGHT_ALLOW_MEMORY_STORE=true` uses an in-memory store instead. Data is per
  server instance and is lost on restart or a serverless cold start; the page shows a "Demo storage" notice.

## Privacy and security

- Citizens send no photo and no free text. A personal-data scan (the core's `findForbiddenContent`) rejects
  names, phone numbers, e-mail addresses, ID numbers, biometrics and embedded media anywhere in the payload.
  Staff notes are scanned the same way and refused if they contain contact details.
- Locations are rounded to 4 decimals (about 11 m) on intake and to 3 decimals (about 110 m) in public views.
- Reporter and staff identities are a salted hash of the account id (`STREETLIGHT_ACTOR_SALT`). Public and
  tracking views contain neither. The staff view shows staff references in the history but no reporter
  references. Audit entries hold the reference, the role, the outage id and minimal data (no notes).
- The audit log uses the core's hash-chain format; the API checks the returned entries and reports the result.
  It is tamper evidence, not a signature.
- Timers (verification deadline, age tiers) use the server's receipt and verification times, not the time a
  citizen typed.
- Rate limits: 60 requests a minute per address (Vercel headers) and 10 reports an hour per account. Both are
  per server instance (in memory), like the other handlers.
- POST requests pass the dispatcher's CSRF, Origin and CORS checks. The page sends a Clerk bearer token and the
  CSRF header when the cookie exists.

## Setup

1. Set `FIREBASE_SERVICE_ACCOUNT` and deploy `firebase/firestore.indexes.json`.
2. Set `CLERK_SECRET_KEY` and give staff accounts `publicMetadata` as shown under Roles.
3. Set `STREETLIGHT_ACTOR_SALT` to a random secret. Without it a fixed development salt is used, which anyone
   who knows an account id could reproduce.
4. Replace the synthetic inventory: pass `jurisdictions` to `createStreetlightOutageReportsHandler()`
   (shape documented in `src/data/streetlightOutageJurisdictions.js`, checked by `validateJurisdictions`).
5. Local demo: run the API with `vercel dev` and `STREETLIGHT_ALLOW_MEMORY_STORE=true`. With plain
   `npm run dev` there is no API server and the page shows an error with a retry button.

## Tests

```
npx vitest run src/services/streetlightOutageWorkflow.test.js api/_lib/streetlightOutageReportStore.test.js
npx vitest run tests/streetlight-outage-reports.test.js src/pages/StreetlightOutageReportingWorkspace.test.jsx
npx vitest run src/services/streetlightOutageService.test.js
```

- Workflow: config checks, roles and scope, intake and personal data, core triage, zone and pole rules,
  merging, verify/update/resolve rules, priority and escalation boundaries, sorting, feeder clusters, views
  without reporter data, audit chain.
- Store: the same contract on the in-memory store and on a transactional Firestore test double
  (`tests/helpers/streetlightFirestore.js`): idempotency, merging, one open outage per pole, lists, audit,
  failed transactions saving nothing, concurrent reports, index use, store selection.
- API: public config, sign-in, personal data, the full citizen-to-reviewer flow, roles, ward scope, versions,
  rate limits, Firestore failure, dispatcher routing and CSRF.
- Page (jsdom, real handler and in-memory store behind a fetch stub): guest, citizen report and tracking,
  server validation errors, staff verify/update/resolve and the citizen's new-update badge, network and
  storage errors.

## Limits and not done

- The pole inventory is synthetic. Integration with a real asset register is not built.
- No photo upload: the core's night-frame preprocessing, inference contract and calibration are not used here.
- Notices are shown in the app only; escalations are computed when read, not stored or scheduled.
- The core's appeal and four-eyes flow is not exposed in the API or page.
- The page is English only; the catalog has a locale hook but no translations.
- Lists: up to 500 open outages per area (sorted in memory), the newest 100 closed, the newest 200 audit
  entries. Each area has one audit-chain head document, so writes in one area are serialised.
- Fixed UTC offset per area (from the core). Thresholds are placeholders that need local review.
