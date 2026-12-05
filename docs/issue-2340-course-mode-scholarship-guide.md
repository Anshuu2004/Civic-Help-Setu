# Scholarship guide for integrated, diploma and lateral-entry courses (#2340)

## What it is
A pure, dependency-free service that decides whether a statement about scholarships for integrated, diploma or lateral-entry students may be shown as current. It holds **no scheme rules of its own**. Every statement is a coverage record with field-level provenance.

Code: `src/services/issue2340CourseModeScholarshipGuide.js`. Tests: `src/services/issue2340CourseModeScholarshipGuide.test.js` (run `npx vitest run src/services/issue2340CourseModeScholarshipGuide.test.js`).

## Coverage record
`id`, `schemeId`, `schemeName`, `courseMode` (integrated, diploma, lateral_entry), `entryPoint` (first_year, lateral_second_year, later_year, any), `benefitKind` (scholarship, fellowship, fee-concession, coaching, stipend, reimbursement, loan-related; kept apart so a stipend or loan is never called a scholarship), `statement`, optional `continuationNote`, `academicYear`, `provenance { sourceUrl, publishedOn, lastVerifiedOn, status }`, `version`, `changeLog`. Dates are `YYYY-MM-DD` in India Standard Time.

## When a record shows as current (`evaluateRecord`)
- `invalid` (withheld): missing id, mode, benefit kind, statement, academic year, source, published or verified date; source not https on an official domain (`gov.in`, `nic.in`, `ac.in`, `edu.in`, exact or subdomain); future dates; verified before published; identifier-like text.
- `unverified`: provenance status is not `official-verified` or `repo-recorded`.
- `stale`: last verified more than 90 days ago (adjustable). The 90th day is still current.
- `current`: none of the above.

## Entry year and continuation
`resolveEntryYear` is arithmetic on the student's own numbers (duration, entry point, year of study): programme year, years remaining, and a stage hint (`fresh_application`, `entry_year_check_fresh_vs_renewal`, `continuation_check`). It never decides whether a scheme treats a lateral entrant as fresh or renewal, and `ruleStatus` always says to check the scheme guidelines. Lateral entry at year 1, year 0, or beyond the duration is rejected.

## Guide and safety
`buildGuide(records, answers, now)` accepts only `courseMode`, `entryPoint`, `durationYears`, `yearOfStudy`; any other key or identifier-like value is refused, and nothing is stored or sent. It returns `shown`, `history` (stale), `withheld`, and a `notAnnounced` entry when nothing current exists, so a gap is never filled by guesswork. `printableGuide` gives a plain-text checklist that labels stale and withheld items.

## Repo data
`recordsFromDirectory` restates `src/data/scholarshipDirectoryData.js`: a scheme that lists a Diploma or `Int.` course gets a `repo-recorded` record using the directory's `verificationDate` and `guidelineSourceUrl`. These were **not** re-verified against the official pages for this change. The directory has no publication date or academic year, so such records stay withheld until an editor supplies them from the official notice. Entry-year and continuation rules are explicitly "not recorded". No lateral-entry record is generated because the directory holds none.

## Update workflow
An editor adds or edits a record from an official notice, setting `publishedOn`, `lastVerifiedOn` and `sourceUrl`; `diffRecords(before, after)` lists field and provenance changes for the reviewer, who approves before it is published. A reviewer approval and hash-chained audit log like the one in #2356 is not duplicated here.

## Test data
Fixtures are marked `TEST DATA` with year `2099-00` and placeholder host `example.gov.in`.

## Not done
No UI (mobile, screen-reader, keyboard, low-bandwidth), no multilingual text, no real scheme research or official-source verification, no document-readiness, rejection-cause or helpdesk content, no persisted alerts or review workflow.
