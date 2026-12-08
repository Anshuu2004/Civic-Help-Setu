# PM-Vidyalaxmi education-loan application and interest-support guide (#2321)

## What it is
PM-Vidyalaxmi is an **education loan** scheme, not a scholarship. The Union Cabinet approved it on 6 November 2024 as a Central Sector scheme of the Department of Higher Education, Ministry of Education. Students apply for the loan on one portal (pmvidyalaxmi.co.in) and the banks decide. The guide keeps four things apart, because the official pages do:

| Kind | What it is | Repayable |
| --- | --- | --- |
| Education loan | Collateral-free, guarantor-free loan for students admitted on merit to a listed institute; the interest rate is capped at the bank's Externally Benchmarked Lending Rate plus 0.5%; repayment up to 15 years after the moratorium (course period plus one year) | Yes |
| Credit guarantee | 75% of the outstanding default on loans up to Rs 7.5 lakh, given to the bank | Not money to the student |
| Interest subvention | 3% of interest during the moratorium on loans up to Rs 10 lakh for family income up to Rs 8 lakh, for at most one lakh students a year | No (it pays interest, not the loan) |
| Scholarship | A separate scheme. A student who gets another Central or State scholarship, another interest-subvention scheme or fee reimbursement is not eligible for the interest subvention | No |

The loan itself has no income limit ("students from all income categories are eligible to apply"). The 3% subvention has the Rs 8 lakh limit. Students with family income up to Rs 4.5 lakh in technical or professional courses may get full interest support under the separate PM-USP CSIS scheme (see #2322); the guide says so and does not decide between them, because the portal shows the eligible scheme after the form is filled.

The code is in `src/services/issue2321PmVidyalaxmiService.js` (the scheme record, `guidePmVidyalaxmi`, `loanStatusAdvice`). The shared logic is `src/services/aicteScholarshipJourneyCore.js`, the same file in the AICTE guides and in the other scheme-guide changes.

## Status and what happened to related schemes
- PM-Vidyalaxmi is current. The Lok Sabha reply of 3 August 2026 (PIB) describes it as running, with 1,12,817 loans sanctioned up to 21 July 2026.
- PM-USP CSIS has not been merged into it. The PIB backgrounder of 29 July 2026 says PM-Vidyalaxmi "supplements" it and that "Existing PM-USP CSIS is being administered through the PM-Vidyalaxmi portal and PM-Vidyalaxmi Digital Rupee Wallet".
- The skill loan (CGFSSD) "has been migrated to JanSamarth Portal", says the PM-Vidyalaxmi home page.

## Where the facts come from
Every rule, document and step has a `source`. Sources read on 2026-12-05:
- pmvidyalaxmi.co.in home page (claim-window notice), About Scheme, FAQs, and the student user manual (undated; it mentions 967 institutes, the PIB paper says 1,425, so its screens may be older).
- PIB backgrounder "PM Vidyalaxmi Scheme: Promoting Educational Inclusion in India", 29 July 2026; PIB Cabinet release of 6 November 2024; PIB Lok Sabha reply of 3 August 2026.

Not read: the scheme leaflet (image-only PDF) and the guidelines pages on education.gov.in (their text is built by script and was not available). They are listed in `sources` with `readOn: null`. The rules here are therefore only as complete as the portal pages and PIB documents.

PM-Vidyalaxmi's own portal is `pmvidyalaxmi.co.in`, not a gov.in address, but it is the portal named by the Department of Higher Education. Page numbers of the user manual are the printed ones.

## Dates
The only dated window found on an official page is the interest-subvention claim window: **FY 2025-26, 1 September 2026 to 31 December 2026**, claims submitted by the loan-financing bank on the CSIS portal, and the student must have opted for interest subvention on the PM-Vidyalaxmi portal. The notice shows no publication date and does not say which loan years the window covers; the record keeps both as `null`. No extension is announced. **No application deadline for the loan itself is published on the pages read**, so the guide says that instead of showing a window. A date runs to the end of that day, India time. The record's `cycle` is this claim window.

## What the guide does
- `guidePmVidyalaxmi(profile, { now, application, haveDocuments })` returns the loan conditions as met, not met or unknown (merit admission, listed institute, degree or diploma in India, first use), the benefit components (the figures above, with the 3% subvention shown as `possible`, `not_met` or `unknown`, and never as certain), the claim-window phase (`not_yet_open`, `student_application_open`, `closed`) with `closingSoon` in the last 14 days, the documents to have ready, warnings, the journey steps, the record-correction steps, the rejection reasons the manual gives, the helpdesk and next steps.
- The profile is yes/no and short choices: `admissionQuota` (merit, management, nri, other), `instituteListed`, `studyInIndia`, `courseLevel` (degree, diploma, other), `benefitUsedBefore`, `familyIncomeBand` (up-to-4.5-lakh, 4.5-to-8-lakh, above-8-lakh), `noOtherScholarshipOrSubvention`, and `route` (`collateral-required` adds the co-obligant photograph).
- `loanStatusAdvice(status)` explains a portal status only where the FAQ does (Submitted can be withdrawn; for Rejected contact the bank) and sends the rest to the bank.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core. `renewal` here means a later-year interest-subvention claim; the pages read do not say whether the income proof has to be uploaded again each year.

## Privacy
Identifiers (Aadhaar, PAN), bank and loan account numbers, caste, religion, contact details, diagnosis and uploads are removed if passed in, listed in `redactedFields` and never asked for. The portal itself needs Aadhaar for the benefits; the guide tells the student that and nothing more.

## Warnings worth knowing
The official pages say "up to Rs 8 lakh" for the subvention income limit and, in one sentence, "less than Rs 8,00,000". The guide tells a student at exactly Rs 8 lakh to ask. The 3% subvention is limited to one lakh students a year, with the preference order from the portal FAQ (a government institute, technical or professional courses, Class XII from a government school, Class X from a government school, Class XII from a rural school, girl students). The 2018 figure for CSIS loans (Rs 7.5 lakh) is not used; later official papers say Rs 10 lakh.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, a real `YYYY-MM-DD` date and a source on a `gov.in` or `nic.in` address, so cite the PIB release or the education.gov.in page that carries the notice, not only the portal. It can change the cycle, guideline version, warnings, sources and document lists, raises `version` and keeps the old values in `history`. Each financial year, replace the `cycle` dates from the portal notice; with no notice, set the dates to `null` and the guide shows the window as not announced. `sourceFreshness` warns when the record is more than 180 days old.

## Not covered
There is no page or UI in this change, only the service, its tests and this note, so there is no accessibility, language or low-bandwidth work here. The list of eligible institutes is not copied; the portal's own list is the source.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2321PmVidyalaxmiService.test.js
```
