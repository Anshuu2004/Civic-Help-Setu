# Ward committee meeting agenda, minutes and representation records (#3181)

Route: `/learn/workspaces/ward-committee-meeting-records`. Definition: `src/data/recordWorkspaces/ward-committee-meeting-records.js`. Tests: `src/data/recordWorkspaceTests/ward-committee-meeting-records.test.jsx`.

## Questions
Which body it is (ward committee, area sabha, another committee), whether the State law or rules have been found, and the aim (follow a resolution, suggest an agenda item, find notices and minutes). The answer explains in general terms that wards committees come from the Constitution and State municipal law, and area sabhas only from State law. Any "not sure" answer keeps the result uncertain.

## Records
- **Ward record**: body, State, municipal body, ward name, LGD ward code, the period its boundary is in force, the rule as written, and the meetings a year and notice days the rules mention. A redrawn ward is a new entry.
- **Meeting document**: notice, agenda, attendance record, minutes, list of resolutions or corrigendum, with meeting and issue dates, version, attendance and member totals (numbers only), where it was published and page.
- **Resolution**: number, meeting, subject, where and when it was forwarded, and the response recorded.
- **Agenda suggestion** (with a private note) and **community note**.

Every record carries its source: official record, letter from the office, community note or own note.

## What it works out
- Ward boundary changes: the ward record in force on a meeting day; documents outside every period are flagged as possibly belonging to a redrawn ward.
- Amendments: for each meeting and kind of document the version with the latest issue date is used and all versions are listed; without issue dates it does not pick one. Corrigenda are noted.
- Missing records: a past meeting with a notice or agenda but no minutes is a gap in the records held, not proof that none were written. Minutes from a community note are kept apart from official minutes.
- Notice days against the rules of the ward record in force; attendance as published (with the percentage), and a total above the members flagged; meetings in the last 365 days against the meetings a year the rules mention.
- Resolution status: forwarding not recorded, days since forwarding, or the response recorded. A recorded response, including one reporting action, is described as the office's statement and never as work done.
- Freshness: records looked at online more than 180 days ago (the workspace's own choice).

The page also shows an agenda suggestion template, to be used only where the rules allow residents to propose items.

## Privacy
Persistence is `device` (off until ticked). No field asks for residents' names, house numbers or contact details; text fields refuse phone numbers, e-mail addresses, Aadhaar and PAN. Photos are optional and cleaned of hidden details. Private notes stay out of the packet.

## Sources (checked 2026-12-11)
- Local Government Directory (`https://lgdirectory.gov.in/`): codes for urban local bodies and their wards, and reports of changes.
- India Code (`https://indiacode.gov.in/`): State municipal Acts where added.
- Left out: `mohua.gov.in` and `legislative.gov.in` returned only script pages that could not be confirmed; `igod.gov.in` failed with a certificate error.

## Limits
No State municipal law, ward committee or area sabha rule, meeting frequency, notice period, quorum or agenda procedure was checked. A qualified person has not reviewed the workspace.
