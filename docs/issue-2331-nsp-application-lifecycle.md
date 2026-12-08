# NSP institute verification, defect correction and application lifecycle journey (#2331)

## What it is
This is a **process journey** on the National Scholarship Portal (NSP), not a scheme with an award. It follows one application from Final Submit to payment and says what the student can do at each step. Each scholarship scheme on the portal is owned by its own Ministry or body and sets its own eligibility; this guide does not decide that.

How the record reads, because there is no award:
- **criteria** are the checks of the process: you have an OTR, your institute is on NSP, you chose the right institute, you applied for at most one merit-based scheme, the application is Final Submitted, the profile matches your OTR, and a defect can be corrected;
- **documents** are what to have ready (fresh, defect, renewal);
- the **timeline** is the per-scheme window plus the student's own stage: not announced, open, defect pending, institute verification pending, selected (verified and being processed), sanctioned (payment file and approval), payment pending, closed, grievance.

The code is in `src/services/issue2331NspApplicationLifecycleService.js` (the record, `guideNspLifecycle`, `resolveWindow`, `windowPhase`, `SCHEME_WINDOWS`). The shared logic is `src/services/aicteScholarshipJourneyCore.js`, the same file in the other scheme-guide changes. Registration and profile fixes are in #2330.

## Where the facts come from
Read on 2026-12-05 on scholarships.gov.in: the application-form FAQ V2.2 (it mentions AY 2026-27); the student user manual v1.0 (undated); the **Standard Operating Procedures v1.0 of 24 July 2019**; the OTR FAQ v1.4; the home page, student announcements and helpdesk page; the All-Scholarships listing; and the Grievance Redressal Officers list version 1.1. Every rule carries its source.

Be aware that the SOP is the only document read that lists the verification levels and the stages after verification (Level 1 institute, Level 2/3 nodal officers, PFMS validation, de-duplication and merit list, payment file and approval, DBT). It is from 2019, so the record says so, and the guide warns that the portal's present wording may differ. The portal's own status names for the middle stages (selected, sanctioned) are not in any document read; the record says that instead of inventing them.

Not read: the grievance registration page (opens by script) and the PFMS "Know your payment" page. They are in `sources` with `readOn: null`.

## Dates
Dates belong to each scheme. The base record has none, so the guide shows `not_announced` until it is given a window. `SCHEME_WINDOWS` holds windows copied from the All-Scholarships page on 2026-12-05 for Academic Year 2026-27 (the page lists each as "Open till" or "Closed on"; each date is the last day of that step, to the end of the day in India):

| Window | Opens | Student until | Defect until | Institute until | Nodal officer until |
| --- | --- | --- | --- | --- | --- |
| `typical-2026-27` (20 of the 31 scheme entries parsed) | 2026-06-01 | 2026-12-31 | 2027-01-15 | 2027-01-15 | 2027-01-31 |
| `pre-matric-beedi-2026-27` | 2026-06-01 | 2026-10-31 | 2026-11-30 | 2026-11-30 | 2026-12-15 |
| `pm-yasasvi-2026-27` | 2026-10-22 | 2026-11-30 | 2026-12-15 | 2026-12-15 | 2026-12-31 |
| `csss-listing-2026-27` | 2026-06-02 | 2026-12-31 | 2027-01-15 | 2027-01-15 | 2027-01-31 |

These are examples of windows that exist, not the dates of every scheme. For the CSSS entry the listing shows 31 December 2026 while the student announcements page says the last date is 30 November 2026; the two NSP pages disagree, the guide shows the listing and warns the student to confirm. Only Academic Year 2026-27 was read; no earlier cycle is recorded. A maintainer can pass any other window as an object. No extension is announced on any page read.

## What the guide does
- `guideNspLifecycle(profile, { now, application, haveDocuments, window })` returns the checks as met, not met or unknown, the window phase (`not_yet_open`, `student_application_open`, `defect_correction_only`, `institute_verification_only`, `officer_verification_only`, `closed`) and which steps are still open, `closingSoon` in the last 14 days of an open window, the student's stage with what it means and what the student can do, the documents, withdrawal rules, rejection scenarios, the helpdesk, warnings and next steps. It never says an application will be selected or paid.
- Profile answers are yes/no or short choices: `hasOtr`, `instituteRegisteredOnNsp`, `instituteSelectedCorrectly`, `atMostOneMeritScheme`, `applicationFinalSubmitted`, `profileRefreshedFromOtr`, `defectKind` (none, scheme, basic-information), `onlyOneActiveApplication`, `changeKeepsSchemeEligibility`; `route` (fresh, defect) chooses the document list, and `application.isRenewal` the renewal list.
- Defects: a scheme-related defect is corrected through My Applications, Proceed, Fill/Edit Application Form. A Basic Information defect can be corrected only with one active application and not if the change makes the student ineligible for the chosen scheme. When the defect window has closed the guide says the defect can no longer be corrected in this cycle and does not promise an extension.
- Institute verification: the institute nodal officer verifies, rejects or marks defective, with reasons; the student cannot verify and is told to follow up before the institute's date.
- Withdrawal and revoking, from the FAQ and manual: withdrawal until the application is processed for payment and Level 2 dates are open (and not after Level 2 approval or payment); a withdrawn fresh application cannot be revoked; a withdrawn renewal can, under conditions.
- Duplicate profiles and renewal with no earlier award produce warnings. `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness` come from the shared core.
- Helpdesk and grievance: NSP helpdesk helpdesk@nsp.gov.in and 0120-6619540, PFMS helpdesk 1800 118 111 (8 AM to 8 PM all days except government holidays), the Grievance Registration page and the Grievance Redressal Officers list.

## Privacy
Aadhaar, OTPs, passwords, bank details, mobile and email, caste, religion, diagnosis and uploads are removed if passed in, listed in `redactedFields`, and never asked for. A disabled student is told that the portal requires UDID consent first; the guide asks nothing about the disability.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: a reviewer who is not the author, a real `YYYY-MM-DD` date and a `gov.in` or `nic.in` source. It can change the cycle, guideline version, warnings, sources and document lists, raises `version` and keeps old values in `history`. At the start of each academic year, add the new windows to `SCHEME_WINDOWS` from the All-Scholarships page (keep last year's under its own id), and if the dates are not published leave them out so the guide shows `not_announced`. If a newer SOP or user manual replaces v1.0, update `guidelineVersion` and the stage descriptions. `sourceFreshness` warns when the record is more than 180 days old.

## Not covered
No page or UI in this change, so no mobile-first interface, accessibility or language-ready work; only the service, its tests and this note. The windows are those of a few schemes in one academic year. Scheme eligibility, selection and payment amounts are not covered.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2331NspApplicationLifecycleService.test.js
```
