# Construction worker welfare-board benefits and cess records (#3156)

Route: `/learn/workspaces/construction-worker-welfare-board`. Definition: `src/data/recordWorkspaces/construction-worker-welfare-board.js`. Tests: `src/data/recordWorkspaceTests/construction-worker-welfare-board.test.jsx`.

## Records
- **Registration details**: the State of the board, first registration date, the date the registration is valid until, and the age (only to check the range). No card or identity number.
- **Work certificate**: period, days certified and who issued it.
- **Contribution receipt**: date paid, period covered, amount and receipt reference.
- **Board rule or notice**: one entry per version, with the State, path (registration, renewal, benefit, appeal or review), benefit category, effective dates, notice number, evidence asked for, amount, months of membership asked for, days allowed after the event and the date it was last checked. Versions can be compared field by field.
- **Application**: path, benefit category, event date, date applied, receipt reference, status, decision date and reason, with a private note.
- **Cess question**: a site label, the office asked, the date and the reply.

## What it works out
- Days of building work certified in the twelve months before each registration or renewal application, against the ninety days in section 106 of the Code on Social Security, 2020. Certificates crossing the window edge or with more days than their period are not counted and are reported.
- Age outside the 18 to 60 range the Code uses, and a renewal date that has passed or is within 60 days, with the last renewal recorded.
- Gaps and overlaps between contribution periods, and the total paid in whole paise.
- For each benefit or appeal application, the board-rule version in force on the day it was made (only the worker's own State), cited by title and notice number with the evidence and amount it lists; months of membership and days from the event to the application against the rule; overlapping or missing versions.
- Rejections with or without an appeal route recorded, applications pending more than 60 days, another State's rules, missing citations and stale checks.
- A section explains the official channels to ask about an employer's cess (the welfare board, the State labour department or the local authority that approved the building), from section 100 of the Code.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Code on Social Security, 2020, sections 100, 106, 107 and 164.
- Chief Labour Commissioner (Central), State labour departments (`https://clc.gov.in/state-labour-departments/`).
- CPGRAMS (`https://pgportal.gov.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: `https://labour.gov.in/` returned only a script shell that could not be confirmed.

## Limits
No State board's forms, benefits, amounts, renewal periods, contribution rates or appeal routes were checked; the worker enters them from the board's notices. How boards apply the Code's transition from the repealed Cess Act was not checked. Eligibility output is advisory and cites the rule used; the board decides. A qualified person has not reviewed the workspace.
