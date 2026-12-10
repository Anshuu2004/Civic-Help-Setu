# Duplicate grievance workflow across channels (#2753)

Page: `/duplicate-grievances` (alias `/complaint-duplicates`), not linked from the navbar.
API: `/api/duplicate-grievances`. Builds on the core from #2733
(`src/services/semanticDuplicateGrievanceService.js`, see
[semantic-duplicate-grievance-detection.md](semantic-duplicate-grievance-detection.md)); the
core is reused, not rewritten.

Complaints arrive from four channels. Citizens file through the web page or the mobile app
(`web`, `mobile`). E-mail and phone complaints are typed in by intake staff (`email_import`,
`call_centre`); there is no mail or telephony integration. After each complaint is saved, the
workflow fetches the few complaints that could be about the same issue (same ward, inside the
time window, same asset or no asset), scores them with the core, and stores possible
duplicates as pairs for a reviewer. A pair is a suggestion only:

- complaints are never merged, hidden or closed because of a pair;
- a reviewer confirms or rejects each pair with a written reason;
- a confirmed link can be undone, and both complainants can appeal it; a different reviewer
  resolves the appeal;
- each complainant keeps their own complaint, updates and tracking code throughout.

All ward, asset and complaint data in the repository is SYNTHETIC.

## Files

| File | What it is |
| --- | --- |
| `src/services/duplicateGrievanceWorkflow.js` | intake validation, roles, retrieval, detection, review, appeal, notifications, retention, audit chain |
| `src/services/duplicateGrievanceMemoryStore.js` | in-memory store with a per-ward sorted index (development, tests, demo) |
| `api/_lib/duplicateGrievanceStore.js` | Firestore store and store selection |
| `api/_lib/handlers/duplicate-grievances.js` | HTTP handler: authentication, rate limits, routing |
| `src/services/duplicateGrievanceClient.js` | browser client (HTTP) and the in-browser demo client |
| `src/pages/DuplicateGrievanceWorkspace.jsx` | the page for citizens and staff |
| `src/data/duplicateGrievanceStrings.js` | page text, notification and explanation messages (en, hi, bn, ta) |
| `src/data/duplicateGrievanceWards.js` | SYNTHETIC demo wards, assets and categories |
| `src/services/duplicateGrievanceEvaluation.js`, `scripts/evaluateDuplicateGrievancePairs.mjs` | evaluation harness and report format |

The only change to the core is additive: `createDuplicateCaseStore({ cases })` accepts saved
cases, so a stored pair can be loaded, changed by the core's own rules and saved again. Without
`cases` the core behaves exactly as before.

## Data flow

1. **Intake** (`POST /complaints`). The body is checked against a whitelist (`clientRequestId`,
   `channel`, `text`, `ward`, `assetId`, `category`, `language`, `receivedAt`). Names, phone
   numbers, e-mail addresses, addresses and similar fields are refused (`personal_data_rejected`),
   and so is text that contains a phone number, e-mail address or PAN. Citizens may only use
   `web` or `mobile`; staff may only use `email_import` or `call_centre` and may give the time
   the e-mail or call came in (`receivedAt`, at most 30 days back). The complaint id is derived
   from the account and `clientRequestId`, so a retried request returns the same complaint (200)
   and a different body with the same request id is a `409 conflict`.
2. **Saving.** The complaint, a `received` notification and an audit entry are written in one
   transaction. The response carries a tracking code.
3. **Detection** runs after that transaction, so a complaint is never lost when detection fails
   (it stays `pending` and a reviewer can run `recheck`). Two complaints saved at the same time
   still meet: whichever check runs second sees the other one. Pair ids are derived from the two
   complaint ids, so running detection twice never creates a second pair.
4. **Review.** Pending pairs appear in the staff queue, highest score first.
5. **Decisions, undo and appeal** each load the stored pair into the core case store
   (`options.cases`), apply the core rule, and write the pair, the notifications and the audit
   events in one transaction with a version check.

## Candidate retrieval

The pool is never scanned. For a complaint with an asset the workflow runs two indexed queries;
without an asset, one:

| Query | Filters | Order |
| --- | --- | --- |
| same asset | `ward ==`, `assetKey == <asset id>`, `createdAtMs` between filing time minus and plus 168 h | `createdAtMs` descending |
| no asset given | `ward ==`, `assetKey == 'none'`, same range | same |
| complaint without asset | `ward ==`, same range | same |

This is exactly the set the core hard rules can accept (same ward; same asset or an asset
missing on one side; inside the time window), so no possible match is left out except by the
per-query limit of 200. When a query hits the limit the detection result says
`truncated: true` and the staff view shows it. Only the retrieved complaints are scored; the
core still applies its own rules to each.

The composite indexes are in `firebase/firestore.indexes.json` (11 for the three collections).
`api/_lib/duplicateGrievanceStore.test.js` records the shape of every query the store makes
during a full workflow run and checks that each one has an index. The memory store keeps a
sorted index per ward and reports how many rows it examined; a test files a complaint among
120 complaints from other wards or outside the window and checks that only 6 rows are examined.

## Roles and permissions

Roles come from the verified Clerk session's `publicMetadata`, never from the request:

- `grievanceRole`: `intake`, `reviewer`, `supervisor` or `auditor`. Without it, app admins
  (`role: admin`) are `supervisor`; everyone else is `citizen`.
- `grievanceWards`: a list (or comma-separated string) of ward ids, or `*` for all wards;
  `jurisdiction` is read when `grievanceWards` is absent. Staff without wards see no ward data
  (`403 no_jurisdiction`); app admins without wards get all wards.

| Permission | citizen | intake | reviewer | supervisor | auditor |
| --- | :---: | :---: | :---: | :---: | :---: |
| file from web or mobile | yes | | | | |
| enter e-mail or call-centre complaints | | yes | | yes | |
| own complaints, correction, appeal, claim, notifications | yes | | | | |
| list complaints in their wards | | yes | yes | yes | |
| review queue, decide, undo, resolve appeals, recheck | | | yes | yes | |
| run retention | | | | yes | |
| read the audit chain | | | | yes | yes |

Staff actions are limited to their wards (`403 wrong_jurisdiction`). A citizen can only appeal
a pair that includes a complaint in their own account; ownership is read from the stored
complaint. The core rule that the reviewer who confirmed a link cannot resolve its appeal is
kept. Denied attempts are written to the audit chain.

## API

All responses are JSON with `Cache-Control: no-store`. Errors are fixed codes
(`{ ok: false, code }`). State-changing requests go through the app's CSRF check like every
other API route.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | configuration: channels, wards, assets, categories, languages, matching constraints, retention, storage status |
| `GET /track/:code` | anyone (20 per 10 minutes per address) | status of one complaint by tracking code: reference, channel, ward, category, link status and translated notifications; no text and no other complaint |
| `GET /me` | signed in | role, wards and permissions |
| `POST /complaints` | citizen, intake, supervisor | file or enter a complaint (citizens: 20 per hour) |
| `GET /complaints/mine` | citizen | own complaints with their links |
| `POST /complaints/claim` | citizen | add a staff-entered complaint to the account with its tracking code |
| `POST /complaints/:id/correct` | owner | change text, ward, asset, category or language; at most 20 corrections; detection runs again |
| `POST /complaints/:id/recheck` | reviewer, supervisor | run detection again |
| `GET /complaints` | staff | complaints in their wards |
| `GET /queue?status=&ward=&band=&lang=` | reviewer, supervisor | pairs by status |
| `GET /appeals` | reviewer, supervisor | pairs with an open appeal |
| `GET /pairs/:id` | reviewer, supervisor | both complaints, explanation, constraints, history and confirmed groups |
| `POST /pairs/:id/decision` | reviewer, supervisor | `{ decision: confirm or reject, reason, expectedVersion? }` |
| `POST /pairs/:id/undo` | reviewer, supervisor | undo a confirmed link with a reason |
| `POST /pairs/:id/appeal` | citizen on either side | `{ complaintId, reason }` |
| `POST /pairs/:id/appeal-resolution` | a different reviewer | `{ outcome: upheld or reversed, reason }` |
| `GET /notifications?lang=` | citizen | in-app notifications, translated |
| `POST /notifications/:id/read` | owner | mark as read |
| `GET /audit-log` | supervisor, auditor | audit chain with verification |
| `POST /retention/run` | supervisor | run retention once |

Reasons are 5 to 500 characters and are checked for contact details like everything else. Every
route has a per-address limit of 60 requests a minute. Without `GRIEVANCE_REF_SALT` (or with one
shorter than 16 characters) every route except `GET /` answers `503 service_not_configured` in
production and preview.

## What reviewers see

Each pair shows both complaints side by side (channel, who entered it, ward, asset, language,
received time, text after the core's redaction), the score and band, a plain-language
explanation from the core's message codes, the matching constraints that applied (same ward,
asset rule, time window, thresholds, weights, model and rule versions, retrieval strategy and
whether it was truncated), the result of the latest recheck, and the full review history.
When the two complaints are in different languages the page says that the built-in similarity
cannot compare them, so a low wording score is not evidence either way.

## Citizens: tracking, correction, appeal and notifications

- The tracking code (`DG-XXXXX-XXXXX-XXXXX-XXXXX`) is derived from the complaint id and the
  salt; only its hash is stored. It works without an account. Staff read it out to callers and
  e-mail complainants. Whoever holds it can see the status and can add an unclaimed complaint
  to their account, so it should be treated like a password.
- The owner can correct the complaint. It keeps its id and filing time; the changed field names
  and time are recorded; detection runs again; pending pairs that no longer pass the rules are
  marked for the reviewer, never removed.
- Either complainant on a confirmed link can appeal. Nothing about their complaint changes while
  the appeal is open.
- Notifications are in-app only: `received`, `linked`, `unlinked`, `correction_saved`,
  `appeal_received`, `appeal_upheld`, `appeal_reversed`. They are stored as codes and rendered
  in the reader's language, so changing the language changes old notifications too. No SMS,
  e-mail or push message is sent.

## Languages

The citizen page, notifications and explanations are in English, Hindi, Bengali and Tamil. The
translations have not been reviewed by native speakers and should be before production. The
staff side is English only. Complaints can be filed in 11 languages; the language is stored and
used for the page's `lang` attribute and for the cross-language warning. The built-in embedder
is lexical and does not match the same issue written in two languages, so cross-language
duplicates are found only when the asset and time agree strongly enough, and the page and the
evaluation report say so.

## Storage

| Collection | Contents |
| --- | --- |
| `duplicateGrievanceComplaints` | complaint fields above, pseudonymous owner and entering-staff references, tracking hash, revisions, detection summary |
| `duplicateGrievancePairs` | the core case (ids, score, band, components, status, history, appeal) plus ward, channels, languages, explanation codes, constraints and retention dates |
| `duplicateGrievanceNotifications` | complaint id, code, parameters, read time, delete date |
| `duplicateGrievanceAudit` | hash-chained entries; ids, roles, pseudonymous references and counts only |
| `duplicateGrievanceMeta` | the head of the audit chain |

All five are server-only in `firebase/firestore.rules` (`allow read, write: if false`); only the
API writes them, with the Admin SDK. In production and preview the API answers
`503 storage_unavailable` when Firestore is not configured. In development without Firestore it
uses an in-memory store that is lost on restart.

Account ids are never stored: the API keeps `usr-` references derived from the Clerk id and
`GRIEVANCE_REF_SALT`. The audit chain uses sorted keys and the same hash rule as the core, so the
core's `verifyAuditLog` checks it; `GET /audit-log` returns the verification result.

## Retention

Defaults (to be confirmed by the municipality and legal review):

| What | When |
| --- | --- |
| complaint text | removed 365 days after filing; held 30 more days at a time while an appeal on one of its links is open |
| pending and rejected pairs | deleted 90 days after they were created or rejected |
| confirmed and undone pairs | kept with the complaint record (they are the review history) |
| notifications | deleted after 90 days |
| the rest of the complaint record (no text) | kept; its period should follow the municipality's grievance records schedule, which is not set here |

Records past their date are hidden on every read straight away. `POST /retention/run` removes
them in batches of 200 and reports whether more remain. There is no scheduled job yet: a
supervisor runs it, or a cron can call it.

## Privacy

- No names, phone numbers, e-mail addresses, addresses, photos or attachments are accepted.
  Contact details inside the text are refused rather than stored. Detection is pattern-based
  and will miss names and street addresses, so complaint text is still personal data.
- Staff see text after the core's redaction. Citizens never see another person's complaint,
  only that a link exists and its status.
- Audit entries and notifications hold ids, codes and counts only.

## Accessibility

Every control has a visible label; errors are announced (`role="alert"`) and results are
announced politely (`role="status"`). Decisions and appeal outcomes are radio buttons in a
fieldset with a legend. Scores are always given as text with the band and an explanation, never
by colour. Tables have column headers and scroll sideways on small screens; forms wrap. In demo
mode the page was checked in headless Chromium at 1280 and 390 px wide as a citizen, a reviewer,
a supervisor and in Hindi: no horizontal page scroll, no unlabelled control, no button or field
under 44 px high and no console errors. It has not been tested with a screen reader.

## Setting it up

1. Set `GRIEVANCE_REF_SALT` (random, at least 16 characters) and the Firebase and Clerk server
   variables in the Vercel project. Changing the salt invalidates every tracking code.
2. Deploy the rules and indexes: `firebase deploy --only firestore:rules,firestore:indexes`.
3. Give staff `grievanceRole` and `grievanceWards` in Clerk `publicMetadata`.
4. Replace the SYNTHETIC wards and assets in `src/data/duplicateGrievanceWards.js` with the
   municipality's register.

When Clerk is not configured the page runs a demo in the browser with SYNTHETIC people and
complaints, and nothing is sent to the server. With Clerk but no session it asks the person to
sign in and still offers tracking by code.

## Evaluation

The suggestion quality has not been measured on real complaints. The harness for that is
included:

```
node scripts/evaluateDuplicateGrievancePairs.mjs pairs.json [--json] [--threshold 0.8] [--min-precision 0.95]
```

The input format is described at the top of `src/services/duplicateGrievanceEvaluation.js`
(`format: "dup-grievance-eval/1"`, labelled pairs in the core complaint shape). A pair is used
only when it is marked `consented: true` and `redacted: true` and its text has no contact
details left; everything else is counted and left out. The report gives precision and recall
overall, per channel pair, for same-language and cross-language pairs, per language and for very
short text, plus the lowest threshold that meets a precision target and warnings for synthetic
data, small groups and the lexical embedder. A replacement embedder can be evaluated by passing
`embedder` and `modelVersion`.

Before production, run it on real, consented, labelled pairs from each channel and each
supported language, and set `suggestMin` and `reviewMin` from the result.

## Limits

- The embedder is lexical. Cross-language matching is not production-ready.
- Rate limits are per server instance.
- Notifications are in-app only.
- The mobile app is not in this repository; it would post `channel: "mobile"` to the same API.
- Wards and assets are a static SYNTHETIC list.
- Rules and indexes were checked by tests in the repository, not deployed.
