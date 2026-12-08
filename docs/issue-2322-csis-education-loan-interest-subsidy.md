# Central Sector Interest Subsidy (PM-USP CSIS) guide for students with an education loan (#2322)

## What it is
CSIS is **interest support on an education loan**. It is not a loan and not a scholarship. The student takes a loan from a bank and repays the principal; for an eligible student the Government pays the interest during the moratorium (course period plus one year) on loan principal up to Rs 10 lakh. The guide keeps the three apart:

| Kind | What it is | Repayable |
| --- | --- | --- |
| Education loan | The bank's loan. CSIS does not give it and does not reduce the principal | Yes |
| Interest subsidy (CSIS) | Full interest during the moratorium, paid to the student's PM Vidyalaxmi Digital Rupee wallet and then to the loan account | No |
| Scholarship | A separate scheme. A student who gets another Central or State scholarship, another interest-subvention scheme or fee reimbursement is not eligible for the benefit under CSIS | No |

The official condition is **annual gross parental or family income up to Rs 4.5 lakh**, for technical or professional courses in India at NAAC accredited institutes, NBA accredited programmes, Institutions of National Importance or Centrally Funded Technical Institutions. The issue title says "EWS students", but the official pages read state the income limit and no EWS certificate, so the guide asks about the income band only and says so.

The code is in `src/services/issue2322CsisInterestSubsidyService.js` (the scheme record and `guideCsis`). The shared logic is `src/services/aicteScholarshipJourneyCore.js`, the same file in the other scheme-guide changes.

## Is the scheme still running, or was it merged?
It is running and has not been merged. What the official papers say, word for word:
- Lok Sabha reply reported by PIB on 3 August 2026: the Department of Higher Education "is implementing the PM-USP Central Sector Interest Subsidy Scheme".
- PIB backgrounder of 29 July 2026: "PM-Vidyalaxmi supplements the PM-USP CSIS" and "Existing PM-USP CSIS is being administered through the PM-Vidyalaxmi portal and PM-Vidyalaxmi Digital Rupee Wallet".
The pages read do not say it was merged, paused or discontinued. PM-Vidyalaxmi (see #2321) is a separate scheme with its own 3% subvention for family income up to Rs 8 lakh, limited to one lakh students a year; CSIS has no limit on beneficiaries.

## Where the facts come from
Read on 2026-12-05: the PM-Vidyalaxmi portal home page (claim-window notice), FAQs and student user manual (undated; the manual's page numbers are the printed ones); the PIB backgrounder of 29 July 2026; the PIB Cabinet release of 6 November 2024; the PIB Lok Sabha reply of 3 August 2026; and the PIB release of 2 August 2018, used only to record the old rule.

Not read: the Ministry of Education page on interest subvention (education.gov.in, built by script, text not available) and the Vidyalakshmi portal (vidyalakshmi.co.in did not open). Both are in `sources` with `readOn: null`. So the scheme guideline document itself was not read, and extra claim documents beyond the income proof are not known; the guide says so instead of guessing.

History: the 2018 PIB release says the subsidy was for loans up to Rs 7.5 lakh. Later papers say Rs 10 lakh. The old figure is kept in `supersededRules` and is not used.

## Dates
The only dated window on an official page is the claim window: **FY 2025-26, 1 September 2026 to 31 December 2026**, for PM-USP CSIS and PM-Vidyalaxmi. The loan-financing bank submits the claim on the CSIS portal; the student must have opted for interest subvention on the PM-Vidyalaxmi portal. The notice shows no publication date and does not say which loan years it covers (both `null` in `claimWindowNotice`), and no extension is announced. A date runs to the end of that day, India time. There is no application window for the subsidy for the student alone; the guide tells the student to ask the bank.

## What the guide does
- `guideCsis(profile, { now, application, haveDocuments })` returns the conditions as met, not met or unknown (loan disbursed, income up to Rs 4.5 lakh, technical or professional course in India, accredited institute, merit quota, no other scholarship or subvention), the benefit (interest only, full during the moratorium, principal up to Rs 10 lakh, no amount invented), the claim-window phase (`not_yet_open`, open, `closed`) with `closingSoon` in the last 14 days, the documents, warnings, the journey, record-correction steps, rejection reasons, the helpdesk, the status of the scheme and next steps. It never says the student will get the subsidy.
- The profile is yes/no and short choices: `loanSanctionedAndDisbursed`, `familyIncomeBand` (up-to-4.5-lakh, 4.5-to-8-lakh, above-8-lakh), `studyInIndia`, `courseKind` (technical-professional, other), `instituteAccreditation` (naac-institute, nba-programme, ini-or-cftf, regulator-approved, none), `admissionQuota`, `noOtherScholarshipOrSubvention`.
- `renewal` means a later-year claim; the pages read do not say whether the income proof has to be uploaded again each year.
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.

## Privacy
Aadhaar, PAN, bank and loan account numbers, caste, religion, category, contact details, OTPs, diagnosis and uploads are removed if passed in, listed in `redactedFields`, and never asked for. The official portal needs Aadhaar for the subsidy; the guide says that and nothing more.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: a reviewer who is not the author, a real `YYYY-MM-DD` date and a `gov.in` or `nic.in` source (cite the PIB release or the education.gov.in page, not only the portal). It can change the cycle, guideline version, warnings, sources and document lists, raises `version` and keeps the old values in `history`. For a new financial year, replace the `cycle` dates from the portal notice, or set them to `null` and the guide shows the window as not announced. `sourceFreshness` warns when the record is more than 180 days old.

## Not covered
No page or UI, no accessibility, language or low-bandwidth work here, only the service, its tests and this note. Whether a student who took a loan outside the PM-Vidyalaxmi portal can claim, and how, is not described on the pages read.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2322CsisInterestSubsidyService.test.js
```
