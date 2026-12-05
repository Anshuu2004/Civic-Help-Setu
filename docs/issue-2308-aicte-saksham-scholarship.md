# AICTE SAKSHAM scholarship guide for students with disabilities in technical education (#2308)

## What it is
SAKSHAM is the AICTE scholarship for specially-abled students in AICTE approved degree and diploma courses. The guide covers who may qualify (first-year and lateral-entry admission, disability of not less than 40%, family income up to Rs. 8 lakh a year, a gap of at most two years, no other assistance), the yearly amount (Rs. 50,000) and the number of years, the documents to have ready, and the renewal route.

The code is in `src/services/issue2308AicteScholarshipSakshamService.js` (the scheme record and `guideSaksham`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the three AICTE guide changes (#2307, #2308, #2309).

## Where the facts come from
Every rule and every document in the record has a `source`, and every source is an `https://scholarships.gov.in` or `https://aicte.gov.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05 (scheme opens 2026-06-01; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India.
- The rules were read from the **July 2020 (2020-21)** guidelines for the degree and diploma schemes, the only SAKSHAM guidelines on the National Scholarship Portal at the time of writing. The record says so (`guidelineIsCurrent: false`) and the guide shows a warning. The guideline does not name the document that proves the disability, so the guide says that instead of naming one. The guide asks one yes/no question about the 40% threshold and never the type of disability, a diagnosis or a certificate number.

## What the guide does
- `guideSaksham(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle (not announced, not yet open, student application open, defect correction, institute verification, nodal officer verification, closed), whether it is a fresh application or a renewal, the documents to have ready, warnings and next steps. It never says a student will get the scholarship.
- `transitionApplication` records the stage a student reports for their own application (not announced, open, defect pending, institute verification pending, selected, sanctioned, payment pending, closed, grievance) with a trail. Only the transitions in the flow are allowed.
- `printableChecklist` makes a plain-text checklist. `portalFallback` says what to do when the portal is down and points only at official pages.
- `sourceFreshness` warns when a record was last checked more than 180 days ago.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if the dates are not published yet, set them to `null` and the guide shows the cycle as not announced.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2308AicteScholarshipSakshamService.test.js
```
