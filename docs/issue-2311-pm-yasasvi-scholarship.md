# PM-YASASVI scholarship discovery guide for OBC, EBC and DNT learners (#2311)

## What it is
PM-YASASVI (Prime Minister Young Achievers Scholarship Award Scheme for Vibrant India) is an umbrella scheme of the Department of Social Justice and Empowerment (Backward Classes Division) for OBC, EBC and DNT students. It subsumed the earlier Dr. Ambedkar scholarship schemes for EBCs and DNTs from 2021-22 (PIB, 23 October 2024). A Lok Sabha reply reported by PIB on 22 July 2026 lists four components: Pre-Matric, Post-Matric, Top Class Education in Schools, and Top Class Education in College.

The guide has a record, and a yes/no questionnaire, for the three components whose guideline could be read:

| Component | Run by | Record | Cycle on the portal listing |
|---|---|---|---|
| Top Class Education in Schools (Classes 9 to 12) | Ministry, through NSP | `TOP_CLASS_SCHOOL_SCHEME` | Yes, 2026-27 |
| Top Class Education in College | Ministry, through NSP | `TOP_CLASS_COLLEGE_SCHEME` | Yes, 2026-27 |
| Pre-Matric (Classes 9 and 10) | State or Union Territory | `PRE_MATRIC_SCHEME` | No, so "not announced" |
| Post-Matric | State or Union Territory (not confirmed) | none | guideline not read |

`guidePmYasasvi(component, profile, { now, application, haveDocuments })` takes `'top-class-school'`, `'top-class-college'` or `'pre-matric'`. For `'post-matric'` it returns `{ available: false }` with the reason, because no guideline for it was read and no rule, amount or date is made up. The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in the sibling scholarship guide changes, so they can merge in any order.

## Where the facts come from (all read on 2026-12-05)
- Top Class School: the 3-page guideline linked on the portal (`3061_G.pdf`). It is undated. Household income less than Rs. 2.5 lakh; Classes 9 to 12; students already in a selected Top Class School; ceilings Rs. 75,000 a year in Classes 9 and 10 and Rs. 1,25,000 a year in Classes 11 and 12 (checked against the page image, because the text layer is a scan); 30% for girls.
- Top Class College: "Central Sector Scheme of Top Class Education in College for OBC, EBC and DNT Students (as amended from 2023-24)" (`ApprovedmodifieddraftofTopClassCollege.pdf`). Income up to Rs. 2.50 lakh; notified institutions; at most 2 siblings; tuition, living expenses Rs. 3,000 a month, books Rs. 5,000 a year, a one-time laptop up to Rs. 45,000.
- Pre-Matric: the PM-YASASVI guideline on the portal (`PRE_MATRIC_OBC_GUIDELINES.pdf`), scheme period 2021-22 to 2025-26. Income not above Rs. 2,50,000; Classes 9 and 10 in Government schools; domicile; 75% attendance; Rs. 4,000 a year.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27** (https://scholarships.gov.in/All-Scholarships). School: opens 2026-10-22, student application till 2026-11-30, defective application and institute verification till 2026-12-15, nodal officer verification till 2026-12-31. College: opens 2026-06-01, student application till 2026-12-31, defective application and institute verification till 2027-01-15, nodal officer verification till 2027-01-31. Each date is the last day of that step, to the end of the day in India.
- Status of the umbrella: the PIB pages of 22 July 2026 and 23 October 2024.

## What was not found
- The umbrella guideline and the scheme page on the Department site (`socialjustice.gov.in`) returned an error page, so they are in `PM_YASASVI_UMBRELLA.notRead` with no read date.
- Nothing was read for Post-Matric. The Pre-Matric guideline covers 2021-22 to 2025-26 and no later one was found, so its record is marked `guidelineIsCurrent: false` and the guide warns about it. Pre-Matric dates are set by each State; none are shown.
- The list of Top Class Schools and the 2026-27 list of notified colleges and their slots were not found.
- The school guideline says nothing about renewal; the guide says so.
- Whether the umbrella continues past 2025-26 was not established beyond the July 2026 PIB reply.

## Privacy
The profile holds yes/no and short-choice answers. The category (OBC, EBC or DNT) is asked as "belongs to a category the scheme covers", never which one. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if passed in, listed as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })` from the core. It needs a different reviewer, an official https `gov.in` or `nic.in` source and a real date, raises `version` and keeps the earlier values in `history`. Each year replace the `cycle` dates from the portal listing; if they are not published set `opensOn` to `null`. When the Post-Matric guideline is read, add a record and a key in `RECORDS`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2311PmYasasviScholarshipService.test.js
```
