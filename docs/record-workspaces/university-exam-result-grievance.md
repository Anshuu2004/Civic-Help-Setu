# University exam answer-script, revaluation and result grievance (#3175)

Route: `/learn/workspaces/university-exam-result-grievance`. Definition: `src/data/recordWorkspaces/university-exam-result-grievance.js`. Tests: `src/data/recordWorkspaceTests/university-exam-result-grievance.test.jsx`.

## Questions
The concern (totals, seeing the script, marking), whether a window has been published, and the kind of university. The answer describes scrutiny or re-totalling, photocopy or inspection, or revaluation in general terms, adds the next grievance route (university grievance committee or Ombudsperson, UGC e-Samadhan, CPGRAMS for central universities, the State department for State universities) and always says that no route can predict revised marks. Any "not sure" answer keeps the result uncertain.

## Records
- **University notice**: session as printed, review route, version (original, amended, date extension), issue date, opening date, last date, late-fee last date, fee per paper, late fee, eligibility, office, days within which the outcome is given, notice number and the day it was looked at. An amended notice is a new entry.
- **Result**: session, publication date, paper, maximum marks, first marks and revised marks once published.
- **Application**: route, session, date, number of papers, fee paid, application and receipt references, and a private note.
- **Response**: route, session, date and what it said.

## What it works out
- Amended notices: for each route and session the notice with the latest issue date is used, and the earlier and latest last dates and fees are shown. Without issue dates it does not guess which notice is newer.
- Deadline boundaries: before the window, within it (the last date counts as open; a closing time on that day is mentioned), in a late-fee period, or after it. For notices without an application, the days left from today, with a warning in the last two days.
- Fee: papers x fee per paper, plus the late fee in the late period, compared with the amount paid.
- Result-session matching: sessions match when they differ only in case, spacing or punctuation; otherwise it asks for the session exactly as printed. An application dated before the result is flagged.
- Responses: days taken, or days waited compared with the days the notice mentions.
- Marks: a published revised mark is shown as arithmetic only. Nothing is ever predicted.

## Privacy
Persistence is `device` (off until ticked). No roll number, enrolment number, date of birth or identity number is asked for. Private notes stay out of the packet.

## Sources (checked 2026-12-11)
- University Grants Commission (`https://www.ugc.gov.in/`): students' grievance regulations, Ombudspersons, e-Samadhan.
- India Code (`https://indiacode.gov.in/`): central and State university Acts.
- CPGRAMS (`https://pgportal.gov.in/`): central grievance portal.

## Limits
No university's ordinance, notice, fee, time limit or rule on whether marks can go down was checked; students enter these from their own university's notices. A qualified person has not reviewed the workspace.
