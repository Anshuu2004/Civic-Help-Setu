# NSP One-Time Registration (OTR) and profile-correction troubleshooting journey (#2330)

## What it is
This is a **process journey** on the National Scholarship Portal (NSP), not a scheme with an award. OTR (One-Time Registration) is the 14-digit number a student needs before applying for any scholarship on the portal. It is free, it is valid for the whole academic career, it is the username on the portal, and it carries no money. Each scheme on the portal is owned by its own Ministry or body, which sets its own eligibility and dates; OTR decides none of that.

Because there is no award, the record reads like this:
- **criteria** are the conditions and checks of the process: an active mobile number, an Aadhaar (or enrolment slip, or a parent's Aadhaar for a minor), a mobile number linked to it, face authentication done, the biometric lock off, the profile matching the records, your own Aadhaar updated at 18, Aadhaar details added within a month for an enrolment-ID registration, and only one OTR;
- **documents** are what the student should have in hand (the FAQ's list), never uploads the guide collects;
- the **timeline** is the state of the registration (`not_registered`, `face_auth_pending`, `otr_generated`, `ekyc_pending`, `profile_mismatch`) plus the shared application stages in the core (`transitionApplication`).

The code is in `src/services/issue2330NspOtrService.js` (the record, `guideNspOtr`, `otrState`, `troubleshoot`). The shared logic is `src/services/aicteScholarshipJourneyCore.js`, the same file in the other scheme-guide changes.

## Where the facts come from
Read on 2026-12-05, all on scholarships.gov.in: the home page and student announcements; the OTR FAQ v1.4 (2024); the instructions for students who applied in AY 2023-24 (renewal students FAQ V1.1); the application-form FAQ V2.2 (it mentions AY 2026-27); the student user manual v1.0 (undated); the helpdesk page; the All-Scholarships listing; and the Grievance Redressal Officers list version 1.1. Every criterion, document and troubleshooting step carries its source and the FAQ question number.

Not read: the grievance registration page and the OTR application page open by script, so their text is not available; they are in `sources` with `readOn: null`. The portal is the authority if it shows a different screen from the FAQ.

## Dates
OTR has **no deadline of its own** on the pages read, so the record's `cycle` is empty and the guide shows no dated window (phase `not_announced`) and says the dates belong to each scheme. The portal announcements say the portal is open for Academic Year 2026-27 from 1 June 2026 onwards, and that OTR is required to apply from AY 2024-25. Two eras are kept apart in `eras`: AY 2023-24 (face authentication optional; OTR or reference number given) and AY 2024-25 onwards (face authentication mandatory to generate an OTR). Scheme-by-scheme windows and the lifecycle are in #2331.

## What the guide does
- `guideNspOtr(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown with the fix the FAQ gives, the registration state, the documents for the route, warnings, the troubleshooting list, the helpdesk and next steps. It never says a student is eligible for or will receive a scholarship.
- Profile answers are yes/no or short choices: `hasActiveNumber`, `route` (aadhaar, enrolment-slip, parent-guardian-aadhaar, reference-number-pending, none), `simLinkedToIdProof`, `faceAuthDone`, `idLockReleased`, `profileMatchesIdRecords`, `isAdult`, `idUpdatedAfterAge18`, `idDetailsAddedInMonth`, `onlyOneOtr`, `registrationStage` (none, reference-number, otr).
- `troubleshoot(id)` returns one problem and its steps: forgot reference number or OTR, no password, change number or email, name typo, date of birth corrected, Aadhaar changed, "Not seeded", enrolment-ID one-month rule, face authentication failing (error 904, biometric lock, CSC), stale contact details in the form, linking a renewal application, and the AY 2023-24 reference number.
- Profile mismatches: the guide says what the FAQ says, that name, date of birth, gender, photo, parents' names, mobile and email are corrected in the OTR and then refreshed into the application form, only before the application is submitted; after submission the application has to be withdrawn and resubmitted while the scheme dates are still open.
- Duplicate profiles: each student has a unique OTR and every application is linked to it; the guide warns if `application.profileCount` is above 1 and points to "Forgot OTR Number".
- Official help: NSP helpdesk helpdesk@nsp.gov.in and 0120-6619540, PFMS helpdesk 1800 118 111 (both 8 AM to 8 PM on all days except government holidays), the Grievance Registration page and the Grievance Redressal Officers list. The only charge the portal states is Rs 30 in total at a Common Service Centre.

## Privacy
Aadhaar and enrolment numbers, reference and OTR numbers, OTPs, passwords, bank details, mobile numbers, email, caste, religion, diagnosis and uploads are removed if passed in, listed in `redactedFields` and never asked for. The portal itself needs Aadhaar and face authentication; the guide only tells the student that.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: a reviewer who is not the author, a real `YYYY-MM-DD` date and a `gov.in` or `nic.in` source. It can change the cycle, guideline version, warnings, sources and document lists, raises `version` and keeps the old values in `history`. When a new OTR FAQ version appears, change `guidelineVersion` and add the new source. `sourceFreshness` warns when the record is more than 180 days old.

## Not covered
No page or UI in this change, so no mobile-first interface, accessibility or language-ready work; only the service, its tests and this note. The rules for a particular scheme are not here. Only the eras the official documents describe are recorded; no earlier cycle was read.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2330NspOtrService.test.js
```
