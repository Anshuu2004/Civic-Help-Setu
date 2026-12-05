# PM-USP Central Sector Scheme of Scholarship for College and University Students, guide (#2315)

## What it is
PM-USP CSSS is the Department of Higher Education (Ministry of Education) central sector scholarship for meritorious students from low-income families who are above the 80th percentile in their Class XII stream and board. It is applied for on the National Scholarship Portal. The guide covers the conditions for a fresh application and for a renewal, the yearly rates by level and year of study, the documents, the limit on awards, the yearly cycle and the grievance route.

The code is in `src/services/issue2315PmUspCsssScholarshipService.js` (the scheme record and `guideCsss`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the other scholarship guide changes (#2307, #2308, #2309, #2313, #2314, #2315), so they can merge in any order.

## Where the facts come from
Every rule, document and source in the record points at a `https://scholarships.gov.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Rules and rates: the PM-USP CSSS guideline on the National Scholarship Portal (`CSSS_GUIDLINES_07022024_updated.pdf`), headed "Applicable for academic year 2022-23 onwards" (the file name carries 07-02-2024), read on 2026-12-05.
- Extra conditions and documents: the PM-USP CSSS FAQs for **2025-26** (`FAQ_DOHE_CSSS.pdf`), read on 2026-12-05. These add that a student who took a drop after Class XII is not eligible, that diploma students are not eligible, the duration of at most 5 years, and the document list. No 2026-27 FAQ was found, so the FAQ is a year old.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05 (scheme opens 2026-06-02; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India.
- No notice of the scheme being renamed, merged, paused or replaced was found, so `history` is empty.

## What the guide does
- `guideCsss(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle, whether it is a fresh application or a renewal, the documents to have ready, the rate for the level and year, warnings and next steps. It never says a student will get the scholarship.
- Rules that apply only to a fresh application (percentile, no drop, income) show as met for a renewal, and the renewal rule (50% marks, 75% attendance) shows as met for a fresh application. If `route` is not `fresh` or `renewal`, the renewal rule stays unknown.
- The questions are yes/no. The guide asks "above the 80th percentile in the board's list?", never the marks or the percentile, and "family income up to Rs. 4.5 lakh?", never the income.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Nothing is stored; the profile lives only in the call.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if the dates are not published yet, set them to `null` and the guide shows the cycle as not announced. When the Department publishes a newer guideline or FAQ, read it and update the rules and `guidelineVersion` in the record, with a second reviewer.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The rates cover general degrees (three years), B.Tech or B.E. and five-year courses; other course lengths give no rate. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2315PmUspCsssScholarshipService.test.js
```
