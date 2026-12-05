# Verified scholarship opportunity alerts: consent, expiry and anti-fraud controls (#2356)

## What it is
A pure, dependency-free service that decides whether a scholarship or opportunity alert may be shown to a student as current. It holds **no scheme facts**: every alert is data entered by an editor and approved by a second person. The service only checks that data and keeps the record of who changed what.

Code: `src/services/issue2356ScholarshipAlertService.js`. Tests: `src/services/issue2356ScholarshipAlertService.test.js` (run `npm test -- --run src/services/issue2356ScholarshipAlertService.test.js`).

This change is the engine and its tests. It does not add a page, so the mobile, screen-reader, keyboard and low-bandwidth UI parts of the issue are not done here; `printableAlerts` gives a plain-text output a UI or print view can reuse. The research and coverage part of the issue (programme owners, eligibility, journeys, FAQs) is content work and is not included.

## Alert record (schema version 1)
`id`, `title`, `summary`, `kind` (scholarship, fellowship, internship, apprenticeship, coaching, skill-training, fee-concession, stipend), `programmeOwner`, `sourceUrl`, `academicYear`, `publishedOn`, `lastVerifiedOn`, `expiresOn`, optional `eligibilityNote` and `applyUrl`, plus `reviewStatus`, `version` and `history` (written only by the workflow, never by the editor). Dates are calendar days `YYYY-MM-DD` in India Standard Time (`Asia/Kolkata`).

## When an alert may show as current
`evaluateAlert(alert, now)` returns one status, in this order:

| Status | Meaning |
| --- | --- |
| `invalid` | missing or non-https source, missing owner or academic year, missing or malformed published, verified or expiry date, a future published/verified date, or dates out of order. A missing expiry is never read as open-ended. |
| `blocked` | any high-severity fraud flag (see below) |
| `unverified` | no reviewer has approved it |
| `expired` | the expiry day has passed. The expiry day itself is valid to 23:59:59.999 IST |
| `stale` | last verified more than 30 days ago (`maxVerificationAgeDays`, adjustable) |
| `closing_soon` | still valid, 7 days or fewer to expiry (`closingSoonDays`, adjustable) |
| `current` | none of the above |

Only `current` and `closing_soon` set `showAsCurrent`. `listAlerts` returns `current`, `history` (expired or stale) and `withheld` (invalid, blocked, unverified), each with reasons, and can filter by `kind` and `academicYear` so cycles stay separate.

## Anti-fraud rules
`assessFraudRisk` is deterministic keyword and link checking. It never proves an alert is genuine; no flags only means no rule fired.

- High: `fee_demanded`, `sensitive_info_request` (OTP, password, Aadhaar, bank details), `guaranteed_award`, `non_official_domain`, `shortened_or_ip_link`, `invalid_link`.
- Medium: `too_good_to_be_true`, `urgency_pressure`, `informal_channel` (WhatsApp, Telegram, UPI), `insecure_link`.

Official domains default to `gov.in`, `nic.in`, `ac.in`, `edu.in` (exact host or a subdomain; `fakegov.in` and `gov.in.evil.com` do not pass) and can be overridden with `officialDomains`. A genuine warning such as "never share your OTP" also trips `sensitive_info_request`; the editor should word official text so it does not, or a reviewer should handle it by hand. This is a deliberate conservative choice.

## Consent and privacy
- `createConsentState`, `grantConsent` (needs `explicit: true` and known topics), `revokeConsent`. The state is a plain object the caller keeps on the device; the service sends nothing anywhere.
- Revoking clears topics and all saved student profiles, and `dueNotifications` then returns nothing.
- `addStudentProfile` keeps separate profiles (for example one per child) with only `label`, `studyLevel`, `stateOrUt`, `language`. Any other field is refused, labels that match an existing one after trimming and case-folding are refused as duplicates, and values that look like Aadhaar, phone, e-mail, OTP/password, account number or IFSC are refused. The same check runs on editorial text. No identifiers, credentials or documents are accepted.

## Human-reviewed change workflow and audit log
- `proposeChange` (`create` or `update`, allowed fields only, reason required) changes nothing by itself.
- `reviewChange` needs a different person from the proposer, a note and `approve` or `reject`. Approval applies the change, increases `version`, and stores each field's before and after in the alert's `history`.
- When an approved update changes `expiresOn` or `eligibilityNote`, a notification is queued. `dueNotifications(store, consent, now)` releases it only with consent, only for chosen topics, and only while that alert version is still current, so nobody is told about a deadline that has since passed or an alert that has since been blocked.
- Every proposal and decision goes in `auditLog` with a sequence number and a hash chained to the previous entry. `verifyAuditLog` reports the first broken entry if one is edited or removed. The hash is a plain integrity check for accidents and casual edits, not a cryptographic guarantee; a real deployment should keep the log in append-only storage.

## Test data
All fixtures in the test file are marked `TEST DATA` and use the placeholder year `2099-00` and the placeholder host `example.gov.in`. They are not real schemes, dates, amounts or contacts.

## Not covered
Persistence, a UI, accessibility checks of controls, translations and real alert content are not part of this change.
