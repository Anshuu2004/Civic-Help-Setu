# Government-form OCR review, submission and staff workflow (#2755)

Builds on the review core merged in PR #2888 (`src/services/formOcrCorrectionService.js`, documented in [form-ocr-correction-workflow.md](form-ocr-correction-workflow.md)). The core is reused, not recreated. This change adds the parts the maintainer listed on #2755: the integration with the app's government-form workflows, a citizen review page, the manual-entry fallback, an authenticated API with secure submission handling, the hand-off of corrected values to the matching existing service, a staff interface, multilingual and accessible labels, tests, documentation, privacy safeguards and retention enforcement.

**Not part of this change, and not claimed:** an OCR engine, image preprocessing, document or image upload, and any measurement of real OCR accuracy. OCR results arrive as structured text (a JSON file produced by any OCR engine, or the synthetic sample), or the applicant types the form. No ML model, computer-vision or image library was added. The identity-number check is a format and checksum check only, never proof of identity.

## Pages and routes

| Route | What |
| --- | --- |
| `/form-ocr-review`, `/government-form-review` | The workspace. `?form=certificate-application` or `?form=civil-record-correction` preselects a form. |
| `/certificate-readiness`, `/birth-death-correction` | Existing pages; their headers now link to the review page with the matching form. |

No navbar link was added (same as the other workspace pages).

The page has five tabs, shown according to the server-side role: **Review a form**, **My submissions**, **Staff queue**, **Audit and analytics**, **Check a receipt**. When Clerk is not configured, or when the visitor chooses it, the page runs a **demo** in the browser tab with synthetic data and a demo-user selector (applicant, help-desk assistant, officer, auditor). Demo users are labels, not accounts; nothing is sent or saved in demo mode.

## Forms and hand-off to existing services

`src/data/formOcrGovernmentForms.js` defines two intake forms written for this app (they are not copies of official forms). Each field uses the core's schema format; option codes are the ids the receiving services already use, so the hand-off maps values without guessing.

| Form | Receives the corrected values | Hand-off (`src/services/formOcrWorkflowHandoff.js`) |
| --- | --- | --- |
| `certificate-application` (income, domicile, caste, residence) | Certificate readiness checker (#1400, `certificateReadinessService.js`) | `evaluateCertificateReadiness` with the type, state and circumstances (rented home, minor from the date of birth). The summary keeps the rule id, document list, source link and whether the rule is verified. |
| `civil-record-correction` (birth or death record) | Record correction case builder (#1404, `birthDeathCorrectionCaseService.js`) | `buildCorrectionCasePacket` with record type, category, registrar, the delay from the two dates and the **masked** registration number. Text that the case builder refuses (identity numbers and similar) sends the case to staff instead. The printable draft is sealed with the values. |

The hand-off never throws for bad values: it returns `status: 'prepared'` or `status: 'needs_staff'` with a code (`certificate_type_missing`, `record_type_missing`, `correction_category_missing`, `correction_text_too_short`, `correction_text_has_identity_data`, `workflow_not_connected`). In live mode the applicant can also add the reference number to the existing application tracker on their device (opt-in, no form values).

## Data flow

```
OCR result JSON (any engine) | synthetic sample | nothing (manual entry)
  -> browser: parseOcrResultText        refuses images, data URLs, non-structured or oversized files -> manual fallback
  -> browser: core review session       bands, checks, confirm / correct / keep, readiness (30-minute limit, memory only)
  -> POST /api/form-ocr-review/submissions   values + acknowledgements + value-free OCR analytics
  -> server: validateSubmissionBody     strict key whitelist, known form and version, lengths
  -> server: replayReview               the core's manual session again: same normalisation and checks; 422 not_ready if a field or issue was skipped
  -> server: buildWorkflowHandoff       existing service, in process
  -> server: seal values (AES-256-GCM, submission id as additional data), mask identity and registration numbers
  -> Firestore formOcrSubmissions       + hash-chained value-free audit entry, in one transaction
```

The server never trusts the browser's readiness: it rebuilds the form through the core and refuses a submission where a required field or a format issue was not decided by the applicant.

## API

`api/_lib/handlers/form-ocr-review.js`, routed by `api/[...path].js` (which applies the CSRF, Origin and CORS policy to mutations). Bearer token: Clerk session token.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/form-ocr-review` | public | health, forms, languages, statuses, retention days, storage availability; no records |
| `GET /me` | signed in | role, area, permissions, retention, storage mode |
| `POST /submissions` | signed in; `assisted` needs assistant or officer | submit a reviewed form (idempotent per `clientSubmissionId`) |
| `GET /submissions`, `GET /submissions/:id` | owner | own submissions, no values |
| `GET /submissions/:id/values` | owner | own values (audited) |
| `POST /submissions/:id/resubmit` | owner, status `action_required` | corrected form after staff asked for it |
| `POST /submissions/:id/delete` | owner | delete now |
| `GET /queue`, `GET /queue/:id` | assistant, officer, auditor in the area | queue and details, no values |
| `GET /queue/:id/values` | officer in the area | values (audited) |
| `POST /queue/:id/status` | officer in the area | `in_review`, `action_required` (reason code + field keys), `completed` (erases values) |
| `POST /receipt/status`, `POST /receipt/delete` | receipt holder | status or deletion of a help-desk submission |
| `GET /analytics` | officer, auditor | counts, hand-off results, correction rates (groups under 5 hidden) |
| `GET /audit-log` | auditor | latest audit entries and the hash-chain check |
| `POST /retention/purge` | officer, auditor | delete expired submissions now |

Errors are codes only (`authentication_required`, `forbidden`, `wrong_jurisdiction`, `not_found`, `bad_state`, `not_ready`, `values_erased`, `values_unreadable`, `invalid_submission`, `rate_limited`, `storage_unavailable`, `secret_not_configured`, ...); messages name field keys and rules, never a submitted value. Rate limits per instance: 60 requests a minute per address, 10 receipt look-ups a minute per address, 20 submissions an hour per account. Bodies over 20 000 characters are refused.

## Roles and areas

Roles come only from Clerk `publicMetadata` (which only the backend can change): `formReviewRole` is `assistant`, `officer` or `auditor`; `jurisdiction` is a state code such as `IN-DL`, or `*`. An app administrator without `formReviewRole` acts as officer for all areas. Everyone else who signs in is an applicant.

| Role | Can |
| --- | --- |
| applicant | submit, see and delete own submissions, see own values, resubmit when asked |
| assistant (help desk) | the above, submit for an applicant who is present and consents (receipt code), see the queue of the area |
| officer | the above, see values (audited), change status, analytics, purge expired |
| auditor | own submissions, queue (all areas with `*`), audit log, analytics, purge expired; no values |

A submission's area is the form's state field when it is one of the known codes, otherwise `unassigned` (visible to `*` staff only). For an applicant, someone else's submission looks the same as a missing one; staff outside the area get `wrong_jurisdiction`.

## Statuses

`submitted` -> `in_review` | `action_required` | `completed`; `in_review` -> `action_required` | `completed`; `action_required` -> `in_review` | `completed`, or back to `submitted` when the applicant resubmits. A correction request carries a reason code (`value_unclear`, `does_not_match_document`, `missing_information`, `visit_office`) and field keys, never free text. On resubmission the previous values are the starting point; the fields staff named start in the low band and need a fresh decision, and masked numbers must be typed again.

## Storage

| Collection | Contents | Rules |
| --- | --- | --- |
| `formOcrSubmissions/{id}` | ids, form id and version, workflow, area, status, revision, mode, OCR engine name and version, language, owner reference (keyed hash of the Clerk user id), receipt hash, field summary (keys, filled, issue codes), cross-field notes, hand-off summary, value-free OCR analytics, history, timestamps, `expiresAt` (TTL), `sealed` values | server only |
| `formOcrReviewAudit/{seq}` | hash-chained, value-free entries | server only |
| `formOcrReviewMeta/auditHead` | latest audit sequence and hash | server only |

Composite indexes (in `firebase/firestore.indexes.json`): owner + submitted time; area + updated time; area + status + updated time; status + updated time. A TTL field override is declared on `formOcrSubmissions.expiresAt`. Without Firestore in production or preview, the API answers `503 storage_unavailable`; in development it uses an in-memory store (lost on restart; the page says so).

## Encryption and secrets

`FORM_OCR_REVIEW_SECRET` (at least 32 characters) is the key material (separate encryption and hashing keys are derived from it with HMAC-SHA-256) for: AES-256-GCM sealing of values (fresh IV per seal, the submission id as additional authenticated data, so a sealed blob cannot be moved to another record), the owner reference, the submission id, and the receipt-code hash (HMAC-SHA-256). Production and preview **fail closed**: without the secret, or with a shorter one, every endpoint except the public health check answers `503 secret_not_configured`. Development and tests use an ephemeral per-process secret. Changing the secret makes stored values unreadable (`values_unreadable`); there is no key rotation yet.

Identity numbers (12-digit type) and fields marked `retain: 'last4'` (the record's registration number) are stored as their last four characters only. Receipt codes are 12 characters from an alphabet without look-alikes, shown once, and stored only as an HMAC.

## Retention and deletion

- `FORM_OCR_RETENTION_DAYS` (1-90, default 30) after the last submit or resubmit.
- Enforced on every read (an expired record is deleted and reported as not found), on list requests (a small sweep), by the purge endpoint, and by the Firestore TTL policy once enabled.
- Completing a submission erases its sealed values at once.
- Applicants delete their own submissions at any time; receipt holders delete help-desk submissions.
- The audit log keeps no values and is not deleted with a submission.
- The browser keeps nothing: the review session is in memory and wiped after submit, on cancel, on expiry (30 minutes) and when the page is left.

See also [DATA_RETENTION.md](DATA_RETENTION.md).

## Privacy safeguards

- No image, scan or document is accepted anywhere; OCR files with image data are refused, and the core rejects raw media in values.
- No extracted value is logged: the handler does not log, the audit whitelist accepts only codes, counts, keys and pseudonymous references, and error messages name keys only.
- Every value stays reviewable and correctable by the applicant: each field needs a decision, format issues need an explicit "keep this value", and the server re-checks this.
- Format and checksum checks are labelled as such in every language and are never used as identity verification.
- Staff see values only as officers, one submission at a time, and each view is audited. Analytics hide groups of fewer than five forms.
- Help-desk submissions need two explicit confirmations: the applicant is present and consents.

## Accessibility and languages

- Interface text in English, Hindi, Bengali and Tamil (`src/data/formOcrReviewStrings.js`), with English fallback; form labels and help in the same languages. The Hindi, Bengali and Tamil text has **not** been reviewed by native speakers yet. Document lists and evidence checklists come from the existing services in English.
- Each field is a `fieldset` with a `legend`; band and status are written out in words (colour and border style only repeat them); inputs have visible labels and `aria-describedby` pointing to the value, help and issues; `aria-invalid` marks open issues.
- A polite live region announces each action with the core's `announce()` sentence in the chosen language (the field label stays in the language the review started in).
- Keyboard: tabs follow the ARIA tabs pattern (arrow keys, Home, End); focus moves to each new step's heading and stays in a field when the control used disappears; "still needs a decision" links move focus to the field.
- Responsive grid down to small screens; forced-colours and print styles.

## Setup

1. Set `FORM_OCR_REVIEW_SECRET` (32+ random characters) and optionally `FORM_OCR_RETENTION_DAYS` in the deployment (see `.env.example`).
2. Firebase Admin credentials as for the other server collections; deploy `firebase/firestore.rules` and `firebase/firestore.indexes.json`; enable the TTL policy on `formOcrSubmissions.expiresAt`.
3. Give staff `publicMetadata.formReviewRole` and `publicMetadata.jurisdiction` in Clerk.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Values read from the database | AES-256-GCM sealed; numbers masked; server-only rules |
| Sealed values copied to another record | submission id as additional authenticated data |
| Client skips review | server replays the core and returns 422 `not_ready` |
| Forged role or area | from Clerk public metadata only; checked on every staff action |
| Cross-area access | area check on every queue item, value view and status change (`403 wrong_jurisdiction`) |
| Receipt guessing | 12 characters (31^12), HMAC-stored, 10 look-ups a minute per address |
| Duplicate submissions on retry | idempotent submission id from account and client id |
| CSRF | mutations only through the dispatcher's CSRF, Origin and CORS policy |
| Audit tampering | SHA-256 hash chain with canonical JSON; head kept in a meta document (anchor it externally for stronger guarantees) |
| Image or document smuggled in | refused in the browser and by the core; file input accepts JSON only |
| Missing secret in production | fail closed (503) |

## Limits

- No OCR engine, no image preprocessing, no upload; real OCR accuracy has not been measured. Band thresholds are the core's placeholders.
- Rate limits are per server instance.
- The Firestore store is tested against a fake in the unit tests, not the emulator; indexes and the TTL policy are declared but not deployed by this change.
- No key rotation for `FORM_OCR_REVIEW_SECRET`.
- Server-side submissions are not removed by the browser's **Clear my data** screen.
- Two forms only; more forms need a schema entry and, for a new service, a hand-off adapter.

## Tests

| File | Covers |
| --- | --- |
| `src/services/formOcrCorrectionService.test.js` | the core from #2888, unchanged |
| `src/services/formOcrReviewWorkflow.test.js` | validation, replay, hand-off, masking, roles, areas, statuses, receipts, retention, audit chain |
| `src/services/formOcrReviewSession.test.js` | OCR file parsing, body building, prefill, strings, HTTP and demo clients |
| `api/_lib/formOcrReviewStore.test.js` | store contract on memory and a Firestore fake, TTL field, index coverage |
| `tests/form-ocr-review-api.test.js` | API auth, fail-closed secret, encryption at rest, tampering, not-ready, receipts, retention, rate limits, storage outage, dispatcher routing and CSRF |
| `src/pages/FormOcrReviewWorkspace.test.jsx` | review page, bands in words, corrections, acknowledgements, fallback, staff, receipts, languages, accessibility, live-mode headers |

All test data is synthetic.

## Rollback

Remove the two routes and the dispatcher entry. Stored submissions expire through their TTL, or can be purged; nothing else depends on the collections.
