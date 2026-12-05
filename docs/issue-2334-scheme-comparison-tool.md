# Scheme-comparison tool: scholarships, fee waivers, fellowships and loan subsidies (#2334)

## What it is
A pure, dependency-free service that compares financial-aid schemes without conflating their types, and decides whether each fact may be shown as current. It holds no scheme facts of its own: records are data with a source URL, publication date and last-verified date.

Code: `src/services/issue2334SchemeComparisonService.js`. Data: `src/data/issue2334SchemeComparisonData.js`. Tests: `src/services/issue2334SchemeComparisonService.test.js` (run `npx vitest run src/services/issue2334SchemeComparisonService.test.js`).

This change is the engine, its tests and one sourced record. It does not add a page, so the mobile-first, accessibility, multilingual and printable-page parts of the issue are not done; `printableComparison` gives a plain-text output a UI can reuse. The research and coverage part (authorities, eligibility, journeys, deadlines, helplines for each scheme) is content work and is not included.

## Instrument types
`scholarship`, `fee_reimbursement`, `fee_waiver`, `stipend`, `fellowship`, `loan_interest_subsidy`, `loan_guarantee`, `other_assistance`. Each is listed separately in the comparison.

A scheme is called a cash scholarship only when `canCallCashScholarship` is true: type `scholarship`, `cashPayment: "yes"`, and `instrumentBasis` with a quoted official rule and an official https URL. A record that claims `cashPayment: "yes"` without that is `invalid`. A scholarship without it is labelled "payment form not confirmed in an official rule".

`classifyDirectoryRecord` reads the benefit fields in `src/data/scholarshipDirectoryData.js` and returns hints for an editor (for example, a name that says "Scholarship" while the benefits are fee reimbursement and an allowance is flagged). It never confirms cash payment, because the directory does not quote the official rule.

## When a scheme may show as current
`evaluateScheme(scheme, now)` returns one status, in this order: `invalid` (missing id, name, source, owner, type or last-verified date, non-https source, bad or future dates, a cash claim with no official rule), `unofficial_source` (host not `gov.in`, `nic.in`, `ac.in` or `edu.in`, or a look-alike), `unverified` (no reviewer approved it), `stale` (verified more than 90 days ago, adjustable), `current`. Only `current` is shown. Others go to `withheld` with reasons. A missing publication date is allowed but reported as "not stated by the source", never guessed.

## Cycles and deadlines
`evaluateCycle` models the states `not_announced`, `open`, `defect_pending`, `institute_verification_pending`, `selected`, `sanctioned`, `payment_pending`, `closed`, `grievance`. A deadline is shown only with an official notice URL, a notice publication date, approval and a last-verified date within 30 days. The deadline day is valid to 23:59:59.999 IST and the cycle is closed from the next day (open and defect-pending only). Extensions are never assumed: one counts only with its own official notice URL and date. `pickCycle` selects by academic year and by `fresh` or `renewal` track.

## Privacy and safe fallback
`guidedFilters` accepts only `goal`, `studyLevel`, `academicYear` and `track`. Any other key (for example Aadhaar, bank, OTP, password, caste, religion, disability) is refused, as is text that looks like one of those. Nothing is stored or sent. `PORTAL_FALLBACK` gives portal-down guidance with no invented phone number or address.

## Reviewed changes and audit trail
`applyReviewedChange` needs a proposer and a different reviewer, allowed fields only and a reason. It increases `version`, stores each field's before and after in the record history, and writes a hash-chained audit entry. `verifyAuditLog` reports the first broken entry. The hash is an integrity check against accidents, not a cryptographic guarantee.

## Source records included (read on 2026-12-05)
Eleven records in `src/data/issue2334SchemeComparisonData.js`, all `pending_review`, so none is shown as current until a second person approves it. Each has source URL, last-verified date (2026-12-05) and a publication date, which is `null` because none of the pages shows one.

- NSP all-scholarships listing (https://scholarships.gov.in/All-Scholarships): PM-USP CSSS, National Means Cum Merit Scholarship, PM YASASVI (College) as scholarships; ICAR JRF/SRF and National Renewable Energy Fellowship Scheme as fellowships; ISI-Kolkata Stipend Scheme as a stipend; Free Coaching for SCs/OBCs and the Beedi/Cine/IOMC/LSDM wards' financial assistance as other assistance. Only the ministry, the scheme name and the portal's own "Merit Based" or "Welfare Based" label are recorded. The listing gives no amount, form of payment or eligibility, so none is stated.
- UGC-NET (https://ugcnet.nta.ac.in): JRF is awarded on aggregate Paper-I and Paper-II performance; qualifying only for Assistant Professorship does not make a candidate eligible for JRF. Notices on the page carry no dates.
- INSPIRE-SHE (https://online-inspire.gov.in): managed by the Department of Science & Technology; amount and payment terms not stated on the home page. Its call for applications is labelled "2025" but shows 2026 dates, so no cycle is recorded.
- PM-Vidyalaxmi (https://pmvidyalaxmi.co.in): loan guarantee and interest subvention wording from the home page; host is `co.in`, so it reports `unofficial_source` until the official link is confirmed from a gov.in page.

Conflict found: for PM-USP CSSS the NSP home page gives a fresh-application student last date of 30-11-2026 while the listing page shows standard dates ending 31-12-2026. No deadline is recorded for it.

Not recorded because no official page could be read: the Central Sector Interest Subsidy Scheme (the Ministry of Education page returned 403; only commercial guides came up, and they disagreed on the income cap), UGC fellowship amounts, AICTE scheme details (page unreachable). No scheme records for these were added.

## Maintainer instructions for updating a source
1. Open the official page, copy the exact wording that defines the instrument, and set `instrumentType`, `cashPayment` and `instrumentBasis` from it. Use `not_stated` if the page does not say.
2. Set `sourceUrl`, `publishedOn` (null if the page shows none) and `lastVerifiedOn` (the day you read it).
3. For each academic year, add a cycle with the notice URL and its publication date. Leave `deadline` null if the notice has none.
4. Submit through `applyReviewedChange`; a different person approves it.
5. Re-verify before the 30-day (cycles) or 90-day (rules) limit, or the record goes stale on its own.

## Test data
Fixtures in the test file are marked `TEST DATA`, use placeholder years `2098-99` and `2099-00` (two cycles) and the placeholder host `example.gov.in`. They are not real schemes, dates, amounts or contacts.

## Not covered
Persistence, a UI, accessibility checks, translations, real scheme content for the many schemes, duplicate-profile handling beyond duplicate record ids, a missing-document checker, and a correction-window model beyond the `defect_pending` state.
