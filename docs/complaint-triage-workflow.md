# Complaint triage workflow (#2752)

Citizen complaint submission, staff review and routing, tracking, corrections, appeals, notifications, retention and audit, built on the multilingual triage service from #2907 ([multilingual-complaint-triage.md](multilingual-complaint-triage.md)).

Pages: `/complaint-triage` and `/report-complaint` (`src/pages/ComplaintTriageWorkspace.jsx`, no navbar link). API: `/api/complaint-triage` (`api/_lib/handlers/complaint-triage.js`).

## What it reuses

No classifier, rule set or workflow is duplicated.

| Existing module | Used for |
| --- | --- |
| `src/services/multilingualComplaintTriageService.js` (#2907) | redaction, script detection, emergency and statutory rules, `triageComplaint` (queue, reasons, flags), the human review queue (`createReviewQueue`) for review and triage appeals, `requestClosure`, the feedback store and `driftReport` for the quality summary, and the audit-detail filter |
| `src/services/grievanceDepartmentRoutingService.js` (#1445) | its phrase rules are the suggestion source (through the core's `classify` hook), its ranked departments and evidence phrases are shown as routing evidence, its `officialRule` provenance is shown next to each department, and its PII guard is the last check after redaction |
| `src/services/municipalGrievanceWorkflowService.js` (#1669) | once a person routes a complaint it becomes a municipal grievance: escalation stages (ward officer, zonal commissioner, appellate authority), SLA due dates, reason codes, `reviewGrievance`, the citizen `fileAppeal` rule and `evaluateOverdueStatus` |

The one change to the core service is additive: `triageComplaint` takes an optional `classifyScripts` list. Without it, behaviour is unchanged and the 55 existing tests pass unchanged.

New files:

| File | Purpose |
| --- | --- |
| `src/services/complaintTriageWorkflowService.js` | the workflow: validation, triage, review, routing, department actions, corrections, appeals, closure, withdrawal, notifications, summary, audit, retention |
| `src/services/complaintTriagePrivacy.js` | name, address and document redaction on top of the core's; personal-data key check |
| `src/services/complaintTriageRouting.js` | adapter from the routing phrase rules to the core `classify` hook; rule provenance |
| `src/services/complaintTriageMemoryStore.js` | store interface and in-memory store (tests, development, demo) |
| `api/_lib/complaintTriageStore.js` | Firestore store (transactions, version checks) and store selection |
| `api/_lib/handlers/complaint-triage.js` | HTTP layer: Clerk sign-in, roles, pseudonymous references, limits |
| `src/services/complaintTriageClient.js` | API client and in-browser demo client |
| `src/data/complaintTriageAreas.js` | SYNTHETIC demo areas, wards and departments |
| `src/data/complaintTriageStrings.js` | interface text in English, Hindi, Bengali and Tamil |
| `src/pages/ComplaintTriageWorkspace.jsx`, `src/components/complaintTriage/*` | the page |

## Data flow

```
citizen form (structured fields + free text, any language)
  -> browser preview of the redacted text (same function as the server)
  -> POST /api/complaint-triage/complaints (Clerk session; user id -> HMAC reference)
  -> redactComplaintText (core rules + names, addresses, PAN, passport, vehicle)
  -> residual PII check (routing service guard): refuse if anything is left
  -> triageComplaint (core): script, emergency/statutory rules, suggestion via the
     routing phrase rules (Latin script only), ward check, queue, reasons
  -> stored as awaiting_review with urgency; staff and the citizen are notified in-app
  -> a person approves, corrects or rejects (core review queue checks role and reason)
  -> approved/corrected: municipal grievance (stage, due date) -> department actions
  -> resolved or rejected: citizen confirms or appeals -> a different supervisor decides
  -> closed by a person -> text erased after 90 days -> record deleted after 365 days
```

## Rules

1. The software never decides. Routing, rejection, department actions, corrections, appeal decisions and closure are each a person's action with a written reason (at least 5 characters; 10 for appeal decisions and closure).
2. The suggestion comes from the grievance routing phrase rules. Their scores are not probabilities: they are capped at 0.84, below the core's high-confidence threshold of 0.85, so a phrase match never reaches a department intake queue, and the page labels the score "phrase-match score, not a calibrated probability". A trained, calibrated model can be passed as `model` to `createComplaintTriageHandler`; the page then shows "calibrated probability".
3. The phrase lists are English, so suggestions are made for Latin-script text only. Devanagari, Bengali, Tamil and other scripts go to the language review queue with no suggestion to approve. Hindi written in Latin letters is read as English-script text.
4. Urgent: an emergency keyword (core rules) or the citizen answering that someone is in danger. Urgent complaints and statutory categories need a supervisor at review; only a supervisor can reject (department) or close an urgent complaint. The form shows the 112 emergency number first.
5. Nobody acts on their own complaint. Staff see their own complaints only as a citizen.
6. An appeal is decided by a supervisor who made neither the appealed decision nor an earlier appeal decision on that complaint. A triage appeal that is overturned reopens review for a supervisor; a department appeal moves the grievance up one stage (municipal `fileAppeal`) and back to work if overturned.
7. Appeals: within 30 days of a rejection or resolution, at most 2 per complaint. Closure: after the citizen confirms, after the appeal time, or when no appeals are left.
8. Corrections: the citizen can ask to change the category or ward before review, and add details while the complaint is open (at most 2 open, 5 in total). A person accepts or declines (declining needs a reason). An accepted category or ward change runs the core triage again.
9. Every change is one commit with its notifications and audit entries. A stale `expectedVersion` gives 409; a concurrent write is retried up to three times on the new state with all checks.

## Roles and areas

Roles come only from Clerk `publicMetadata.complaintTriageRole` and the area from `publicMetadata.jurisdiction`. Any other signed-in person is a citizen. An app admin (`role: admin`) without a complaint role acts as supervisor for all areas (`*`).

| Role | Can |
| --- | --- |
| citizen | file, track, correct, appeal, confirm, delete own complaints |
| triage_officer | list, review (not urgent), decide corrections, department actions, close (not urgent) |
| supervisor | all of the above for urgent cases too, decide appeals, audit log, quality summary, retention run |
| department_officer | list, department actions (not reject urgent) |
| auditor | list, audit log, quality summary |

## Endpoints

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /api/complaint-triage` | public | form options, classifier mode, storage kind, policy |
| `GET /me` | signed in | role and area |
| `GET /summary?jurisdiction=` | signed in | queue counts, urgent waiting, overdue, suggestion quality (supervisor, auditor) |
| `POST /complaints` | signed in | file a complaint (201; 200 for a replay of the same `clientRequestId`) |
| `GET /complaints/mine?cursor=` | signed in | own complaints with timeline, explanation and actions |
| `GET /complaints/:id?as=citizen` | owner or staff in the area | citizen or staff view |
| `POST /complaints/:id/corrections` | owner | ask for a correction or add details |
| `POST /complaints/:id/corrections/:cid/decision` | staff | accept or decline |
| `POST /complaints/:id/appeal` | owner | appeal a rejection or resolution |
| `POST /complaints/:id/appeal/decision` | supervisor | uphold or overturn |
| `POST /complaints/:id/confirm-resolution` | owner | confirm the fix |
| `POST /complaints/:id/withdraw` | owner | delete (before any decision) or withdraw and erase |
| `POST /complaints/:id/review` | triage officer, supervisor | `approve`, `correct` (category, department, ward, urgency) or `reject` (reason code) |
| `POST /complaints/:id/department-action` | staff | `START_WORK`, `RETURN_FOR_INFO`, `ESCALATE`, `RESOLVE`, `REJECT` with municipal reason codes |
| `POST /complaints/:id/close` | triage officer, supervisor | close with a reason |
| `GET /queue?queue=&jurisdiction=&cursor=` | staff | `review`, `corrections`, `department`, `appeals`, `decided`, `closed` |
| `GET /notifications`, `POST /notifications/:id/read` | signed in | in-app notifications |
| `GET /audit-log?jurisdiction=` | supervisor, auditor | hash-chained audit entries and a chain check |
| `POST /retention/run` | supervisor | apply the retention schedule |

Errors are `{ error, code, details? }`; `details` lists `{ field, code }` for the form. Codes map to 400, 401, 403, 404, 409, 413, 429 and 503. Unexpected storage errors become 503 `storage_error` without internal detail. Through the app dispatcher a failure may be rewritten into the shared error contract; the client then works from the HTTP status.

## Privacy

- Raw complaint text is never stored or logged. The server redacts e-mail addresses, links, long numbers (phone, Aadhaar), handles, ID-like strings, PAN, passport and vehicle numbers, names after honorifics, self-introductions ("my name is", "मेरा नाम") and relation markers (s/o, w/o), house, flat and plot numbers ("मकान नंबर" too), `#12`, numbered streets and six-digit PIN codes. Text that still contains personal data after that is refused (400 `personal_data_remaining`). Notes, reasons, correction text and appeal grounds go through the same steps.
- Request bodies with personal-data fields (name, phone, email, address, photo, location and similar) are refused (400 `personal_data_rejected`). The form has no such fields and no photo upload.
- Clerk user ids are not stored. Owners and staff are stored as `ref-` + HMAC-SHA256(`COMPLAINT_TRIAGE_REF_SALT`, user id). Staff decisions are shown to others as "another person".
- Audit entries hold references, event types and a filtered detail map (the core filter drops personal-looking keys and long values). No complaint text.
- Nothing is kept in browser storage. The demo runs in memory and is lost on reload.

Known redaction limits: the rules are patterns. Names without an honorific or introduction, addresses without a number, and names in scripts other than Latin and Devanagari are not found. "I am" or "Dr" followed by a capitalised word is over-redacted ("I am [name] about the road"). Staff see only the stored redacted text, and erasure is on a schedule, which limits the effect of a miss.

## Retention and deletion

Placeholder periods, not legal advice; they need review by the responsible department and a legal team (`WORKFLOW_POLICY.retention`).

| Data | Kept |
| --- | --- |
| complaint text, additions, notes, reasons, appeal grounds | until 90 days after the complaint is final, then erased (categories, dates, outcomes and the audit trail stay) |
| complaint record | until 365 days after it is final, then deleted |
| withdrawn after a decision | text erased and owner link removed at once; record deleted after 30 days |
| withdrawn before any decision | deleted at once with its receipt |
| notifications | 90 days |
| audit entries | not deleted by this schedule (no personal data) |

"Final" is the closing date, or the end of the 30-day appeal time for a rejected or resolved complaint (the decision date when no appeals are left). `runRetention` (supervisor, or a scheduled job with a supervisor account) erases and deletes what is due, 100 records per run; `more: true` means run again. Each step writes an audit entry.

## Storage

Firestore collections (server only, `firebase/firestore.rules`, [FIREBASE_RULES.md](FIREBASE_RULES.md)): `complaintTriageComplaints`, `complaintTriageReceipts`, `complaintTriageNotifications`, `complaintTriageAuditEntries`, `complaintTriageAuditHeads`. Every commit is one transaction. List queries use one equality filter ordered by `updatedAt` and document id, with composite indexes in `firebase/firestore.indexes.json` (a test checks that every list query the workflow runs has one).

Without Firestore (`FIREBASE_SERVICE_ACCOUNT` unset): production and preview answer 503 `storage_unavailable` and store nothing; local development uses a per-instance memory store and the page says records are temporary.

## Setup

1. `CLERK_SECRET_KEY` (sign-in), `FIREBASE_SERVICE_ACCOUNT` (storage).
2. `COMPLAINT_TRIAGE_REF_SALT`: a random secret of at least 16 characters. In production and preview a missing or short value makes every signed-in route answer 503 `configuration_missing`. Changing it breaks the link between people and their existing complaints.
3. Staff: set `publicMetadata.complaintTriageRole` and `publicMetadata.jurisdiction` in Clerk.
4. Areas: the bundled areas are SYNTHETIC (`demo-north`, `demo-south`). A deployment passes its own table to `createComplaintTriageHandler({ areas })`, checked by the municipal body, with `routingJurisdiction` naming the jurisdiction whose department rules apply. Until then the page marks every routing rule "Not verified for this area".
5. Deploy the rules and indexes (`firebase deploy --only firestore:rules,firestore:indexes`).
6. Schedule `POST /api/complaint-triage/retention/run` with a supervisor account, or run it from the page.

## Accessibility and languages

Labelled controls, fieldsets with legends, an error summary that links to each field, `aria-invalid` and `aria-describedby` on fields, `role="status"` and `role="alert"` messages, focus moved to an opened complaint, `lang` on the page and on notifications shown in another language, `dir="auto"` on complaint text, 44 px targets and a layout that works on small screens. Interface text is in English, Hindi, Bengali and Tamil; the staff dashboard is in English and Hindi with English fallback. The translations have not been reviewed by native speakers. Notifications are in-app only, shown in the language the citizen chose on the form; no SMS or e-mail is sent.

## Tests

- `src/services/complaintTriageWorkflowService.test.js`: workflow rules on the memory store.
- `src/services/complaintTriagePrivacy.test.js`: redaction rules and their known limits.
- `tests/complaint-triage-store.test.js`: memory and Firestore stores (fake Admin SDK), index coverage, store selection.
- `tests/complaint-triage-api.test.js`: Clerk roles (mocked), salt and storage fail-closed, limits, a full complaint over HTTP, dispatcher route and forged Origin.
- `src/pages/ComplaintTriageWorkspace.test.jsx`: the page in demo and live mode.
- `firebase/emulator/firestore-rules.test.mjs`: the collections are closed to clients (needs the emulator).

All test data is SYNTHETIC. The tests check the workflow; they are not evidence of classification accuracy in Hindi, Bengali, Tamil or any real complaint set.

## Limits

- No trained model is included or added. Suggestions are English phrase matches with uncalibrated scores; most non-English complaints get no suggestion.
- The suggestion-quality summary (override rate, drift) is computed from the latest 100 reviewed complaints of an area and is for monitoring only.
- Areas, wards, departments and the routing-rule mapping for the demo are synthetic. Department ids are the core's placeholders.
- Retention periods, appeal times, emergency keywords and reason codes are placeholders that need legal, departmental and native-speaker review.
- In-memory rate limits are per server instance.
