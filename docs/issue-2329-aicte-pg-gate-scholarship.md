# AICTE PG scholarship for GATE qualified postgraduate students (#2329)

## What it is
The AICTE Post Graduate (PG) scholarship pays Rs. 12,400 a month to full-time students with a valid GATE (or CEED) score who are admitted to AICTE approved post-graduate programmes, within the approved intake of the institute. It runs for 24 months or the length of the course, whichever is lower, and cannot be extended. It is a monthly scholarship paid by DBT through PFMS; it is not a fee reimbursement, a fellowship or loan interest support. It is run by the AICTE Student Development Cell on the AICTE PG portal, not on the National Scholarship Portal.

The code is in `src/services/issue2329AicteScholarshipPgGuideService.js` (the scheme record and `guideAicteGatePg`). The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file used by the other scholarship guide changes.

## GATE/GPAT versus what AICTE publishes
The issue and the AICTE pages call the scheme "GATE/GPAT". The AICTE notifications for **2025-26** and **2026-27** say the scholarship is for students "having qualifying marks with valid GATE/CEED score card" admitted to **M.E/M.Tech./M.Des.** programmes. They do not mention GPAT or pharmacy. The 2023-24 guideline also says GATE/CEED and lists Master of Engineering, Technology and Design, while its FAQ adds Master of Architecture. The AICTE instruction page for students still says GATE candidates in engineering and architecture and GPAT candidates in pharmacy. The record does not pick a side: a GPAT score, pharmacy, M.Arch and an integrated dual degree stay **unknown**, with a note saying why and telling the student to ask AICTE.

## Where the facts come from
Every rule, document and source in the record is an `https` page on `aicte.gov.in`. Anything not read from an official document is `null` and shows as unknown.

- Rules, amount and duration: the AICTE PG scholarship guidelines **2023-24** (the newest guideline on the AICTE scheme page, so `guidelineIsCurrent` is `false` and the guide warns about it) and the 2023-24 FAQ.
- Schedule and procedure: the AICTE PG scholarship notification **A/Y 2026-27** (undated, read 2026-12-05). Portal opens 2026-10-01; institutes create student IDs until 2027-02-28; last date for the student application 2027-03-15; last date for institute verification 2027-03-31. The notification invites **1st-year students** of 2026-27 only. Each date is the last day of that step, to the end of the day in India.
- Previous cycle kept as history in `pastCycles`: A/Y 2025-26 (opens 2025-09-01; student IDs until 2025-12-10; student application until 2025-12-15; institute verification until 2025-12-31), from the 2025-26 notification.
- Helpdesk: the numbers and email printed on the AICTE instruction page (scheme queries 011-29581119; technical 011-29581333 and 011-29581338; pgscholarship@aicte-india.org).
- Not read: the student portal pgscholarship.aicte.gov.in (listed with `readOn: null`) and the "Raise Grievance" page linked from the AICTE scheme page (`css.aicte-india.org`, not a gov.in domain; kept in `grievance` with `readOn: null`). The notifications carry no publication date. The 2026-27 notification states no amount; Rs. 12,400 is the 2023-24 figure and the guideline says it can change.
- There is no renewal application in the notification. The record's renewal route only says that the institute forwards attendance every month.

## What the guide does
- `guideAicteGatePg(profile, { now, application, haveDocuments })` returns each condition as met, not met or unknown, the cycle phase, the documents to have ready, the amount and months, warnings and next steps. It never says a student will get the scholarship.
- Conditions: valid GATE or CEED score, valid at admission, listed programme, full time, AICTE approved institute within the approved intake (or an EWS seat above it), first year in 2026-27, not foreign, sponsored or management-quota, no earlier PG scholarship on a re-qualified score.
- `award` gives Rs. 12,400 a month and the months left from the course length (capped at 24).
- `transitionApplication` records the stage a student reports (not announced, open, defect pending, institute verification pending, selected, sanctioned, payment pending, closed, grievance) with a trail. `printableChecklist` makes a plain-text checklist. `portalFallback` says what to do when the portal is down. `sourceFreshness` warns when the record was checked more than 180 days ago.
- The shared core's built-in next-step text mentions the National Scholarship Portal; for this scheme the record's own `portal` field and warnings name the AICTE PG portal.

## Privacy
The profile holds yes/no and short-choice answers. Aadhaar, bank account and IFSC, category or caste, religion, contact details, GATE registration details and uploads are removed if passed in, listed as `redactedFields`, and never asked for. Category and the creamy-layer rule appear only as warnings and as a document the portal asks for, never as a question.

## Updating the record (for maintainers)
Use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: it needs a reviewer who is not the author, an official `gov.in` or `nic.in` source and a real date, raises `version` and keeps what was there before in `history`. Each year, move the old `cycle` into `pastCycles` and set the new one from the AICTE notification; if the dates are not out, set them to `null` and the guide shows the cycle as not announced. Re-read the AICTE scheme page for a new guideline.

## Not covered
No page or UI, only the service, its tests and this note. Rules and dates are only as current as `lastVerifiedOn`.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2329AicteScholarshipPgGuideService.test.js
```
