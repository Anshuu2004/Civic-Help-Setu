# UGC Indira Gandhi Single Girl Child PG Scholarship: requirements and cycle guide (#2318)

## Status of the scheme (read this first)
The UGC P.G. Indira Gandhi Scholarship for Single Girl Child has been **merged into the UGC National Scholarship for Post Graduate Studies (NSPG)**. The documents read say so:

- the NSPG FAQ on the National Scholarship Portal (FAQ Q.1): NSPG "is an umbrella scheme by merging four different scholarship schemes for postgraduate studies", the PG Indira Gandhi single girl child scholarship among them;
- a UGC document on its women-oriented schemes (undated, on `saksham.ugc.ac.in`, which is a UGC site but not a `gov.in` address): the single girl child scheme "has been integrated with the newly launched National Scholarship for Post Graduate Studies, and only the previous cases are being processed";
- the National Scholarship Portal listing for Academic Year 2026-27 shows NSPG and does not list the single girl child scheme on its own.

The UGC scheme page for the single girl child scholarship is still online and still shows the old figures (3000 slots, Rs. 36,200 a year). The guide therefore does not describe the old scheme as running. It guides a single girl child through NSPG, where single, twin and fraternal girl children are filled first in the 30% of slots reserved for women, and it keeps the old rules apart in `legacyRules`.

## What the guide covers
Who can apply (the single girl child definition, first PG degree only, first year in regular full-time mode, below 30 years at admission, a UGC-specified degree, the types of institution), what has to be true to renew for the second year, the amount (NSPG Rs. 15,000 a month for 10 months, two years; the old Rs. 36,200 only for an earlier awardee), the documents, and the yearly cycle.

The code is in `src/services/issue2318UgcSingleGirlChildScholarshipService.js` (the scheme record and `guideSingleGirlChild`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the scholarship guide changes (#2307, #2308, #2309, #2316, #2317, #2318 and #2319).

## Where the facts come from
Every rule and every document has a `source`. All of them are on `https://scholarships.gov.in` or `https://www.ugc.gov.in`; the one source that is not is the UGC note above, which is cited only for the merger. Anything that was not read from an official document is `null` and shows as unknown.

- Current rules: the **National Scholarship for Post Graduate Studies guidelines (2021)** and its **FAQ** on the National Scholarship Portal, and the UGC page for NSPG. The guideline carries a special note that the institution types of Academic Year 2025-26 continue in 2026-27, which is why it is treated as current.
- Old rules: the **2018-19 guidelines for the single girl child scholarship** and the UGC scheme page, used only for the definition, the affidavit format and the legacy notes.
- Cycle dates: the National Scholarship Portal listing for NSPG, **Academic Year 2026-27**, read on 2026-12-05 (opens 2026-09-16; student application until 2026-12-31; defect correction and institute verification until 2027-01-15; nodal officer verification until 2027-01-31). Each date is the last day of that step, to the end of the day in India. They are the dates of NSPG, because the single girl child scheme has none of its own.
- Not read: the web portal for "Fellowship/Scholarship Legacy Cases" that the UGC site links, and the certificate formats the NSPG guideline says are "attached below" (they are not in the PDF). So how an awardee of the old scheme continues is not described beyond the 2018-19 guideline, and the guide does not list the institute's certificate format.
- Differences between the documents are shown, not settled: the age limit ("up to 30" in the old pages, "below 30" in NSPG), holding another scholarship (allowed in the old guideline, one at a time in NSPG), and NAAC accreditation (in the 2021 text, absent from the 2026-27 special note).

## What the guide does
- `guideSingleGirlChild(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the NSPG cycle, the documents, the award, warnings, the merger note and the legacy rules. It never says a student will get the scholarship.
- `profile.stage` is `applying` or `continuing` (without it all conditions are listed). `profile.route` is `new-applicant` or `earlier-awardee`; the second gets the old rate in `award` and no invented documents. Pass `application: { isRenewal: true, hasPriorAward: true }` for the renewal documents.
- Marks and the family are asked only as yes/no. The guide never asks for a date of birth, marks, family names or an affidavit.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` from the core are available as in the other guides.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When NSPG opens for a new academic year, replace the `cycle` dates from the National Scholarship Portal listing; if they are not published, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The NSPG guideline lists no grievance route and no attendance percentage, and none is invented. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2318UgcSingleGirlChildScholarshipService.test.js
```
