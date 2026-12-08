# National Means-cum-Merit Scholarship (NMMSS) renewal and progression guide (#2316)

## What it is
NMMSS is a central sector scholarship of the Department of School Education and Literacy, Ministry of Education. Students selected through a State or UT test in class VIII get Rs. 12000 a year (Rs. 1000 a month) from class IX to class XII, a maximum of four years. The guide covers who can get the scholarship at class IX, what has to be true to continue it in classes X, XI and XII, the documents named for applying and renewing, and where the yearly cycle on the National Scholarship Portal stands.

The code is in `src/services/issue2316NmmssScholarshipService.js` (the scheme record and `guideNmmss`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the scholarship guide changes (#2307, #2308, #2309 and this one).

## Where the facts come from
Every rule and every document in the record has a `source`, and every source is an `https://scholarships.gov.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Rules: the **revised guidelines letter of the Department of School Education and Literacy, March 2022**, at `https://scholarships.gov.in/public/schemeGuidelines/NMMSSGuidelines.pdf` (the covering letter and Annexure-I and II). It is a scanned letter and the day of the month is not clear in the scan. The letter says the scheme was approved for 2021-22 to 2025-26. The portal still links this letter as the scheme guideline for Academic Year 2026-27, so the record treats it as current and tells the student to check the portal for a newer notice.
- Documents: the FAQ at `https://scholarships.gov.in/public/FAQ/NMSSS_FAQ.pdf` (a scan, undated) names an income certificate and a caste certificate as the two documents uploaded while applying. The guideline itself lists no documents, and none for renewal other than a certificate from the Head of the school when the school holds no examination at the end of class IX or XI.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05 (scheme opens 2026-06-01; student application until 2026-11-15; defect correction and school verification until 2026-11-30; nodal officer verification until 2026-12-15). Each date is the last day of that step, to the end of the day in India. On 2026-12-05 the student application is closed and only nodal officer verification is open.

## What the guide does
- `guideNmmss(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle, whether it is a fresh award or a renewal, the documents to have ready, warnings and next steps. It never says a student will get the scholarship.
- Set `profile.stage` to `applying` to see only the conditions for a new award (selection in the State test, class VII and VIII marks, promotion to class IX) or `continuing` to see only the conditions for renewal (clear promotion in the first attempt, 60% in class X from class XI, no gap in studies). Without a stage, all conditions are listed. The conditions common to both (income up to Rs. 3,50,000, type of school, classes IX to XII, no diploma or certificate course, no other Central Government scholarship) are always asked.
- Marks are asked only as yes/no ("met the minimum for me"). The relaxation of 5% for SC/ST students is described, but the guide never asks for the category or the marks.
- `transitionApplication` records the stage a student reports for their own application with a trail. `printableChecklist` makes a plain-text checklist. `portalFallback` says what to do when the portal is down and points only at official pages. `sourceFreshness` warns when a record was last checked more than 180 days ago.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if the dates are not published yet, set them to `null` and the guide shows the cycle as not announced.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The guideline names no grievance route and no rejection reasons beyond those in the warnings, and the note does not invent any. State-wise quotas and each State's reservation norms are not listed. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2316NmmssScholarshipService.test.js
```
