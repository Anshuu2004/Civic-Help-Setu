# PMSS guide for wards of serving and retired RPF/RPSF personnel (#2328)

## What it is
The Prime Minister's Scholarship Scheme for the wards of RPF (Railway Protection Force) and RPSF (Railway Protection Special Force) personnel is run by the Security Directorate, Railway Board, Ministry of Railways, under the National Defence Fund, and applied for on the National Scholarship Portal. The guide covers the four categories (wards of personnel who died in an encounter or on election duty, died in service, retired, or serving), the professional courses on the guideline's list, 60% in the entry qualification, the AISHE-registered institute rule, two wards per family, the 150 awards a session (75 for girls), the monthly rate, the documents for a new application and a renewal, and the grounds for disqualification.

The code is in `src/services/issue2328PmssRpfService.js` (the scheme record and `guidePmssRpf`).

## Where the facts come from
Every rule and document has a `source`, and every source is an `https://scholarships.gov.in` page.

- Rules: the Ministry of Railways "Detailed Guidelines" (for 2022-23 and onwards, English and Hindi, with annexures and FAQ), the guideline linked from the portal, read on 2026-12-05. It is the only guideline found, and its date is 2022-23, so the record sets `guidelineIsCurrent: false` and every guide carries a warning to check the amount, quota and course list. Its own schedule is marked tentative with 2021 dates and is not used.
- Cycle dates: the National Scholarship Portal listing for Academic Year 2026-27, read on 2026-12-05: opens 2026-06-01, student application until 2026-12-31, defect correction and institute verification until 2027-01-15, nodal officer verification until 2027-01-31.
- The guideline is not consistent about Aadhaar (optional for students in the portal part, mandatory for payment in another); the guide says so and asks for none of it.
- The named contact officer, telephone numbers and email in the guideline are not copied.

## What the guide does
- `guidePmssRpf(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown (fresh and renewal differ), the cycle phase, the documents for the category, the monthly rate (Rs. 2500 for male and Rs. 3000 for female students; the guideline gives no yearly figure), warnings and next steps. It never says a student will get the scholarship.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Rank and service number are not asked for either; the guide asks only yes/no about the condition (for example whether a parent served). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in every scholarship guide change.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })` from `aicteScholarshipJourneyCore.js`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if they are not published yet, set them to `null`. If a newer guideline is found, replace the rules and set `guidelineIsCurrent` to `true`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. Annexure-I (the list of courses) is not copied; the guide asks the student whether the course is on it.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2328PmssRpfService.test.js
```
