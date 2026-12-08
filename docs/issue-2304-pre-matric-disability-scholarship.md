# Pre-matric scholarship for students with benchmark disabilities, and the school-to-college step (#2304, #2324)

## What it is
The pre-matric scholarship is one of six components of the central sector umbrella scheme "Scholarships for Students with Disabilities" of the Department of Empowerment of Persons with Disabilities (DEPwD), Ministry of Social Justice and Empowerment. It covers classes IX and X of a Government or recognised school for students with 40% or more disability, with parental income up to Rs. 2.5 lakh a year. It pays three things: a monthly maintenance allowance (Rs. 800 for hostellers, Rs. 500 for day scholars), a yearly disability allowance (Rs. 4,000 for visual impairment or intellectual disability, Rs. 2,000 for other disabilities) and a yearly book allowance of Rs. 1,000. The guideline lists no tuition-fee component for pre-matric.

The code is in `src/services/issue2304PreMatricDisabilityScholarshipService.js` (the scheme record, `guidePreMatricDisability` and `guideSchoolToCollege`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file used by the other scholarship guide changes.

## Where the facts come from
Every rule, document and source in the record is an `https` page on a `gov.in` domain. Anything not read from an official document is `null` and shows as unknown.

- Rules and rates: the DEPwD umbrella guideline dated **25 September 2024** (the copy linked from the National Scholarship Portal), sections 2, 3, 4, 7, 8, 9 and 10.
- Changes: the DEPwD office memorandum dated **4 September 2025**. It makes the UDID card and the Aadhaar card requirements for all components, says that a fresh application of a student studying in another State is recommended by the State where the student studies, and says that a renewal needs no State Nodal Officer verification.
- The portal FAQ (undated) for the renewal definition, the documents and the correction route.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05. Scheme opens 2026-07-25; student application until 2026-10-31; defect correction and institute verification until 2026-11-15; State, District or Ministry nodal officer verification until 2026-11-30. Each date is the last day of that step, to the end of the day in India. On 2026-12-05 the cycle is closed.
- Not found: a publication date for the FAQ; any helpline number (the FAQ only says there is one on the portal, so none is given here); any list of documents beyond the FAQ.
- Conflict kept visible: the FAQ says no upload is needed when the amount is under Rs. 50,000, the guideline says documents are uploaded. The guide says so and tells the student to follow the portal.

## School to college
`guideSchoolToCollege(profile, { now })` is for a class X student. It says that post-matric (class XI onwards) is a separate component, lists what stays the same and what changes (slots, rates, course conditions), and shows the post-matric cycle phase from the same listing. Whether a pre-matric award carries over is **not stated** in the guideline; the record says so (`carriesOver: null`) and points at the portal. For class IX it says pre-matric runs for two years; for anyone else it says the step does not apply.

## What the guide does
- `guidePreMatricDisability(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the cycle phase, fresh or renewal, the documents to have ready, the rates, warnings and next steps. It never says a student will get the scholarship; slots are limited (25,000 a year including renewals, 50% kept for girls) and selection is by disability percentage.
- `transitionApplication` records the stage a student reports for their own application, with a trail. `printableChecklist` makes a plain-text checklist. `portalFallback` says what to do when the portal is down. `sourceFreshness` warns when the record was checked more than 180 days ago.

## Privacy
The profile holds yes/no answers and the class number. The disability question is only "40% or more: yes or no". Aadhaar and UDID numbers, certificate scans, disability type, bank details, caste, religion, contact details and uploads are removed if passed in, listed as `redactedFields`, and never asked for. The disability allowance rate depends on the type of disability, so the guide shows both rates rather than asking.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: it needs a reviewer who is not the author, an official `gov.in` or `nic.in` source and a real date, raises `version` and keeps what was there before in `history`. Each year, replace `cycle` (and `transition.nextCycle`) from the National Scholarship Portal listing; when dates are not published, set them to `null` and the guide shows the cycle as not announced. Re-read the DEPwD scholarship page for new office memoranda.

## Not covered
No page or UI, only the service, its tests and this note. Only the 2026-27 cycle is recorded; earlier cycles are not published on the listing. Rules and dates are only as current as `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2304PreMatricDisabilityScholarshipService.test.js
```
