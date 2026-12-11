# Gig and platform worker registration and benefit claim navigator (#3155)

Route: `/learn/workspaces/gig-platform-worker-benefits`. Definition: `src/data/recordWorkspaces/gig-platform-worker-benefits.js`. Tests: `src/data/recordWorkspaceTests/gig-platform-worker-benefits.test.jsx`.

## Records
- **Rule or scheme**: title, central or State (and which State), the stage it is about (registration, contribution, benefit application, appeal or grievance), the status shown (in force, notified with a start date, draft or proposed, announced only, withdrawn), effective and end dates, the notification number or citation, where it was read (Gazette, India Code, department, board, portal or an unofficial place) and when the official page was last checked. Two versions can be compared field by field.
- **Your step**: the stage, date, the rule it was under, the receipt reference, the outcome and the reason as written, plus a private note left out of the packet.

## What it works out
- Status on a day: in force, not yet in force, ended, only proposed or announced, or unknown, from the dates typed. The effective day and the end day both count as in force.
- For each of the four stages, whether any official rule in force today is recorded. If none is, it says that no operational rule or notified benefit scheme could be verified, and never assumes one. The central provisions read on India Code (Code on Social Security, 2020, sections 113, 114 and 114(4), in force from 21 November 2025) are shown as enabling only: a benefit needs a notified scheme, and the aggregator contribution needs a notified rate.
- Conflicting notifications: two rules for the same stage and the same government in force at once.
- Stale or unofficial links: a last check more than 180 days ago, an unknown check date, or a rule read only in news or a platform message. Missing citations and State names are gaps.
- Your steps against the rule in force on the day of each step, rejected applications with or without a written reason and a later appeal, and applications pending more than 30 days.
- Two questions suggest which description in the Code may fit (platform, gig, unorganised worker, or employee routes instead), and say when the answers leave it unsettled.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Code on Social Security, 2020, sections 2, 113, 114 and 141 and the commencement note for 21 November 2025.
- e-Shram portal (`https://eshram.gov.in/`).
- Chief Labour Commissioner (Central), State labour departments (`https://clc.gov.in/state-labour-departments/`).
- CPGRAMS (`https://pgportal.gov.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: `https://labour.gov.in/` returned only a script shell that could not be confirmed, and `https://samadhan.labour.gov.in/` did not respond.

## Limits
No State law, board, scheme, form, notified contribution rate or appeal route was checked; the person enters them from official pages. Eligibility is advisory only and never a decision. Rules made under the Code for registration were not checked. A qualified person has not reviewed the workspace. It never stores Aadhaar numbers, bank details or app logins.
