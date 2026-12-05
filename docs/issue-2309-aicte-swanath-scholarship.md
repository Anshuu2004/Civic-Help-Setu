# AICTE SWANATH scholarship guide for orphaned students and wards of those lost in service (#2309)

## What it is
SWANATH is the AICTE scholarship for orphans, students whose parent(s) died of Covid-19, wards of Armed Forces and Central Paramilitary Forces personnel martyred in action, and students whose parent has a critical life-threatening disease or died or was severely disabled (above 80%) in an accident. The guide covers the four groups, the income limit (Rs. 8 lakh a year), the course conditions, the yearly amount (Rs. 50,000) and how many years are left from the current year of study, the documents each group has to upload, the limit of 2000 awards a year, and renewal.

The code is in `src/services/issue2309AicteScholarshipSwanathService.js` (the scheme record and `guideSwanath`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the three AICTE guide changes (#2307, #2308, #2309).

## Where the facts come from
Every rule and every document in the record has a `source`, and every source is an `https://scholarships.gov.in` or `https://aicte.gov.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05 (scheme opens 2026-06-01; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India.
- The rules were read from the **May 2025** SWANATH guideline on the National Scholarship Portal. The guideline lists no documents for the fourth group, so the guide says that instead of inventing a list. The guideline makes the Aadhaar number mandatory on the application; the guide tells the student that and never asks for it.

## What the guide does
- `guideSwanath(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle (not announced, not yet open, student application open, defect correction, institute verification, nodal officer verification, closed), whether it is a fresh application or a renewal, the documents to have ready, warnings and next steps. It never says a student will get the scholarship.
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
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2309AicteScholarshipSwanathService.test.js
```
