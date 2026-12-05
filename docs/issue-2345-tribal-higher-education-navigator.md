# Tribal higher-education support navigator (#2345)

## What it is
Sourced facts about Ministry of Tribal Affairs higher-education support for Scheduled Tribe students, plus a pure, dependency-free service that decides which facts may be shown as current. Code: `src/services/issue2345TribalHigherEducationNavigatorService.js`. Facts: `src/data/tribalHigherEducationData.js`. Tests: `src/services/issue2345TribalHigherEducationNavigatorService.test.js` (run `npx vitest run src/services/issue2345TribalHigherEducationNavigatorService.test.js`).

This change is the data and the engine. There is no page, so the mobile, screen-reader, keyboard and low-bandwidth UI parts are not done. `printableChecklist` gives plain text a print view can reuse. Multilingual explanations are not included.

## Records and what was verified
Each fact carries `sourceUrl`, `publishedOn` (or `publishedNote` when the source states no date), `lastVerifiedOn`, `status` and `pathway`. All were read on 2026-12-05 from official PDFs.

| Scheme | Source read | Status |
| --- | --- | --- |
| National Fellowship and Scholarship for Higher Education of ST Students: scholarship part | scholarships.gov.in guidelines (2021-22 to 2025-26) and the A.Y. 2025-26 FAQ | verified, valid for 2021-22 to 2025-26 only |
| Same scheme: fellowship part | Ministry guidelines dated 23 Nov 2017 | **unverified**: the 2021-26 fellowship text could not be machine-read |
| Post Matric Scholarship for ST students (Centrally Sponsored) | Ministry regulations applicable from 01-04-2022 | verified; State/UT sets dates |
| National Overseas Scholarship for ST students | Ministry guidelines 2021-22 to 2025-26 | verified for that period; later amendments **not read** |
| Coaching scheme for STs | document headed "w.e.f. 2007-08" | **unverified**: no current guideline found |

Known gaps, recorded in the data rather than hidden: the 252 vs 265 institution count differs between two official documents (`conflict: true`); no dated application notice was verified, so `TRIBAL_HE_WINDOWS` is empty and every year reads as `not_announced`; the PMS timeline is the regulation's own "suggestive" timeline and is flagged `suggestiveOnly`. Amounts are quoted from the guidelines, not inferred. Fellowship values are deliberately not included because only the 2017 rates were readable.

## When a fact may show as current
`evaluateFact` returns one status: `no_source` (no https link), `unverified` (editor-marked, or missing/malformed/future verification date, or publication date after verification, or neither a publication date nor a note), `stale` (verified more than 90 days ago), `not_applicable_year` (academic year outside the guideline period), else `current`. Only `current` sets `showAsCurrent`. Academic year is taken to start on 1 June unless the caller passes one.

## Application windows
`windowState` gives `not_announced`, `upcoming`, `open`, `closed` or `unverified`. A window needs an https notice link, publication date, verification date within 90 days, and ordered opening/closing days. The closing day stays open to 23:59:59.999 IST. A later-published notice replaces an earlier one, which covers extensions.

## Indicative pathway check
`suggestPathways` accepts only `studyLevel`, `courseMode`, `institutionStatus`, `admissionRoute` as fixed values. Anything else, or a value resembling an Aadhaar number, phone, e-mail, OTP, password, account number or IFSC, is refused. It returns where to read first (`worth_reading`, `check_details`, `does_not_match`, `not_verified`), never an eligibility decision, and keeps nothing. It collects no caste, income, identity number or documents.

## Update workflow and audit trail
`applyReviewedChange` applies an editor's change to one fact only when a different reviewer approves it with a note. It returns a new record with a `changeHistory` entry listing each field's before and after. Updating a record: read the new official notice, change `value`, `sourceUrl`, `publishedOn`, `lastVerifiedOn` through this function, and re-check the 90-day limit.

## Not covered
UI, accessibility validation, multilingual text, scam/impersonation awareness copy beyond two notes, helpdesk verification beyond the NSP helpdesk named in the A.Y. 2025-26 FAQ, source-change alerts, persistence, and research on other Ministry or State schemes.
