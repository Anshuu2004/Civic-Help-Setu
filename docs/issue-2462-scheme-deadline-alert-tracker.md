# Scheme deadline and registration-window tracker (#2462)

## What it is
A pure, dependency-free engine that decides whether a scheme's registration window may be shown as open, plus a small maker-checker workflow for changed deadlines. It holds no scheme facts of its own; records are data supplied by editors. Nothing is collected or sent anywhere, and notifications are queued records that are never delivered.

- Engine: `src/services/issue2462DeadlineTrackerService.js`
- Seed records: `src/data/issue2462DeadlineTrackerData.js`
- Tests: `src/services/issue2462DeadlineTrackerService.test.js` (`npx vitest run src/services/issue2462DeadlineTrackerService.test.js`)
- Reused from #2356 (imported, not copied): `parseDay`, `istDay`, `findSensitiveIdentifiers`, `assessFraudRisk`, the official-domain list and the freshness constants.

## Rules
- Days are `YYYY-MM-DD` in India Standard Time. A window runs from 00:00:00.000 IST on its start day to 23:59:59.999 IST on its end day.
- `open` / `closing_soon` need all of: a closing day, an https notice on an official domain (no look-alike, shortener or IP host), a notice with its own issue date, an approved review, and a verification no older than 30 days. `closing_soon` is 7 days or fewer.
- No dates at all: `not_announced`. Start day known, no end day: `end_not_announced` (never open). Start in the future: `upcoming`.
- A passed closing day is `closed` whatever else is true.
- Missing source, undated notice or unreviewed record: `unconfirmed`. Old verification: `stale`. Contradictory or malformed dates: `invalid`. Each result carries its reasons.
- A changed opening or closing day must come with `noticeUrl` and `noticeIssuedOn`. A different person must approve the change; the edited window then goes back to unconfirmed until a person who did not propose it approves it again (`approveWindow`).
- An approved deadline change creates a review item and a queued, undelivered notification, with `earlier: true` and high priority when the closing day moved earlier.
- Every step is written to a hash-chained audit log; `verifyTrackerAudit` detects edited, deleted or reordered entries. The hash is a plain integrity check, not a signature, so it does not stop someone who can rewrite the whole log.

## Seed records (read from official pages on 2026-12-07)
Six records from the NSP home page (scholarships.gov.in) and the ICSSR doctoral fellowship page: PM-USP CSSS fresh (opens 2026-06-01, closes 2026-11-30), PM-USP renewals (student 2026-10-31, institute 2026-11-15, L2 2026-11-30), PM YASASVI (no closing day) and ICSSR doctoral fellowship (no dates). The NSP home page shows no issue date for its announcements, so `noticeIssuedOn` is null; with today at 2026-12-07 the four dated windows are shown as closed and nothing is shown as open. All records are `pending_review`.

## Not done
No UI, no scheduled job to re-evaluate or re-verify, no delivery of notifications (queue only; consent and delivery logic from #2356 is not wired in), no multilingual text, no persistence (the store is an in-memory object), no signed audit log, no academic-year rollover logic, and only a handful of schemes are seeded. Extension orders are handled as a reviewed change to the closing day with its notice, not as a separate record type.
