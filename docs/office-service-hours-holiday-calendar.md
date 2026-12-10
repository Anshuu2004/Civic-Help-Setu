# Municipal office service hours and holiday calendar (#2843)

Route: `/office-service-hours`. API: `/api/office-service-hours`.

Citizens can check whether an office and each of its counters is open at a chosen date and time,
see weekly closures and holidays, read the official source and the last-verified date, and report
a wrong entry. Administrators maintain the records and review those reports.

This is separate from the personal closure notes page at `/office-closure-calendar`, which only
stores closures a visitor types in on their own device.

## Setup

No new dependency or environment variable is needed.

- Front end: open `/office-service-hours`. Records are kept in `localStorage` under
  `civicbridge_office_service_hours_v1`. If nothing is saved, two clearly synthetic sample offices
  are shown (source kind `synthetic_fixture`). They are not official data.
- API: the handler is registered in `api/[...path].js`. The store is in memory
  (`api/_lib/officeServiceHoursStore.js`) and resets when the serverless instance restarts. To
  persist records, implement the same four methods (`getState`, `setState`, `appendAuditLog`,
  `listAuditLog`) on a database-backed store.
- Administrator edits use the existing Clerk `publicMetadata.role = "admin"` check. An optional
  `publicMetadata.jurisdiction` limits an operator to one jurisdiction (`*` or missing means all).

In this build the page edits the on-device copy; the API is the shared, authenticated path. The
page is not yet connected to the API, so edits made on the page are not sent to the server.

## Data fields

| Field | Meaning |
| --- | --- |
| `name`, `jurisdiction` | Office name (3 to 80 characters) and city or district. Together they form the unique id. |
| `weeklyHours` | For `mon` to `sun`: `{ open, close }` as `HH:MM`, or `null` for a weekly closure. |
| `nthClosures` | Extra closures such as `{ day: "sat", nth: [2, 4] }` for the 2nd and 4th Saturday. |
| `counters[]` | `name`, `open`, `close`, `available` (false when the service is suspended). Up to 12. |
| `holidays[]` | `date` (`YYYY-MM-DD`), `label`, `scope` (`national`, `state` or `local`). Up to 60. One per date. |
| `source` | `name`, `kind` (`official_notice`, `official_website`, `gazette`, `synthetic_fixture`) and optional http(s) `url`. Required. |
| `lastVerifiedAt` | ISO timestamp of the last check against the source. Required, never in the future. Older than 90 days is shown as stale. |
| `history[]` | Newest first, at most 100: time, actor id, action, changed fields and a summary. Created and extended by the service, never typed in. |

All times are the office's local time. A date with no entry is not proof the office is open.

## Validation and errors

Input is checked before saving and every problem is returned together. Examples: closing time not
after opening time, an impossible date such as 31 February, a duplicate counter name, a duplicate
holiday date, a missing source, a source link that is not http or https, and email addresses or
long phone-like numbers in free text. Text is reduced to plain text and markup characters are removed.

API status codes: `400` invalid input, `401` not signed in, `403` wrong role or jurisdiction,
`404` not found, `409` duplicate, no change or already resolved, `429` rate limit or full queue,
`503` store unavailable. The page shows loading failures with a retry button, an empty state,
and the specific validation message next to the action.

## Moderation process

1. Anyone signed in can send a correction for an office (what is wrong, plus a 10 to 240 character
   description). An identical pending report is rejected as a duplicate. The published record does
   not change.
2. An administrator opens the pending list, checks the official source, then accepts or rejects.
   The decision, the administrator id and time are written to the office history.
3. If accepted, the administrator edits the record, giving the source and a change note. Saving
   marks the record as verified now and appends a history entry listing exactly which fields
   changed.
4. Citizens and the public API only receive the public projection: history shows time, action,
   changed fields and summary, without actor ids or reporter ids.

Only administrators can create, update, add or remove holidays and resolve corrections. Both the
service functions and the API reject other roles, and an operator limited to one jurisdiction
cannot edit another.

## Tests

```bash
npx vitest run src/services/officeServiceHoursService.test.js
npx vitest run tests/office-service-hours.test.js
npx vitest run src/pages/OfficeServiceHoursWorkspace.test.jsx
```
