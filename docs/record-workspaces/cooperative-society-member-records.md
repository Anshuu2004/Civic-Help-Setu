# Cooperative society member records, AGM notices and election records (#3171)

Route: `/learn/workspaces/cooperative-society-member-records`. Definition: `src/data/recordWorkspaces/cooperative-society-member-records.js`. Tests: `src/data/recordWorkspaceTests/cooperative-society-member-records.test.jsx`.

## Questions
Where the society works (one State or several), its category (housing, credit or bank, dairy or producers, other) and what the member wants to do first. The answer names the Registrar that may apply: the State Registrar under a State Cooperative Societies Act, or the Central Registrar under the Multi-State Co-operative Societies Act, 2002. Any "not sure" answer keeps the result uncertain.

## Records
- **Registration record**: Act, category, Registrar's office, registration number of the society, the date it is in force from and what changed (first registration, transfer, conversion, amalgamation). One record per change of Registrar or Act.
- **Bylaw version**: adoption and registration dates, the general meeting notice period and how it is counted (clear days or not), the months within which the AGM is held, and the bylaw's own words on inspection.
- **Meeting or election notice**: AGM, special meeting, election programme or result, with the notice and meeting dates and attendance as a total only.
- **Audited statement**: year end, audit report date, audit class, the meeting it was placed before.
- **Online search**: where and when a document was looked for, and whether it was found.
- **Request or complaint**: inspection requests, RTI requests to the Registrar's office, complaints and disputes, with a private note that never goes into the packet.

Registration, bylaws, notices and statements carry "When you last looked at this online" for source freshness.

## What it works out
- Notice days for AGM and special meetings, both plainly counted and as clear days, compared with the bylaw version in force on the meeting day. When the bylaws do not say how days are counted and the answer depends on it, it says so.
- Amended bylaws take effect from the Registrar's registration date. An amendment without a known registration date is flagged and the earlier version is used.
- AGM timing: year end plus the months in the bylaws (calendar months, keeping month ends and leap years), compared with the first AGM after the year end. A missing AGM notice is a gap in the papers held, not proof that no meeting took place.
- Jurisdiction changes: when the Registrar's office or the Act changes, which documents fall before and after the change.
- "Not found online" is kept apart from "not prepared": a failed search is a gap, or a note when a copy is held from another source.
- Freshness: online records last looked at more than 180 days ago (the workspace's own choice) are listed for a fresh look.
- Election programmes are counted only, because election timetables come from State election rules the workspace does not hold.

## Privacy
Persistence is `device` (off until the person ticks it). No field asks for member names, the member register or contact details; attendance is a total only. Text fields refuse phone numbers, e-mail addresses, Aadhaar and PAN.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Multi-State Co-operative Societies Act, 2002 and State Acts.
- RTI Online (`https://rtionline.gov.in/`): RTI requests to central public authorities such as the Central Registrar.
- Central Information Commission (`https://cic.gov.in/`): second appeals under the RTI Act for central public authorities.
- CPGRAMS (`https://pgportal.gov.in/`): central grievance portal.
- Left out: `cooperation.gov.in` and `crcs.gov.in` could not be confirmed (certificate errors with curl and WebFetch).

## Limits
No State Act, rule, model bylaw, inspection fee, notice period, AGM time limit or appeal time limit was checked; members enter the numbers from their own Act and bylaws. Whether a society itself must answer RTI requests is not decided here. A qualified person has not reviewed the workspace.
