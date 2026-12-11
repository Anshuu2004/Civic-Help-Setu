# RTE reserved-seat admission: lottery, allotment and appeal status (#3177)

Route: `/learn/workspaces/rte-admission-lottery-status`. Definition: `src/data/recordWorkspaces/rte-admission-lottery-status.js`. Tests: `src/data/recordWorkspaceTests/rte-admission-lottery-status.test.jsx`.

## Questions
Where the application is (not applied, waiting for the lottery, selected or allotted, waitlisted, not selected, a problem at the school) and whether the State runs an online portal. The answer explains that stage in general terms and never says whether a child will be selected. Any "not sure" answer keeps the result uncertain.

## Records
- **Schedule notice**: State, academic year, stage (application, lottery, allotment, verification, admission, appeal), round, opening and closing dates, issue date and version. A revised schedule is a new entry.
- **Application**: a label chosen by the family (such as A), State, year, date, number of schools chosen, and the application number, which is private and never goes into the packet.
- **Status seen**: the application label, date, status, round, waitlist position and allotted school, with its source kept apart: published on the official portal or list, told by the office, told by the school, or the family's own note.
- **Correction request** (what did not match, where it was sent, acknowledgement, settled date) and **receipt or acknowledgement**.

## What it works out
- Revised schedules: for each State, year, stage and round the notice with the latest issue date is used and both versions are shown; without issue dates it does not guess. Days left in each stage, counting the closing date as open, with a warning in the last two days.
- State rule versioning: schedules from more than one State for one year are flagged.
- Duplicate applications for the same State and year are flagged, with a note that this matters only if they are for the same child.
- Stage branching for each application: the last status recorded (with its source and date, "not a prediction"), verification or admission without an allotment, allotment after "not selected" (a later round or waitlist), and after a refusal, query or non-selection the appeal window entered, or a gap when none is entered.
- Published and user-entered statuses at the same stage within 7 days that differ are shown side by side; the published status is kept as published.
- Days since a correction was asked for.

## Privacy
Persistence is `none`: nothing is saved and closing the page erases it. No field asks for a child's name, birth date, address, category, income or document numbers. Application numbers stay on the page only. Text fields refuse Aadhaar, PAN, phone numbers and e-mail addresses.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Right of Children to Free and Compulsory Education Act, 2009.
- NCPCR (`https://ncpcr.gov.in/`): monitors rights under the RTE Act and takes complaints.
- UDISE+ (`https://udiseplus.gov.in/`): school directory for checking an allotted school.
- Left out: `education.gov.in/rte` returned only a script page that could not be confirmed. State RTE portals were not checked.

## Limits
No State's notification, dates, eligibility criteria, distance rules, document list, rounds or grievance route was checked. A qualified person has not reviewed the workspace.
