# Case timeline and deadline organiser (#2972)

## What it is
A page at `/learn/case-timeline` where a person lists events (incident, order, representation, acknowledgement, reply, hearing, advice, own reminder) in date order, attaches due dates they were given, and downloads a plain-text brief and a document index to take to a lawyer or legal aid.

Code: `src/services/caseTimelineService.js` and `src/pages/CaseTimelinePage.jsx`. Tests: `npx vitest run src/services/caseTimelineService.test.js src/pages/CaseTimelinePage.test.jsx`.

## It never calculates a legal deadline
There is no limitation calculator. A due date is shown only when the person entered it together with its basis: a court direction, an office or service timeline, a statutory deadline that a lawyer or legal aid officer confirmed (with the date of confirmation, because laws are amended), or their own reminder. The exact source line they typed is printed beside the date. Weekends, holidays and service dates are not adjusted, and the page says they can change a due date.

An unknown or disputed deadline, an incomplete date, a date that has passed, or a date within seven days, is listed under "Needs attention now" with a recommendation to speak to a lawyer or the District Legal Services Authority.

## Privacy
Entries live in page state only: they are not stored, indexed or sent, and are gone on reload. Entries can be marked private to leave them out of the brief and index, and notes are left out unless the person chooses to include them. The person can save an encrypted file (AES-GCM with a key from a passphrase using PBKDF2) and open it again; there is no way to recover a lost passphrase. "Clear everything now" empties the page.

## Not covered
No human review of the wording by a legal expert, and no reminders or notifications. Dates are compared in UTC calendar days.
