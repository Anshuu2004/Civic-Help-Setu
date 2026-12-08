# UGC PG Scholarship for University Rank Holders: discovery and verification guide (#2319)

## Status of the scheme (read this first)
The UGC P.G. Scholarship for University Rank Holders has been **merged into the UGC National Scholarship for Post Graduate Studies (NSPG)**. The documents read say so:

- the NSPG FAQ on the National Scholarship Portal (FAQ Q.1): NSPG "is an umbrella scheme by merging four different scholarship schemes for postgraduate studies", the PG scholarship for university rank holders among them;
- the National Scholarship Portal listing for Academic Year 2026-27 shows NSPG, with a UGC guideline that carries a special note for 2026-27, and does not list the rank holders scheme on its own.

The UGC scheme page for rank holders is still online and still shows the old figures (3000 slots, Rs. 37,200 a year, "the first and second rank holders at UG level"). The current NSPG guideline has **no rank condition** and does not mention rank holders. The guide therefore does not describe the old scheme as running and does not ask for a rank. It guides a student, rank holder or not, through the NSPG conditions, and keeps the old rank rules apart in `legacyRules` so that the history is visible and cannot be mistaken for a 2026-27 rule.

## What the guide covers
Discovery: what the old scheme was, that it was merged, and what applies now. Verification: what the institute checks under NSPG (the undergraduate qualification and marks, admission to the first year, the category certificate if applied under one), who can apply (first PG degree only, first year in regular full-time mode, below 30 years at admission, a UGC-specified degree, the types of institution), what has to be true to renew, the amount (NSPG Rs. 15,000 a month for 10 months, two years; the old Rs. 37,200 only for an earlier awardee), and the yearly cycle.

The code is in `src/services/issue2319UgcRankHoldersScholarshipService.js` (the scheme record and `guideRankHolders`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the scholarship guide changes (#2307, #2308, #2309, #2316, #2317, #2318 and #2319).

## Where the facts come from
Every rule and every document has a `source`, and every source is on `https://scholarships.gov.in` or `https://www.ugc.gov.in`. Anything that was not read from an official document is `null` and shows as unknown.

- Current rules: the **National Scholarship for Post Graduate Studies guidelines (2021)** and its **FAQ** on the National Scholarship Portal, and the UGC page for NSPG. The guideline carries a special note that the institution types of Academic Year 2025-26 continue in 2026-27, which is why it is treated as current.
- Old rules: the **2018-19 guidelines for the rank holders scholarship**, the UGC scheme page, and an older undated UGC guideline (Rs. 2,000 a month) that the 2018-19 text replaced. They are used only in `legacyRules`, for the one old-scheme condition kept for earlier awardees (60% in the first year of the Master's), and for the documents the old scheme asked for.
- Cycle dates: the National Scholarship Portal listing for NSPG, **Academic Year 2026-27**, read on 2026-12-05 (opens 2026-09-16; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India. They are the dates of NSPG, because the rank holders scheme has none of its own.
- Not read: the web portal for "Fellowship/Scholarship Legacy Cases" that the UGC site links, and the certificate formats the NSPG guideline says are "attached below" (they are not in the PDF). So how an awardee of the old scheme continues is not described beyond the 2018-19 guideline, and the guide does not list the institute's certificate format.
- Differences between the documents are shown, not settled: the age limit ("30 years" in the old pages, "below 30" in NSPG), holding another scholarship (allowed in the old guideline, one at a time in NSPG), the amount (Rs. 2,000 or Rs. 3,100 a month in the old texts, Rs. 15,000 in NSPG), and NAAC accreditation (in the 2021 text, absent from the 2026-27 special note).

## What the guide does
- `guideRankHolders(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the NSPG cycle, the documents, the award, warnings, the merger note and the legacy rules. It never says a student will get the scholarship.
- `profile.stage` is `applying` or `continuing` (without it all conditions are listed). `profile.route` is `new-applicant` or `earlier-awardee`; the second gets the old rate, the old 60% first-year condition and no invented documents. Pass `application: { isRenewal: true, hasPriorAward: true }` for the renewal documents.
- Marks, rank and age are asked only as yes/no. The guide never asks for a rank, a rank certificate, marks or a date of birth.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` from the core are available as in the other guides.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When NSPG opens for a new academic year, replace the `cycle` dates from the National Scholarship Portal listing; if they are not published, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The NSPG guideline lists no grievance route and no attendance percentage, and none is invented. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2319UgcRankHoldersScholarshipService.test.js
```
