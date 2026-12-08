# Family student support dashboard (#2355)

## What it is
A device-local tracker for a family with several students and several schemes, in `src/services/issue2355FamilyStudentDashboardService.js`. Each tracked scheme belongs to exactly one student, so one student's progress, deadlines and notes are never mixed with a sibling's. The same scheme can be tracked for two students; those are two separate items.

It does not decide eligibility, apply for anyone, or send data anywhere. `DISCLAIMER` is part of every overview and printout.

## Data model (version 1)
```
{ version, createdOn, nextId,
  students: [{ id, nickname, birthYear|null, level|null }],
  items:    [{ id, studentId, schemeId, academicYear, stage, note, deadline|null, updatedOn }],
  history:  [{ at, actor, action, ... }],          // audit log, append only
  pendingChanges: [{ id, itemId, proposed, status, ... }] }   // human review queue
```
- `stage` is self-reported: discovered, preparing, applied, verification, outcome_known, renewal_due, closed.
- `deadline` is `{ date, noticeUrl, noticePublishedOn }`. Without an official https gov.in or nic.in notice and its publication date, the notice fields are dropped and the date is shown as **unverified**. With no deadline it is **not announced**.
- `migrateDashboard` upgrades saved data (version 0 used `children` and `schemes`), refuses a newer version, malformed data, orphaned items, duplicate ids and anything sensitive. `loadDashboard` never throws: unreadable storage gives a fresh dashboard and says why.

## Where scheme facts come from
Only from `src/data/scholarshipDirectoryData.js`: scheme name, owner, official source URL and its verification date (`SCHEME_REGISTRY`). This change adds no scheme rules, amounts, eligibility or deadlines of its own. A scheme not in that list cannot be tracked. Those directory entries carry a `verificationDate` from early 2026; they are shown as stale once older than `MAX_SOURCE_AGE_DAYS` (180), and a maintainer should re-verify them.

## Freshness and expiry
`itemCurrency` returns `current` only for a source that is present, official and not older than 180 days, plus a notice-backed deadline that has not passed. Otherwise: `missing_source`, `expired`, `stale_source` or `unverified_deadline`. Nothing but `current` has `isCurrent: true`.

Deadline days are India time (Asia/Kolkata). A deadline stays open to the end of that day (`due_today`), is `closing_soon` at 14 days or fewer, and `expired` from the next day.

## Privacy
No Aadhaar, bank, PAN, password, OTP, certificate or document-scan data is accepted. `findSensitive` rejects such field names at any depth and identifier-like values (12-digit numbers, IFSC-like codes, long digit strings, PAN-like codes) in free text, on every write and on save/load. A birth year, not a date of birth, is the only personal detail besides a nickname and a level label.

## Human-reviewed changes and audit
`proposeDeadlineChange` changes nothing and needs an official notice. `reviewDeadlineChange` needs a named reviewer; approving applies the deadline and logs the old and new values. Every add, update, removal, proposal and review is appended to `history`.

## Outputs
`familyOverview` (one group per student, plus alerts for closing, expired and stale or missing sources), `studentView`, and `printableSummary` (plain text with sources and the disclaimer).

## Not covered
No page or UI: so no mobile-first interface, screen-reader or keyboard work, and no language-ready content, only the service, its tests and this note. No scheme eligibility rules, no benefit amounts, no multi-year official fixtures beyond the academic-year tests, no notification delivery.

## Verification
```bash
npx vitest run src/services/issue2355FamilyStudentDashboardService.test.js
npx eslint src/services/issue2355FamilyStudentDashboardService.js src/services/issue2355FamilyStudentDashboardService.test.js
```
