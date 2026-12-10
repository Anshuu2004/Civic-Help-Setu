# Flood depth reporting and advisory workflow (#2748)

This connects the flood-depth estimation service merged in #2868 (`src/services/floodDepthEstimationService.js`, design in `docs/flood-depth-estimation.md`) to the app: a resident report form, an API with storage, a public dashboard and an authority review screen. It does not add a second estimator. Depth, fusion, grading, review, publication, alert text and audit sanitising all come from the existing service.

Everything is deterministic and rule-based. There is no machine-learning model, no image processing, no OpenCV and no AI dependency. Residents and officers enter numbers through structured forms.

Page: `/flood-depth-reports` (also `/services/flood-depth-reports`).

## Files

| File | Role |
| --- | --- |
| `src/services/floodDepthEstimationService.js` | Existing service. Additive changes only: `estimateDepthFromManualReading`, `manualEstimates` in `fuseEvidence`, `reference_reading` counted as a calibrated kind, `maxAgeMinutes.manual` (120), shared geometry helper, combining marks kept in place labels. |
| `src/services/floodReportWorkflowService.js` | Pure workflow: report validation, personal-data checks, assessment building, decisions, corrections, superseding, audit chain, notifications, public and officer views. |
| `src/services/floodEvidenceProviders.js` | Provider interface for gauge, rainfall and elevation evidence; synthetic fixtures, manual entry, composite. |
| `src/services/floodReportingI18n.js` | English and draft Hindi text, reason-code descriptions, Hindi alert catalog registered with `registerLocale`. |
| `src/data/floodDepthReportingSeed.js` | Synthetic areas, reference sites with calibration records, evidence fixtures. |
| `api/_lib/handlers/flood-depth-reports.js` | API handler, registered as `flood-depth-reports` in `api/[...path].js`. |
| `api/_lib/floodDepthReportStore.js` | Firestore store and in-memory store with the same interface. |
| `src/services/floodDepthReportsApi.js` | Browser client (CSRF header, Bearer token, idempotency key). |
| `src/pages/FloodDepthReportingWorkspace.jsx` | The page. |

## Data flow

```
resident form ──POST /reports──> validate (no personal data) ──> store report
                                                    │
                    recent reports in the area (6 h, max 50)
                                                    │
 evidence provider ── gauge, rainfall, elevation ───┤
  (synthetic fixtures + officer manual entry)       ▼
                         estimateDepthFromManualReading (marker readings)
                         uncalibratedReports (reports without a marker)
                                                    ▼
                                fuseEvidence ──> gradeAdvisory
                                                    ▼
                   workflow rule: resident reading => human review
                                                    ▼
          no_advisory | published (official evidence, info/watch) | pending_review | pending_approval
                                                    ▼
 officer review ── approve / reject / correct ── createReviewQueue + publishAdvisory
                                                    ▼
                  public dashboard, renderAlert (en / hi), notifications, audit chain
```

An assessment runs for the whole area whenever a report arrives, an officer enters a reading, or an officer asks for a re-assessment. A new assessment replaces older pending ones for the same area. A newly published advisory replaces the older published one. A new "no advisory" result never withdraws a published advisory; that advisory expires at its `validUntil` (30 minutes, the service default) or an officer publishes a newer one.

## What a report contains

- Area (required, from the registered list).
- Reference marker (optional). If chosen: which marker, how many centimetres of it are still above the water (0 if fully under water), and how precise the reading is (2, 5 or 10 cm).
- Without a marker: how deep the water looks (wet road, ankle, knee, waist, above waist). This is kept as an observation only. The service never turns it into a depth and, on its own, it can raise at most a `watch`.
- Date and time seen (not in the future, at most 48 hours old).
- Nearby landmark (optional, 80 characters).

Not accepted: images, names, phone numbers, e-mail addresses, Aadhaar-like or PAN-like numbers, house or flat numbers, coordinates, or any unexpected field. Keys that name personal fields are refused anywhere in the body, and the landmark text is checked for the value patterns. The error says which field to fix but never repeats the value. The reporter's user id is not stored with the report.

## Rules

From the estimation service (unchanged):
1. No valid calibration, no depth. Expired calibrations are listed with the reason.
2. Depth is a range rounded outward to 5 cm; a submerged marker gives a lower bound only.
3. Reports without a marker never give a depth and never exceed `watch`.
4. The level uses the lower end of the range; `possibleLevel` shows how far the upper end reaches.
5. `emergency_candidate` needs a calibrated depth source plus a second independent kind of evidence.
6. `warning` and `emergency_candidate` need an `emergency_officer`. Anything with review flags needs a human.
7. Stale inputs are excluded and listed. Disagreeing sources are widened and flagged.
8. No evacuation instruction is produced; alert text says orders come from the disaster authority.

Added here:
9. A resident marker reading counts as a calibrated depth source (`reference_reading`) because the marker's calibration is checked, but the advisory always gets the flag `citizen_reading_unverified`, so it is never auto-published. Only official evidence (gauge readings) at `info` or `watch` can be published without a person, as the service already allowed.
10. Marker readings are used for 120 minutes (`maxAgeMinutes.manual`). Reports without a marker use the service's existing 30-minute limit.
11. A reading at a marker whose calibration is invalid or expired is dropped as a depth (and listed), but still counts as an observation that water is present.
12. Decisions are only possible while the advisory is pending and not expired. An expired one has to be re-assessed.
13. A correction gives a new depth range. The level is graded again by `gradeAdvisory` with the original evidence, so rules 4 to 6 still apply. It may not exceed the original level or its `possibleLevel`, it may not be "none" (use Reject), it keeps the original `validUntil`, and it needs an emergency officer if either the original or the corrected advisory needs one.
14. Officer notes must be at least 5 characters and contain no personal data. Only the length is stored, as in the service's review queue.

## Endpoints

Base: `/api/flood-depth-reports`. All responses are JSON with `Cache-Control: no-store`.

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /` | anyone | Areas, reference sites (with calibration status), visual bands, tolerance options, `storage { kind, persistent }`. Works even when storage is down. |
| `GET /advisories?locale=` | anyone | Per area: current published advisory (range, uncertainty, evidence kinds and times, left-out evidence, validity, alert text), whether a newer assessment is under review, report locations (area and marker, counts only). Levels under review are not shown. |
| `GET /notifications?areaId=&locale=` | anyone | Notifications about published and corrected advisories. |
| `GET /reports/:id/status?locale=` | holder of the receipt number | Report timeline and how the report was used (depth reading, observation, or left out with reasons). |
| `POST /reports` | signed in | Submit a report. Optional `Idempotency-Key` header (8 to 128 characters). 201 on create, 200 on replay, 409 if the key is reused with a different report. |
| `GET /dashboard?areaId=&cursor=&locale=` | officer | Assessments in the officer's jurisdiction with reports, recent official readings, officer notifications. Cursor paging. |
| `GET /audit-log?limit=` | officer | Hash-chained audit entries in scope. |
| `POST /assessments/:id/decision` | officer | `{ decision: "approve" or "reject", note }`. |
| `POST /assessments/:id/correction` | officer | `{ lowCm, highCm or null, note }`. |
| `POST /readings` | officer | `{ kind: "gauge", areaId, gaugeId, depthCm, observedAt }`, `{ kind: "rainfall", areaId, mmPerHour, observedAt }` or `{ kind: "elevation", areaId, siteM, localMeanM }`. The area is re-assessed. |
| `POST /areas/:areaId/reassess` | officer | Run the assessment again now. |

Errors use stable codes, for example `unauthenticated` (401), `officer_role_required`, `no_jurisdiction_assigned`, `outside_jurisdiction`, `forbidden` (403), `invalid_report`, `personal_data_not_accepted`, `invalid_reading`, `note_required` (400), `correction_exceeds_evidence` (422), `not_pending`, `expired`, `version_conflict`, `idempotency_conflict` (409), `rate_limited` (429), `storage_unavailable` (503).

POST routes go through the dispatcher's CSRF, Origin and CORS checks (`api/_lib/requestSecurity.js`). The browser client sends the CSRF header when the cookie exists and the Clerk session token as a Bearer token.

## Roles

| Role | How it is assigned | Can |
| --- | --- | --- |
| Anyone | | Read reference data, advisories, notifications, the status of a report whose receipt number they hold. |
| Resident | Any signed-in Clerk user | Submit reports (6 per 10 minutes per person, plus 60 requests per minute per address). |
| Duty officer | Clerk `publicMetadata.floodRole = "duty_officer"` and `publicMetadata.jurisdiction` | Dashboard, audit log, approve, reject or correct `info` and `watch` advisories, enter readings, re-assess, all inside the jurisdiction. |
| Emergency officer | `floodRole = "emergency_officer"` and `jurisdiction` | Everything a duty officer can, plus `warning` and `emergency_candidate`. |

`jurisdiction` is `*` or a comma-separated list such as `demo-city-north,demo-city-south`. An officer without a jurisdiction is refused. `publicMetadata` can only be changed from the Clerk dashboard or backend. Human-only and role checks for decisions are the service's own (`createReviewQueue`); a system actor can never approve.

Audit entries and stored decisions use a one-way reference of the Clerk user id (`u-` plus 20 hex characters of a SHA-256), not the id itself.

## Storage

Collections (Firestore): `floodDepthReports`, `floodDepthIdempotency`, `floodDepthReadings`, `floodDepthAssessments`, `floodDepthAudit`, `floodDepthNotifications`, `floodDepthMeta` (audit chain head).

- Report creation with an idempotency key, assessment creation with superseding, decisions with optimistic concurrency on `version`, and audit appends run in transactions.
- The audit log is a hash chain (`seq`, `prevHash`, `hash`) using the service's `stableHash`, a non-cryptographic hash. It shows accidental or naive edits; it is not a signature.
- Queries that need composite indexes: reports by `areaId` + `observedAtMs`; readings by `areaId` + `observedAtMs`; assessments by `areaId` + `status`, by `jurisdiction` + `sortKey`, and by `areaId` + `jurisdiction` + `sortKey`; notifications by `audience` + `atMs`. Firestore prints the index link on the first failing query. No `firestore.indexes.json` entry is added in this change.

When Firestore is not configured (`FIREBASE_SERVICE_ACCOUNT` unset), the API uses one in-memory store per server instance. Reports, decisions and the audit log are then lost when the instance restarts, and different instances do not share data. The API reports `storage: { kind: "memory", persistent: false }` and the page shows "Demo storage: the server keeps reports in memory". Set `FLOOD_DEPTH_REQUIRE_FIRESTORE=true` to refuse with 503 instead.

## Rainfall, elevation and gauge data

`floodEvidenceProviders.js` defines one interface: `getEvidence({ areaId, now })` returns `{ sensors, rain, elevation, provenance }` in exactly the shape `fuseEvidence` accepts. Shipped providers:

- Synthetic fixtures (`DEMO_EVIDENCE_FIXTURES`) with times relative to now, for the demo areas. Turn them off with `FLOOD_DEPTH_SYNTHETIC_EVIDENCE=false`. They must be off, or replaced, in any real deployment.
- Manual entry: readings entered by officers through `POST /readings`.
- Composite: later providers win (manual entry overrides fixtures); a provider that fails is skipped and recorded as unavailable, and the assessment runs on what is left.

No external feed, API key or network call is used. A real IMD, CWC or municipal gauge feed can be added as one more provider.

## Notifications

Basic, in-app only. Public notifications are created when an advisory is published or corrected; officer notifications when an item needs review or approval, or is rejected. The page shows them in a polite live region with an area filter. Warning and above are marked `assertive` in the API response. There is no SMS, e-mail or push delivery and no subscription that stores contact details.

## Accessibility and languages

- The level is always named in words, never by colour alone.
- Every control has a label; hints and errors are linked with `aria-describedby`; invalid fields get `aria-invalid`; an error summary takes focus after a failed submit.
- Tabs follow the ARIA tab pattern with arrow, Home and End keys. Touch targets are at least 44 px tall. The layout uses a responsive grid without fixed widths.
- Published alerts use the service's `renderAlert`: `role="alert"` and `aria-live="assertive"` for warning and above, `status` and `polite` otherwise.
- English and Hindi. The page follows the app language (other app languages fall back to English) and has its own selector. The Hindi text is a draft that needs review by a fluent speaker before it is relied on.

## Setup

1. `CLERK_SECRET_KEY` (server) for sign-in; without it signed-in routes answer 503 `auth_not_configured`.
2. `FIREBASE_SERVICE_ACCOUNT` (server) for persistent storage, plus the indexes listed above.
3. Assign officers in Clerk: `publicMetadata: { "floodRole": "emergency_officer", "jurisdiction": "demo-city-north" }`.
4. Replace `src/data/floodDepthReportingSeed.js` with the authority's areas, registered markers and calibration records, and set `FLOOD_DEPTH_SYNTHETIC_EVIDENCE=false`.

## Limits

- All areas, markers, calibrations and evidence are synthetic. Thresholds are the service's placeholders and need local and legal review.
- There is no map; locations are areas and registered markers. Landmarks are shown to officers only. No coordinates are collected.
- A resident reading is trusted only as far as the marker calibration and the human review; a resident could misreport, which is why it always needs a person.
- The in-memory store is per instance and not durable. Rate limits are per instance.
- The Firestore store was tested against an in-test double, not against Firestore or the emulator.
- Notifications are in-app only. Hindi is a draft; no other languages.
- Report locations on the public dashboard are counts per marker, so a marker with one report shows that one report happened there.

## Tests

```
npx vitest run src/services/floodDepthEstimationService.test.js
npx vitest run src/services/floodReportWorkflowService.test.js
npx vitest run src/services/floodEvidenceProviders.test.js
npx vitest run api/_lib/floodDepthReportStore.test.js
npx vitest run tests/flood-depth-reports.test.js
npx vitest run src/pages/FloodDepthReportingWorkspace.test.jsx
```
