# National Fellowship and Scholarship for Higher Education of ST students, scholarship guide (#2313)

## What it is
The scheme (earlier the Top Class Education Scheme for ST students) is a central sector scheme of the Ministry of Tribal Affairs with two parts: the **National Fellowship** (M.Phil and Ph.D) and the **National Scholarship** (graduate and post-graduate courses at the institutes the Ministry has notified, currently 265). This guide covers the **National Scholarship**, which is applied for on the National Scholarship Portal. The fellowship is applied for on a separate Ministry portal (`fellowship.tribal.gov.in`) with its own rules and dates, and is not in the record; the guide says so in its warnings.

The code is in `src/services/issue2313StHigherEducationScholarshipService.js` (the scheme record and `guideStHigherEducation`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in all the scholarship guide changes, so they can merge in any order.

## Where the facts come from
Every rule, document and source points at a `https://scholarships.gov.in` or `https://tribal.nic.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Rules and benefits: the Ministry of Tribal Affairs guideline "2021-22 to 2025-26" (`tribal.nic.in/.../GuidelinesFellowshipandScholarship2022.pdf`), Part B for the scholarship, and the scholarship part of the same guideline hosted on the National Scholarship Portal. Both read on 2026-12-05.
- Extra detail (documents, renewal, institute change, grievance): the student FAQs for **A.Y. 2025-26** hosted on the National Scholarship Portal, read on 2026-12-05.
- Cycle dates: the National Scholarship Portal listing for **Academic Year 2026-27**, read on 2026-12-05 (scheme opens 2026-06-01; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India.
- **Stale guideline.** The guideline period (2021-22 to 2025-26) has ended and no later guideline was found, although the portal lists the scheme as open for 2026-27. The record therefore has `guidelineIsCurrent: false`, and the guide tells the student to check the Ministry page for a newer guideline.
- Not read: the list of 265 institutes on `tribal.nic.in` (only the heading and first rows of the list were looked at; the guideline annexure shows the same list), the grievance page and the fellowship portal. They are in `sources` with `readOn: null`. The guide never says whether a particular institute is on the list; it asks the student to check.
- No notice of the scheme being merged, paused or replaced was found, so `history` is empty. The guideline itself says the two parts were merged into one scheme in 2017-18.

## What the guide does
- `guideStHigherEducation(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the yearly cycle, whether it is a fresh application or a renewal, the documents to have ready, the benefit components, warnings and next steps. It never says a student will get the scholarship.
- The group question is a yes/no ("belongs to a group the scheme covers"); the guide never asks which group. Income is asked only as "within Rs. 6.0 lakh?"; it is not asked at renewal (the guideline takes the certificate once), and does not apply to an orphan supported by a guardian.
- The award is shown as separate components (tuition and admission fee paid to the institute, books and stationery, stipend, one-time computer grant) and not as a single sum.
- The guideline gives no minimum marks for a fresh application and no attendance limit, so none is asked; renewal needs the institute to certify satisfactory performance.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Nothing is stored.

## Known quirk in the official text
The 2025-26 FAQ lists the bank passbook as a mandatory upload in one answer and says students need not give bank details in the payment answer. The record keeps the passbook in the checklist and says in its label to follow the portal form.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When the Ministry publishes a guideline for 2026-27 onwards, read it, update the rules and `guidelineVersion`, and set `guidelineIsCurrent` to true. At the start of an academic year, replace the `cycle` dates from the National Scholarship Portal listing; if the dates are not published yet, set them to `null` and the guide shows the cycle as not announced.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The National Fellowship is not covered. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2313StHigherEducationScholarshipService.test.js
```
