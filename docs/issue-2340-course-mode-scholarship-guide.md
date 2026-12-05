# Scholarship guide for integrated, diploma and lateral-entry courses (#2340)

## What it is
A pure, dependency-free service that decides whether a statement about scholarships for integrated, diploma or lateral-entry students may be shown as current. Every statement is a coverage record with field-level provenance. The researched records (what official scheme documents say about diploma, integrated and lateral-entry students) live in `src/data/courseModeScholarshipRules.js`; the service holds no rules of its own.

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

## Researched rules (`src/data/courseModeScholarshipRules.js`)
31 records over 9 schemes, read from the official PDFs on 2026-12-05: AICTE Pragati, Saksham and Swanath, PMSS (Ministry of Home Affairs), Post Matric Scholarship for SCs, the Disability post-matric scheme, PM-USP CSSS, INSPIRE-SHE and Merit-cum-Means (minorities). 18 records state a rule and 13 say that the document was read and does **not** address that course mode (`ruleStatus: 'not-stated'`); nothing is inferred from another scheme.

Each record carries the exact document URL, `documentTitle`, `clause` (clause, question or appendix plus PDF page), the document's own academic year, `publishedOn` with a `publishedOnBasis`, `lastVerifiedOn`, a short verbatim `quote` for stated rules, and `limitations`. `publishedOnBasis` is `printed` (day printed on the document), `printed-month-only` (only "July 2021" style; the 1st is a placeholder) or `not-printed` (no date on the document; `publishedOn` is omitted and the record relies on the academic year the document prints). A missing date is accepted only with that explicit basis.

`buildResearchedGuide(answers, now)` returns `shown` (current, rule stated), `notStated` (current, document silent), `history` (stale after 90 days), `withheld` and, when nothing is stated, `notAnnounced`.

Headline findings: Pragati and Saksham cover students admitted to the second year through lateral entry (Degree: 3 years, Diploma: 2 years); Swanath cuts the duration for students already in year 2 or 3 of a diploma; PM-USP CSSS excludes diploma students and pays the 4th and 5th year of five-year or integrated courses; PMSS accepts lateral entrants after a diploma and funds integrated ME/M.Tech/M.Pharma for three or four years; INSPIRE-SHE funds Integrated M.Sc./M.S. continuously for up to five years.

## Repo data
`recordsFromDirectory` restates `src/data/scholarshipDirectoryData.js`: a scheme that lists a Diploma or `Int.` course gets a `repo-recorded` record using the directory's `verificationDate` and `guidelineSourceUrl`. These directory-derived records were **not** re-verified against the official pages; the researched records above are. The directory has no publication date or academic year, so such records stay withheld until an editor supplies them from the official notice. Entry-year and continuation rules are explicitly "not recorded". No lateral-entry record is generated because the directory holds none.

## Update workflow
An editor adds or edits a record from an official notice, setting `publishedOn`, `lastVerifiedOn` and `sourceUrl`; `diffRecords(before, after)` lists field and provenance changes for the reviewer, who approves before it is published. A reviewer approval and hash-chained audit log like the one in #2356 is not duplicated here.

## Test data
Fixtures are marked `TEST DATA` with year `2099-00` and placeholder host `example.gov.in`.

## Not done
No UI (mobile, screen-reader, keyboard, low-bandwidth), no multilingual text, no persistence, alerts or review workflow, no document-readiness, rejection-cause or helpdesk content. Not covered by the research: state scholarship schemes (for example Karnataka SSP), PM YASASVI/OBC, ST post-matric, and the NSP page for any 2026-27 cycle notice other than the AICTE one of 19.06.2026.

## Not verified
- Whether the clauses are unchanged for 2026-27: the AICTE notification of 19.06.2026 points to the guidelines on its website, which are the June/July 2021 versions used here, but it does not restate the clauses. The SC post-matric guidelines print a scheme period ending 2025-26 and no extension was found.
- Five documents print no publication date (CSSS guideline, Pragati FAQ, PMSS 2022-23, INSPIRE-SHE, Merit-cum-Means); six print month and year only.
- Merit-cum-Means: the PDF read is the 2017-20 scheme text without its appendices; a newer notice was not located.
- Amounts are deliberately not recorded. Reading was of extracted PDF text; two tables (PMSS appendix, Pragati FAQ Q&A numbering) extract with interleaved columns, so only the headline rules are relied on.
