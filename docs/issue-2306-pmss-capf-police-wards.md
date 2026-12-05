# PMSS guide for wards of CAPF, Assam Rifles and State Police personnel (#2306, #2326)

## What it is
The Prime Minister's Scholarship Scheme (PMSS), run by the Welfare and Rehabilitation Board (WARB) of the Ministry of Home Affairs under the National Defence Fund, supports first professional degrees for the dependent wards and widows of Central Armed Police Forces (CAPF) and Assam Rifles personnel below officer rank, and, since 2019-20, wards of State/UT Police personnel martyred in terror or Naxal attacks. The guide covers the categories A to G and the State Police group, the course and marks rules (60% in the entry qualification for new applicants, 50% each year for renewals), the two-children limit, the documents for each group, the quotas and the rate.

The code is in `src/services/issue2306CapfPoliceWardsPmssService.js` (the scheme record and `guidePmssCapfPolice`).

## Where the facts come from
Every rule and document has a `source`, and every source is an `https://scholarships.gov.in` page, apart from the WARB site, which is listed with `readOn: null` because it could not be opened.

- Rules: the MHA "Revised Guidelines for submission of applications online for the Academic Year 2026-27" on the National Scholarship Portal, a scanned PDF read page by page on 2026-12-05. It classes PMSS as a merit-based scheme (one merit-based and one welfare-based scholarship may be held together).
- Cycle dates: the National Scholarship Portal listing for Academic Year 2026-27, read on 2026-12-05: opens 2026-06-01, student application until 2026-12-31, defect correction and institute verification until 2027-01-15, nodal officer verification until 2027-01-31. The guideline itself proposes 01.06.2026 to 31.10.2026 with later verification dates; the portal listing is what the guide follows, and the guide says where they differ.
- The PMSS FAQ on the portal is older. Where it differs from the guideline (for example the telephone number for WARB, and a bar on other scholarships), the guideline is followed and the guide says so. The FAQ is also the source of the documents for State Police wards other than the State certificate.
- Contact details are not copied; the guideline and the FAQ give different WARB numbers.

## What the guide does
- `guidePmssCapfPolice(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown (fresh and renewal have different marks and entry rules), the cycle phase, the documents for the group, the rate for the student's reported gender (Rs. 3000 a month for girls, Rs. 2500 for boys, Rs. 36,000 and Rs. 30,000 a year as the guideline states), warnings and next steps. It never says a student will get the scholarship.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Rank and service number are not asked for either; the guide asks only yes/no about the condition (for example whether a parent served). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in every scholarship guide change.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })` from `aicteScholarshipJourneyCore.js`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if they are not published yet, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. Appendix-I (the list of courses) is not copied into the record; the guide asks the student whether the course is a first professional degree on the list. Dates and rules are only as current as `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2306CapfPoliceWardsPmssService.test.js
```
