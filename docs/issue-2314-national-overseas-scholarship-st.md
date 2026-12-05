# National Overseas Scholarship for ST students, eligibility and selection timeline guide (#2314)

## What it is
The National Overseas Scholarship (NOS) of the Ministry of Tribal Affairs is a central sector scheme that gives meritorious ST students money to study abroad for a Master's or Ph.D. at a top-ranked university. It is applied for on the Ministry's own portal (`overseas.tribal.gov.in`), not on the National Scholarship Portal, and the awardee is paid through the Indian Embassy or Mission abroad. The guide covers who can apply, the age, marks and income limits, the documents, the selection order, the benefit components, the timeline from application to joining, and the grievance route.

**Two different schemes share the name.** The Ministry of Social Justice and Empowerment runs a separate National Overseas Scholarship for SC and other candidates (`nosmsje.gov.in`). Its pages and guideline PDF could not be opened while this was written (the server timed out and refused connections), so none of its rules are in this guide. The record lists it in `sources` with `readOn: null` and the guide tells the student it is a different scheme.

The code is in `src/services/issue2314NationalOverseasScholarshipStService.js` (the scheme record and `guideNationalOverseas`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in all the scholarship guide changes, so they can merge in any order.

## Where the facts come from
Every rule, document and source points at a `https://tribal.nic.in` page (and the portal and grievance pages on `gov.in`/`nic.in`). Anything that was not read from an official document is `null` and shows as unknown.

- Rules, amounts and selection procedure: the Ministry guideline "2021-22 to 2025-26" (`RevisedGuidelinesNOS07102022.pdf`), read on 2026-12-05.
- Changes for the selection year **2026-27**: the Ministry's amendment letter dated **14.07.2026** (a scanned image, read as an image). It removes post-doctoral research, makes the first priority "candidates with an offer of admission from a top 1,000 QS institution who have not yet joined", drops clauses (b) and (d) of para 4.4, and says verification is through the State or UT. It says all other conditions are unchanged. This is recorded in `history`.
- Application window: the Ministry's advertisement for selection year **2026-27** (a scanned image): the portal was open **15 May 2026 to 30 June 2026 (5:30 PM)**. That window is over, so the guide shows the cycle as closed. No dates for later steps (verification, merit list, award) were found, so they are `null`; the guide never infers them.
- Documents, slots, joining time, payment and who cannot apply: the NOS FAQs for **2026-27** (read on 2026-12-05), with the 2025-26 FAQ listed as the previous year. The 2026-27 FAQ says candidates who have already joined cannot apply, and that post-doctoral research is not covered.
- The 2026-27 instruction manual was read for its document table only; the portal itself (`overseas.tribal.gov.in`) and the grievance page were not opened.

## Things the official text leaves unclear
- The guideline's 55% marks rule has a note exempting candidates already admitted to a top 1,000 institute, but the 2026-27 FAQ says joined candidates cannot apply and its table has no exemption. The guide keeps 55% as a condition and says so in the note.
- It is not stated outright that an offer letter is needed to apply, but the offer letter is on the list of documents to upload and a selected candidate must join a top 1,000 institution within 2 years. The guide asks about the offer and tells the student to confirm on the portal.
- The amounts are those of the 2021-22 to 2025-26 guideline; the amendment says other conditions stand unchanged. They have not been confirmed against a 2026-27 document.

## What the guide does
- `guideNationalOverseas(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the cycle (closed today), the documents to have ready, the benefit components, warnings and next steps. It never says a student will get the scholarship.
- The questions are yes/no. The guide asks "within the age limit on 1 July?", "scored at least 55%?" and "family income within Rs. 6 lakh?", never the age, the marks or the income. The group question is "belongs to a group the scheme covers", never which group.
- Set `route: 'provisional-award'` to get the documents needed after a provisional award letter (antecedent form, health certificate, passport, visa, verification report, joining report). There is no renewal, so the renewal list is empty.
- The award is shown as separate components (maintenance, contingency and equipment, tuition and fees, visa, insurance, air passage, local travel, incidental journey).
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. Nothing is stored.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When the Ministry publishes the advertisement for the next selection year, replace the `cycle` dates from it (a null `opensOn` shows the cycle as not announced). When the guideline is re-issued or amended again, read it and update the rules.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The Ministry of Social Justice and Empowerment scheme is not covered. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2314NationalOverseasScholarshipStService.test.js
```
