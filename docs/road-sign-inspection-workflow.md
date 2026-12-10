# Road-sign inspection workflow (#2750)

This builds on the road-sign core merged in #2881 (`src/services/roadSignInventoryService.js`, #2730) and does not reimplement it. Inspectors record what they see at a sign. A supervisor reviews the record, and only an approved record becomes an inspection task. The inventory changes only after a second supervisor approves.

Everything is entered by hand and decided by fixed rules. There is no model, image processing or detector, and no photos are collected.

## Files
| Part | File |
| --- | --- |
| Workflow rules, review gate, tasks, changes, notifications | `src/services/roadSignInspectionWorkflowService.js` |
| In-memory store (tests, local development, demo mode) | `src/services/roadSignInspectionMemoryStore.js` |
| Firestore store and store selection | `api/_lib/roadSignInspectionStore.js` |
| API handler, registered in `api/[...path].js` | `api/_lib/handlers/road-sign-inspections.js` |
| Seeded synthetic inventory on the existing road segments | `src/data/roadSignSeedInventory.js` |
| Browser clients (live API and in-browser demo) | `src/services/roadSignInspectionClient.js` |
| Page and panels, route `/road-sign-inspections` | `src/pages/RoadSignInspectionWorkspace.jsx`, `src/components/roadSignInspection/` |
| Interface text (en, hi, bn, ta) | `src/data/roadSignInspectionStrings.js` |

## What it reuses from the core
| Need | Core function |
| --- | --- |
| Readability score and band | `scoreReadability` |
| Priority (zone + sign class + finding + overdue) | `prioritiseFinding` |
| Find a listed sign from a position | `matchDetection` |
| Human decision rules (human actor, allowed role, written reason) | `createReviewQueue` with `REVIEW_ROLES` |
| Inspection task, only after human approval | `buildInspectionTask` |
| Audit events and hashes | `createAuditLog`, `stableHash` |

The core was not changed apart from one comment that said nothing used it yet.

## Data flow
```
inspector records a sign (form)  ->  POST /reports  ->  validate, privacy checks
  -> assessInspection (core readability + manual floors + core priority)
  -> report "pending_review" + notification to supervisors of that area
supervisor or inspector "correct"  ->  new revision, earlier one kept, reassessed
supervisor (not the sender or last corrector) "approve"  ->  one transaction:
     report approved + inspection task (if not readable) + sign's last inspection + notifications
task: open -> in_progress -> completed (with outcome) | cancelled (supervisor only)
outcome "confirmed_missing"  ->  suggested change only
inventory change proposed  ->  a supervisor who did not propose it approves  ->  inventory updated
```

## Manual readability and findings
A person on site has no camera blur and no sign size in a frame, so the manual policy sets those two weights to zero (`MANUAL_READABILITY_POLICY`). The other weights and the bands are the core's own. The sign face is mapped to contrast: clear 0.9, faded 0.5, very faded 0.2. Obstruction share and leaning are passed as measured.

What the inspector reports can only make the finding worse, never better (`FINDING_FLOORS`):

| Observation | Finding at least |
| --- | --- |
| damaged or obstructed | degraded |
| face faded | degraded |
| face very faded | poor |
| damage "broken" | poor |
| obstruction 90% or more | unreadable |
| possibly missing | likely_missing (a hint, no readability score) |

When "readable" was chosen but the values say otherwise, the reviewer sees the warning `condition_conflicts_with_measurements`. Signs the inventory lists as missing or removed also get a warning.

Priority comes from the core rules unchanged. School zones and intersections score highest, and an overdue inspection adds a bonus. Confidence is not used. The reasons are shown on each card, for example "zone 40 + sign type 30 + finding 15 + overdue 10".

## Human approval
- **Reports:** corrections can come from an inspector or a supervisor and need a reason of at least 5 characters. Approve and reject need a supervisor who is not the sender and not the last corrector (`four_eyes`). Stale decisions are refused (`expectedRevision`).
- **Tasks:** a task is an inspection request only. It is never a repair order. Only a supervisor can cancel one. Completing a task needs an outcome and a note.
- **Inventory changes:** setting a sign's status, correcting its facing or zone, or adding an unlisted sign are proposals. A supervisor who did not propose the change must approve it. "Confirmed missing" on a task only fills in a proposal.
- **Locked history:** each report, task and change keeps a hash-chained audit list. If the stored chain does not verify, decisions on that item are blocked (`audit_broken`).

## Status, history and notifications
- Reports: `pending_review`, `approved`, `rejected`, with `history`, `reviewNotes` and earlier `revisions`.
- Tasks: `open`, `in_progress`, `completed`, `cancelled`, with notes and history.
- Changes: `pending_approval`, `approved`, `rejected`.
- Signs: approved changes and approved inspections are stored as overrides on top of the inventory, with their own history.
- Notifications are in-app only; nothing is sent by e-mail or SMS. They cover a new report (to the area's supervisors), a correction, approval or rejection (to the sender), a new task (to the area's inspectors), a closed task (to supervisors), and a proposed or decided change. A person never gets a notice for their own action.

## Roles and access
Clerk `publicMetadata` sets both values. Only an administrator can change them:

| Metadata | Effect |
| --- | --- |
| `role: "admin"` | supervisor; all areas unless `jurisdiction` is set |
| `roadSignRole: "inspector"` or `"supervisor"` | that role |
| `jurisdiction: "IN-KA"` (for example) | the area whose signs, reports and tasks the person sees |
| anything else | citizen: 403 on every route except health |

An inspector or supervisor without a `jurisdiction` is refused. The seed areas are IN-KA, IN-MH, IN-DL, IN-TN and IN-WB.

## API
All routes are under `/api/road-sign-inspections`. They go through the dispatcher's Origin/CSRF checks and the shared error contract.

| Method and path | Purpose |
| --- | --- |
| `GET /` | health, storage kind, inventory kind, versions (public) |
| `GET /summary` | counts for the dashboard and the caller's role and area |
| `GET /segments`, `GET /inventory?segmentId=` | road segments and signs in the caller's area |
| `GET /inventory/match?lat=&lng=&signClass=&headingDeg=` | find a listed sign by position (core matcher) |
| `GET /reports?status=&assetId=&limit=&cursor=`, `GET /reports/:id` | list, or one report with audit and revisions |
| `POST /reports` | record an inspection (201; 200 for a repeat of the same `clientRequestId`) |
| `POST /reports/:id/review` | `approve`, `reject` or `correct` |
| `GET /tasks?status=`, `POST /tasks/:id/status` | list and move tasks |
| `GET /inventory-changes?status=`, `POST /inventory-changes`, `POST /inventory-changes/:id/review` | propose and decide changes |
| `GET /notifications`, `POST /notifications/:id/read` | in-app notifications |

Limits: 120 requests a minute per address and 30 changes a minute per person. Request bodies over 16 KB are refused. Lists return at most 100 items and use cursors.

Error codes map to HTTP 400, 401, 403, 404, 409, 413, 429, 503 and 507 (`statusForErrorCode`). Through `api/[...path].js` every failure body is replaced by the shared generic error contract (for example `code: "CONFLICT"`, no field details). The page therefore checks fields itself before sending and works from the HTTP status.

## Storage
| Situation | Behaviour |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` set | Firestore. Each change is one transaction, so a decision, its task, the sign update and the notifications are written together or not at all. |
| No Firestore, production (`NODE_ENV` or `VERCEL_ENV` is `production`) | Refused: 503 `storage_unavailable`. Health still answers, with `status: "degraded"`. |
| No Firestore, production, `ROAD_SIGN_INSPECTIONS_ALLOW_MEMORY=true` | In-memory store, on purpose. Records are lost on restart. |
| No Firestore, not production | In-memory store per warm function instance. The API reports `persistent: false` and the page says records are temporary. |

Collections (server-only; `firebase/firestore.rules` denies client access): `roadSignInspectionReports`, `roadSignInspectionTasks`, `roadSignInventoryChanges`, `roadSignInventoryAssets` (overrides on the inventory), `roadSignInspectionNotifications`. Composite indexes are in `firebase/firestore.indexes.json`. Lists are newest first by `updatedAt`, then document id.

Environment variables:
- `CLERK_SECRET_KEY`: verifies sessions. Without it, every protected route answers 503 `auth_unavailable`.
- `FIREBASE_SERVICE_ACCOUNT`: the Firestore credentials.
- `ROAD_SIGN_ACTOR_REF_SALT`: the salt for pseudonymous actor references. Set it in production. Changing it breaks the link to earlier records.
- `ROAD_SIGN_INSPECTIONS_ALLOW_MEMORY`: allows temporary storage in production (see above).

## Inventory
The repository has no real sign inventory. `createSeedInventoryProvider` places five synthetic signs on each of the existing demo road segments (`SEED_ROAD_SEGMENTS` in `src/data/roadSafetyContract.js`): a speed limit, a school-zone sign, a pedestrian crossing, a give-way sign and a direction sign. Every sign is marked `synthetic: true`. A real feed only needs the same interface: `{ id, synthetic, listSegments(), listAssets() }`, passed to the handler as `getInventory`. If the provider fails, the workflow refuses changes (`inventory_unavailable`) and does not fall back to guessed data.

## Privacy
- Only the listed fields are accepted. Fields that look personal (photo, image, name, phone, email, address, plate, vehicle, licence, Aadhaar and similar) are refused as `personal_data_field`. Notes and reasons are checked for e-mail addresses, phone numbers, Aadhaar-like and PAN-like numbers and vehicle numbers.
- The Clerk user id is never stored. Records hold `act-` plus 24 hex characters of a salted SHA-256. The page shows "you" or "another inspector", never an id.
- Audit events hold codes, ids and note lengths, never note text. Request addresses are used only for in-memory rate limiting and are not written to any record.
- The demo data is synthetic. Demo users are labels, not accounts.

## Page
Route `/road-sign-inspections` has these sections: an overview, the inspection form (with "find a sign by location" and the sign's earlier reports), the review queue, tasks, inventory changes and notifications.
- **Live mode** uses the Clerk session and the CSRF header.
- **States:** if the service cannot be reached, the person is not signed in or has no road-sign role, the page says so and offers a demo mode. The demo runs the same workflow in the browser on synthetic data and the memory store, so nothing is sent or saved. Loading, empty and error states are shown in every section.
- **Accessibility:**
  - every control has a label, and fields with errors use `aria-invalid` and `aria-describedby`;
  - the form's error summary receives focus, and results are announced in a polite live region;
  - buttons and links are at least 44 px, with visible focus;
  - the layout works on narrow screens;
  - in-page navigation lists the sections, and the page sets `lang`.
- **Languages:** English, Hindi, Bengali and Tamil, following the app's language setting, with a selector on the page. Missing keys fall back to English. The Hindi, Bengali and Tamil text has not been reviewed by native speakers.

## Tests
```
npx vitest run src/services/roadSignInspectionWorkflowService.test.js
npx vitest run tests/road-sign-inspections.test.js tests/road-sign-inspections-store.test.js
npx vitest run src/pages/RoadSignInspectionWorkspace.test.jsx
npx vitest run src/services/roadSignInventoryService.test.js
```

## Limits and not covered
- No real inventory feed. No admin screen to assign `roadSignRole` and `jurisdiction`; they are set in Clerk.
- No e-mail, SMS or push notifications. No offline queue.
- Firestore is tested with a fake, not with the emulator. Clerk is tested with an injected verifier, not a live tenant.
- The summary counts at most 500 records per list.
- The full `api/[...path].js` default export currently overflows the stack on routes that reach a handler, because the gateway and backpressure middlewares and the error-contract Proxy wrap each other. This was already the case on main (`tests/public-toilets.test.js` fails the same way) and is not changed here. The tests build the same stack with those two middlewares switched off.

## Rollout and rollback
The change is additive: a new route, a new API path and new collections. Deploy the Firestore rules and indexes first. Then set `CLERK_SECRET_KEY`, `FIREBASE_SERVICE_ACCOUNT` and `ROAD_SIGN_ACTOR_REF_SALT`, and assign roles in Clerk. To roll back, remove the route and the dispatcher entry. Stored records can stay; nothing else reads them.
