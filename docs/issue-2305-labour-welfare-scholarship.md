# Labour welfare scholarship guide for wards of Beedi, Cine, IOMC, LSDM and Mica workers (#2305, #2325)

## What it is
The Ministry of Labour and Employment (Directorate General of Labour Welfare) gives yearly financial assistance for the education of the children of Beedi, Cine, Iron Ore, Manganese Ore and Chrome Ore mine (IOMC), Limestone and Dolomite mine (LSDM) and Mica workers, from class I to professional courses. It is applied for on the National Scholarship Portal as two schemes, pre-matric and post-matric. The guide covers the conditions (a parent with at least six months of service, family income within Rs. 21,000 a month or Rs. 2,52,000 a year, first-attempt pass or promotion, regular admission at a recognised Government or Government-aided institute, no repeated class, no repeat of the same stage), the amount for each class or course, the documents, the cancellation grounds and the pre-matric and post-matric cycles.

The code is in `src/services/issue2305LabourWelfareScholarshipService.js` (the scheme record and `guideLabourWelfare`).

## Where the facts come from
Every rule and document has a `source`, and every source is an `https://scholarships.gov.in` page. Anything not read from an official document is `null` and shows as unknown.

- Rules, amounts, documents and cancellation grounds: the Ministry of Labour guideline linked from the National Scholarship Portal (English and Hindi, read on 2026-12-05). It is undated but refers to the Cabinet Secretariat O.M. dated 12.11.2025, and it classes the scheme as welfare-based.
- Cycle dates: the National Scholarship Portal listing for Academic Year 2026-27, read on 2026-12-05. Post-matric: opens 2026-06-01, student application until 2026-12-31, defect correction and institute verification until 2027-01-15, nodal officer verification until 2027-01-31. Pre-matric: opens 2026-06-01, student application until 2026-10-31, defect correction and institute verification until 2026-11-30, nodal officer verification until 2026-12-15. Each date is the last day of that step, to the end of the day in India. So on 2026-12-05 the pre-matric student window is closed and post-matric is open.
- The Ministry FAQ was also read. It gives lower income ceilings than the guideline and is not consistent about other scholarships, so the guideline is followed and the guide says so.
- The guideline gives no renewal document list and no separate renewal rules, and it does not say which classes count as pre-matric; the guide asks the student to choose pre-matric or post-matric and shows no dates until they do.

## What the guide does
- `guideLabourWelfare(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the cycle phase for the chosen scheme, fresh or renewal, the amount for the level, the documents, warnings and next steps. It never says a student will get the scholarship.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Rank and service number are not asked for either; the guide asks only yes/no about the condition (for example whether a parent served). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in every scholarship guide change.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })` from `aicteScholarshipJourneyCore.js`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. At the start of an academic year, replace the dates in `cycles` from the National Scholarship Portal listing; if they are not published yet, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. Dates and rules are only as current as `lastVerifiedOn`. The helpdesk and State Nodal Officer contact details in the FAQ are not copied here, because they change; they are in the FAQ linked in the sources.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2305LabourWelfareScholarshipService.test.js
```
