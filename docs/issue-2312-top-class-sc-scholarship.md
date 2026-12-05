# Top Class Education scheme guide for SC students in notified institutions (#2312)

## What it is
The Top Class Education scheme is a central sector scheme of the Ministry of Social Justice and Empowerment for Scheduled Caste students who take admission in a full-time course, beyond Class 12, in an institution notified under the scheme. Students apply on the National Scholarship Portal and the institute verifies the application. The guide covers the conditions (family income up to Rs. 8.00 lakh, notified institution, full-time course, fresh award only in the first year, at most 2 siblings, no other similar scholarship), the documents, the two benefit components, the slot and merit limits, renewal, and where the 2026-27 cycle stands.

The code is in `src/services/issue2312TopClassScScholarshipService.js` (the scheme record and `guideTopClassSc`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the sibling scholarship guide changes (#2307 to #2312), so they can merge in any order.

## Where the facts come from
Every rule and document has a `source`, and every source is an `https://scholarships.gov.in` page. All of them were read on 2026-12-05. Anything that was not read from an official document is `null` and shows as unknown.

- Rules: "Scheme Guidelines of Scheme of Top Class Scholarship for SC Students, Applicable from 2025-26" (`Top_Class_Education_Scheme_2018.pdf` on the portal, 44 pages) and its FAQ (`Top_Class_Education_Scheme_2018_FAQ.pdf`). The portal still links this guideline for the 2026-27 cycle. The file name says 2018 but the text is the version applicable from 2025-26.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27** read on 2026-12-05: scheme open from 2026-06-01; student application open till 2026-12-31; defective application verification and institute verification open till 2027-01-15; DNO/SNO/MNO verification open till 2027-01-31. Each date is the last day of that step, to the end of the day in India. The guideline itself says institute verification ends on 31 October or a date set by the DBT Mission; the guide uses the dates on the portal.
- Benefit: full tuition fee and non-refundable charges (ceiling Rs. 2.00 lakh a year for private sector institutions), and an academic allowance of Rs. 86,000 in the first year and Rs. 41,000 in each later year (guideline section 4 and 5 (e)).

## What was not found
- The list of notified institutions and their slots (Annexure 2 of the guideline) is for **2025-26**. A list for 2026-27 was not found, so the "notified institution" condition tells the student to check the list with the institute.
- The guideline lists no documents for renewal and the guide says so instead of making a list. It does not name the authority that issues the caste certificate.
- Whether a later guideline replaces the one applicable from 2025-26 was not established.

## What the guide does
- `guideTopClassSc(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle, whether it is a fresh application or a renewal, the documents, the benefit, warnings and next steps. It never says a student will get the scholarship.
- The questions are yes/no or short answers. The group is asked as "the student belongs to the group the scheme covers", never which one.
- The core also provides `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness`; see the SWANATH note (`docs/issue-2309-aicte-swanath-scholarship.md`) for what each does.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. The guideline needs an Aadhaar-seeded bank account for payment; the guide only tells the student so.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date, raises `version`, and keeps what was there before in `history`. At the start of each academic year, replace the `cycle` dates from the portal listing; if they are not published, set `opensOn` to `null` and the guide shows the cycle as not announced. When the institution list for a new year is published, update the guideline version and the warning about it.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2312TopClassScScholarshipService.test.js
```
