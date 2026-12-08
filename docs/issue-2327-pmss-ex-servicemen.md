# PMSS guide for wards of ex-servicemen and ex-Coast Guard personnel (#2327)

## What it is
The Prime Minister's Scholarship Scheme for the wards and widows of ex-servicemen and ex-Coast Guard personnel is run by the Kendriya Sainik Board (KSB), Department of Ex-Servicemen Welfare, Ministry of Defence. It is **not** on the National Scholarship Portal: applications go to the KSB portal and the dates are the KSB's own. The guide covers the six priority categories, the course rules (first professional degrees; MBA and MCA the only master degrees), 60% in the entry qualification, first-year entry only for new applications, the two-wards limit, the renewal rules (50% each semester or year, every subject passed in the first attempt, renewal within one year of the result), the documents for a new application and a renewal, the number of awards (5500 a year, 2750 each for boys and girls) and the monthly rate.

The code is in `src/services/issue2327PmssExServicemenService.js` (the scheme record and `guidePmssExServicemen`).

## Where the facts come from
Every rule and document has a `source`, and every source is a `https://ksb.gov.in` page (the KSB application portal at online.ksb.gov.in is listed with `readOn: null` because it could not be opened). All other pages were read on 2026-12-05. The record says how old each page is, because the rule pages are not new:

- Rule pages (eligibility, amount, priority, courses, marks): last updated 22 Aug 2024. How to apply: 15 Jan 2025. Documents for a new application: 8 Oct 2025. Renewal instructions: 3 Sep 2024. Documents for a renewal: 5 Aug 2026.
- The only date: a KSB notice dated 1 Aug 2026 says the fresh application for Academic Year 2026-27 is open with the last date 31 Dec 2026. The record uses the notice date as the opening date and says so; no dates are published for correction or verification, so those stay `null`. After 31 Dec 2026 the guide shows the cycle as closed. Renewals are not tied to this date: the KSB processes them through the year.
- The PMSS FAQ on the KSB site was last updated in 2018 and gives an application period (15 Aug to 15 Nov) that the 2026-27 notice overrides; the guide says so.
- No yearly rupee amount is given, because the KSB page states only the monthly rate (Rs. 2500 for boys, Rs. 3000 for girls, paid annually). The Armed Forces Flag Day Fund education grant is a different scheme and is not covered.
- Contact details from the old FAQ are not copied. For login problems the home page says to go to the Zila or Rajya Sainik Board with the ESM card, PPO or discharge book; the guide says that.

## What the guide does
- `guidePmssExServicemen(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown (fresh and renewal differ), the cycle phase, the documents for the category, the monthly rate, warnings and next steps. It never says a student will get the scholarship.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Rank and service number are not asked for either; the guide asks only yes/no about the condition (for example whether a parent served). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in every scholarship guide change.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })` from `aicteScholarshipJourneyCore.js`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When the KSB posts the notice for a new academic year, replace the `cycle` from it; if no date is published, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The list of eligible courses (a PDF on the KSB site) is not copied; the guide asks the student whether the course is on it.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2327PmssExServicemenService.test.js
```
