# INSPIRE-SHE scholarship eligibility and annual continuation guide (#2317)

## What it is
INSPIRE-SHE (Scholarship for Higher Education) is a component of the INSPIRE programme of the Department of Science and Technology (DST). 12,000 scholarships a year, valued at Rs. 80,000 each (Rs. 60,000 scholarship and a Rs. 20,000 summer mentorship grant), support students of natural and basic science subjects at B.Sc., B.S., B.Sc. with Research (4 years) and Integrated M.Sc. or M.S. level, for up to five years or until the M.Sc. is complete. The scheme is applied for on the INSPIRE portal (online-inspire.gov.in), not on the National Scholarship Portal.

The guide covers the groups that can apply, the course, age and scholarship conditions, the documents, the yearly conditions to continue (60% or 7.0 CGPA in the first attempt, no disallowed change, no break before the M.Sc., reports on time), the award split into its two components and the years left, and the call dates shown on the portal.

The code is in `src/services/issue2317InspireSheScholarshipService.js` (the scheme record and `guideInspireShe`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, which is the same file in the scholarship guide changes (#2307, #2308, #2309 and this one).

## Where the facts come from
Every rule and every document has a `source`, and every source is an `https://www.online-inspire.gov.in` or `https://www.dst.gov.in` page. Anything that was not read from an official document is `null` and shows as unknown.

- Rules: the **SHE FAQs** (`https://www.online-inspire.gov.in/Content/SHEFAQs2024.pdf`, and the copy uploaded to dst.gov.in in December 2025) and the **SHE Post-Offer Implementation Guidelines** (`https://www.online-inspire.gov.in/Content/SHEPostofferImplementationGuidelines2024.pdf`), read on 2026-12-05. The file names carry 2024; the documents themselves are not dated, so the record gives their location instead of a publication date.
- Call dates: the home page of the INSPIRE portal, read on 2026-12-05, says "Call for Applications under INSPIRE-SHE (2025) has started from 7th November 2026 and will remain open till 7th December 2026 (23:59 hrs. IST)". Those are the only dates in the record. The pages read give no correction or verification windows and the date the notice was published is not shown, so they are `null` and shown as not announced.
- The "Detailed instructions for filling the online application" PDF on the portal is still the 2013 text (it asks for a printout by post before 9 December 2013). It is listed as a source that was read and is not used for any rule.
- The FAQ and the guideline do not fully agree on a failed or low-scoring year: the FAQ (Q.20) says the scholarship of that year is forfeited and resumes the next year if performance is within the norm; the guideline (6 d) says the next year is not paid but the one after can be. The guide says so and does not choose one.
- The portal home page lists a notice "Closure of Online web-portal for INSPIRE-SHE Legacy Batches 2013 to 2018". It was not opened, and the record says so.

## What the guide does
- `guideInspireShe(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the phase of the call, the documents to have ready, the award, warnings and next steps. It never says a student will get the scholarship.
- Set `profile.stage` to `applying` for a new applicant, or `continuing` for a scholar who is continuing. Without a stage all conditions are listed. Pass `application: { isRenewal: true, hasPriorAward: true }` to get the continuation documents (Performance Report, yearly mark sheet, M.Sc. enrolment form, mentorship project report).
- For continuation INSPIRE-SHE has no yearly application: the scholar uploads the Performance Report and mark sheet for the finished year. The scheme record sets `applyOn`, `decidedBy`, `applyStep` and `renewStep`, which the shared core uses for the disclaimer and the next steps, so the text names the INSPIRE portal and the Department of Science and Technology.
- The Board's "top 1%" and the rank in JEE or NEET are asked only as a choice of group. The guide never asks for marks, ranks or a date of birth (age is a yes/no for 17 to 22).
- `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` from the core are available as in the other guides.

## Privacy
The profile holds yes/no and short-choice answers. Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if they are passed in, listed in the result as `redactedFields`, and never asked for. The official process needs an SBI account and an Aadhaar-linked bank account; the guide says so and leaves it to the portal.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`. It needs a reviewer who is not the author, an official https `gov.in` or `nic.in` source and a real `YYYY-MM-DD` date. It can change the cycle, guideline version, warnings, sources and document lists, raises `version`, and keeps what was there before in `history`. When a new call opens on the portal, replace the `cycle` dates from the portal; if the dates are not shown, set them to `null`.

## Not covered
There is no page or UI in this change, only the service, its tests and this note. The guidelines name no rejection reasons beyond incomplete applications, and no income or domicile condition, so none are listed. Dates and rules are only as current as the record's `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2317InspireSheScholarshipService.test.js
```
