# Post-matric scholarship for students with benchmark disabilities (#2323)

## What it is
The post-matric scholarship is one of six components of the central sector umbrella scheme "Scholarships for Students with Disabilities" of the Department of Empowerment of Persons with Disabilities (DEPwD), Ministry of Social Justice and Empowerment. It covers class XI and XII, post-matriculation diploma and certificate courses, bachelor's and master's degrees and diplomas, for students with 40% or more disability with parental income up to Rs. 2.5 lakh a year. It pays five things, shown separately: admission and tuition fee (up to Rs. 1.40 lakh a year, subject to the actual amount), other compulsory fee (up to Rs. 10,000 a year, subject to the actual amount), a monthly maintenance allowance (Rs. 1,200 for hostellers, Rs. 650 for day scholars), a yearly disability allowance (Rs. 4,000 for visual impairment or intellectual disability, Rs. 2,000 for other disabilities) and a yearly book allowance of Rs. 1,500.

The code is in `src/services/issue2323PostMatricDisabilityScholarshipService.js` (the scheme record and `guidePostMatricDisability`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file used by the other scholarship guide changes.

## Where the facts come from
Every rule, document and source in the record is an `https` page on a `gov.in` domain. Anything not read from an official document is `null` and shows as unknown.

- Rules and rates: the DEPwD umbrella guideline dated **25 September 2024** (the copy linked from the National Scholarship Portal), sections 2, 3, 5, 7, 8, 9 and 10.
- Changes: the DEPwD office memorandum dated **4 September 2025**. It widens the course wording to courses approved by UGC, State or Union Territory Governments and bodies such as NMC, RCI and AICTE; makes the UDID card and the Aadhaar card requirements; gives employed and intern students all components when their income plus the parents' income is within the ceiling (the 2024 text gave only the compulsory non-refundable fees); recommends a fresh application of a student studying in another State by the State where the student studies; and says a renewal needs no State Nodal Officer verification.
- The portal FAQ (undated) for the renewal definition, the documents and the correction route.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05. Scheme opens 2026-07-25; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; State, District or Ministry nodal officer verification until 2027-01-31. Each date is the last day of that step, to the end of the day in India. On 2026-12-05 the student application is open.
- Not found: a publication date for the FAQ; any helpline number (the FAQ only says there is one on the portal, so none is given here); the length of study the scholarship runs for (it follows the course while the student is promoted, so `maxYears` is `null`).
- Conflict kept visible: the FAQ says no upload is needed when the amount is under Rs. 50,000, the guideline says documents are uploaded. The record has a `below-50000` document route, the default route is the upload list, and the guide tells the student to follow the portal.

## What the guide does
- `guidePostMatricDisability(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the cycle phase, fresh or renewal, the documents to have ready, the benefit components, warnings and next steps. It never says a student will get the scholarship; slots are limited (17,000 a year including renewals, 50% kept for girls) and selection is by disability percentage.
- Conditions cover disability threshold (yes or no), UDID card, nationality, level of study, recognised course and institution, the same-stage-again exclusion (LL.B, B.Ed and B.El.Ed after a bachelor's degree are not excluded), the excluded training courses, income, no other scholarship, no repeated class and the two-child limit.
- `transitionApplication` records the stage a student reports for their own application, with a trail. `printableChecklist` makes a plain-text checklist. `portalFallback` says what to do when the portal is down. `sourceFreshness` warns when the record was checked more than 180 days ago.

## Privacy
The profile holds yes/no answers and a level of study. Aadhaar and UDID numbers, certificate scans, disability type, bank details, caste, religion, contact details and uploads are removed if passed in, listed as `redactedFields`, and never asked for. The bank passbook or cancelled cheque appears only as a document the portal asks the student to upload; the guide does not collect it.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: it needs a reviewer who is not the author, an official `gov.in` or `nic.in` source and a real date, raises `version` and keeps what was there before in `history`. Each year, replace `cycle` from the National Scholarship Portal listing; when dates are not published, set them to `null` and the guide shows the cycle as not announced. Re-read the DEPwD scholarship page for new office memoranda.

## Not covered
No page or UI, only the service, its tests and this note. Only the 2026-27 cycle is recorded; earlier cycles are not published on the listing. Rules and dates are only as current as `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2323PostMatricDisabilityScholarshipService.test.js
```
