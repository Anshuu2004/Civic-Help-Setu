# Public-asset damage workflow: form, API, storage and staff dashboard (#2749)

This connects the rules service from #2729 (`src/services/publicAssetDamageService.js`, merged in PR #2876) to the app. The service is reused, not copied. Its only change is one extra asset type, `public_fixture`, for fixed street furniture such as drinking-water posts, railings and bollards.

Page: `/public-asset-damage` (alias `/report-damaged-bench`). API: `/api/public-asset-damage/*`.

## What a citizen sends
The form collects structured answers only:
- asset type, chosen by the person (bench, bus stop, shelter, public fixture);
- one to six defects from a fixed list for that type;
- either an asset picked from the registry list, or the device location (GPS) when the asset is not listed;
- when the damage was seen (within the last 30 days);
- a client request id, so a retried submission does not create a second report.

No photos, video, names, phone numbers, addresses or free text are accepted. The API rejects bodies with personal-looking keys (`name`, `phone`, `email`, `address`, `aadhaar`, ...), media keys (`photo`, `image`, `video`, `media`, `file`, ...) or values that look like an email, Indian mobile number, Aadhaar or PAN, with `400 ERR_PERSONAL_DATA`. Because no media is accepted, there is nothing to redact. The media slot of each record holds a hash of the report id with `redactionStatus: 'not_applicable'`, and the staff view shows `planMediaHandling` saying staff may not view any media. Accepting photos needs a real redaction step first; this change does not fake one.

## Data flow
```
form -> POST /reports -> findPersonalData -> normaliseCitizenSubmission (registry pick or GPS)
     -> intakeReport (service: validate, match registry, find duplicates, route, triage)
     -> store.createReport (transaction: record + idempotency key + notifications + audit)
staff dashboard -> POST /reports/:id/actions (expectedVersion) -> applyStaffAction
     -> service review queue (human, reason, approve/correct/reject) -> routeReport -> transitionReport
     -> store.updateReport (transaction, version check) -> notifications + audit
```

## Roles
| Who | How it is decided | Can do |
| --- | --- | --- |
| Anyone | no sign-in | read the health check and the asset list |
| Citizen | signed in with Clerk | send reports, see own reports and updates, reopen a resolved report, appeal a rejection once |
| Staff reviewer | Clerk `publicMetadata.role = 'admin'` | review queue, approve, correct, reject, assign, record progress, resolve, close, merge duplicates |
| Staff supervisor | admin plus `publicMetadata.publicAssetRole = 'supervisor'` | as reviewer, plus the review decision and appeal on urgent reports, which the service reserves for supervisors |

Staff see only reports in their `publicMetadata.jurisdiction` (for example `Delhi`). Without it, the value is `*` (all areas). Staff ids are stored as salted pseudonyms (`staff-<hash>`), and reporters as salted hashes.

## Rules wired into the repair workflow
- Urgency and owner come from the service's `routeReport` rules (hazard defects, shelters and bus stops, sensitive sites, graffiti-only low). They are recomputed when staff approve or correct a report.
- A person must approve or correct a report before it can be assigned or resolved. The service enforces this (`not_validated`).
- Approval is blocked while the owning body is unknown (`owner_required`) or the registry match is ambiguous (`asset_choice_required`). Staff pick the owner or asset with a correction.
- A crew can only be assigned when it belongs to the routed owning body (`crew_owner_mismatch`). The four crews are synthetic.
- Progress stages cannot go backwards and are capped at 20 entries. Resolution needs an after-repair evidence reference, stored only as a hash.
- The due time is the submission time plus the service SLA for the urgency (24 h, 72 h, 10 days or 30 days). Reports past due are flagged as overdue in both views.
- Duplicates found at intake are shown to staff. Merging keeps both records and needs a person.
- Appeals are decided by a different person from the one who decided the report (`four_eyes`).
- Every change is a hash-chained audit event built with the service's `createAuditLog`. The staff view reports whether the chain is intact.

## Endpoints
| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /api/public-asset-damage` | anyone | health: storage kind and whether it is persistent |
| `GET /registry?assetClass=&jurisdiction=&q=` | anyone | active assets only, at most 50 |
| `POST /reports` | citizen | 6 per minute per person; replays return the first report |
| `GET /my-reports` | citizen | own reports and status updates |
| `POST /reports/:id/reopen`, `/appeal` | citizen | reason required; another person's report returns 404 |
| `GET /reports?status=&cursor=` | staff | queue for the staff jurisdiction, sorted by urgency, cursor paging |
| `GET /reports/:id` | staff | one report |
| `POST /reports/:id/actions` | staff | `{ action, expectedVersion, ... }`; stale version returns `409 ERR_VERSION_CONFLICT` |
| `POST /reports/:id/merge` | staff | merges report `:id` into `{ primaryReportId }`; needs `expectedVersion` and `primaryExpectedVersion` |
| `GET /notifications`, `GET /audit-log` | staff | staff updates for the jurisdiction; audit entries without account ids |

All routes go through the shared dispatcher in `api/[...path].js` and its request security (CSRF/origin checks, rate limits). Requests with a bearer token may omit `Origin`.

## Notifications
Notifications are in-app only. A record is stored for the reporter when a report is received and when its status changes, and for staff of the jurisdiction when a new report arrives. They show in "My reports" and on the staff dashboard, in the chosen language. No email, SMS or push messages are sent.

## Asset registry
`src/services/publicAssetRegistry.js` puts any list of asset rows behind one interface (`get`, `search`, `jurisdictions`). The default registry combines:
- the existing bus-stop directory from the accessibility audit (`BUS_STOP_AUDIT_DIRECTORY`), owned by the transit authority;
- 13 invented rows in `src/data/publicAssetRegistrySeed.js`, all labelled "(synthetic)".

No real municipal registry is connected. To use one, pass a different registry to `createPublicAssetDamageHandler({ getRegistry })`.

## Storage
`api/_lib/publicAssetDamageStore.js` has two stores with the same contract and tests:
- `FirestorePublicAssetDamageStore`, used when `FIREBASE_SERVICE_ACCOUNT` is set. Collections: `publicAssetDamageReports`, `publicAssetDamageIntakeKeys`, `publicAssetDamageNotifications`, `publicAssetDamageAudit`. Writes use transactions. Updates check the record version. Indexes are in `firebase/firestore.indexes.json`, and `firebase/firestore.rules` denies all client access to these collections.
- `InMemoryPublicAssetDamageStore`, used for local development and tests. Data is lost on restart, and the dashboard shows "Demo storage".

In production (`NODE_ENV` or `VERCEL_ENV` = `production`) without Firestore, the API returns `503 ERR_STORAGE_UNAVAILABLE` and nothing is saved. To allow the memory store there for a demo, set `PUBLIC_ASSET_DAMAGE_ALLOW_MEMORY_STORE=true`.

## Configuration
| Variable | Needed for |
| --- | --- |
| `CLERK_SECRET_KEY` | verifying signed-in users |
| `PUBLIC_ASSET_DAMAGE_SALT` | salting reporter hashes and staff pseudonyms; at least 16 characters; required in production (otherwise `503 ERR_NOT_CONFIGURED`), with a fixed development salt used elsewhere |
| `FIREBASE_SERVICE_ACCOUNT` | persistent storage |
| `PUBLIC_ASSET_DAMAGE_ALLOW_MEMORY_STORE` | optional; `true` allows the memory store in production |

Deploy the Firestore indexes and rules before enabling the page in production.

## Languages and accessibility
The page ships in English and Hindi (`src/services/publicAssetDamageI18n.js`). The Hindi text and status catalogue need review by a native speaker. Other app languages fall back to English. Every control has a visible label. Errors are linked with `aria-describedby` and announced with `role="alert"`, results with `role="status"`. Touch targets are at least 44 px and the layout is one column on narrow screens.

## Tests
- `src/services/publicAssetDamageWorkflow.test.js`: intake, privacy checks, staff and citizen actions, routing and the human-validation gates.
- `src/services/publicAssetRegistry.test.js`: the registry interface and seed data.
- `src/services/publicAssetDamageI18n.test.js`: catalogue completeness and fallback.
- `api/_lib/publicAssetDamageStore.test.js`: one contract run against the memory store and a fake Firestore, plus failure cases.
- `tests/public-asset-damage.test.js`: handler routes, auth, roles, jurisdiction, idempotency, version conflicts and dispatcher wiring.
- `src/pages/PublicAssetDamageWorkspace.test.jsx`: form, validation, submission payload, Hindi, my reports and the staff dashboard (jsdom).

## Limits
- The registry is the bus-stop directory plus synthetic rows. Crews, owner bodies, SLAs and urgency rules are placeholders that need the owning bodies' input.
- No photos are accepted, so staff cannot see the damage. They confirm it on site.
- Notifications are in-app only.
- Only English and Hindi are available.
- The rate limiters are per instance (in memory), like the rest of the API.
- Not checked in a real browser or with a screen reader; the jsdom tests cover the behaviour.
