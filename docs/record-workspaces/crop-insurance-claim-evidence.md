# Crop insurance loss survey and claim grievance evidence (#3166)

Route: `/learn/workspaces/crop-insurance-claim-evidence`. Definition: `src/data/recordWorkspaces/crop-insurance-claim-evidence.js`. Tests: `src/data/recordWorkspaceTests/crop-insurance-claim-evidence.test.jsx`.

## Records
- **State notification**: one entry per crop and insurance unit for a season and year, with issue date, enrolment cut-off, cover start, notified harvest date, whether localised-calamity and post-harvest covers are notified, which operational guidelines it follows, its number, where it was read and when it was last checked. An amendment is a new entry with its own issue date.
- **Enrolment**: season, year, crop, insurance unit, area insured, how you enrolled, enrolment and premium dates, and an optional application number. No account numbers.
- **Crop loss**: crop, peril, stage (standing, cut and drying in the field, could not sow), loss date, harvest date, area affected, private note.
- **Intimation, survey or claim step**: intimation, docket, survey visit, assessment copy, claim decision, amount received, grievance and reply, with date, channel, forum, reference and amount.

## What it works out
- Whether the enrolment's season, year, crop and insurance unit match a notification entered: no notification for the season, crop not notified, or crop-area mismatch. An unofficial source, a missing number, an old check, later or unknown guidelines are flagged as rules that cannot be verified.
- Versions: the notification issued last on or before the loss date is used, with field-by-field changes between versions (cut-off, cover start, harvest date, covers).
- The assessment route from the guidelines: localised calamities and post-harvest losses farm by farm when notified, everything else by the area approach.
- Season boundaries: a loss before cover starts or after the notified harvest date; localised losses within 15 days of harvest; the 14-day post-harvest window.
- Dates: the 72-hour intimation read from dates (day 3 left open, because it depends on the hours), forwarding within 48 hours by a bank or official, the survey pointer (48 hours plus 10 days), premium debited after the loss, the 15-day payment pointer after the assessment report, amounts received against the decision, and grievance pointers (7 days, DGRC 15 days, SGRC within 15 days of the DGRC decision).
- The engine's chronology and packet list every dated step and the gaps, which serve as the missing-evidence report.

## Sources (checked 2026-12-11)
- Revamped Operational Guidelines of PMFBY, 17 August 2020 (`https://pmfby.gov.in/pdf/Revamped%20Operational%20Guidelines_17th%20August%202020.pdf`): paras 7.2.1, 16, 18.1, 21.2.1, 21.5 with Table 10, 21.6 and 30, read from the PDF.
- PMFBY portal (`https://pmfby.gov.in/`): an app shell; the title and the Krishi Rakshak Portal and Helpline number 14447 were read from the site's own script.
- Department of Agriculture and Farmers Welfare (`https://agriwelfare.gov.in/`): an app shell; the title and the Kisan Call Centre number were read.
- CPGRAMS (`https://pgportal.gov.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: the portal's other guideline PDFs are hosted on a contractor domain (`pmfby.amnex.co.in`), not a government one, so they were not used. No amendment to the 2020 guidelines and no State notification was read.

## Limits
The time pointers come from the 2020 guidelines and may have changed. State notifications, insurer procedures and the threshold-yield arithmetic are not checked or computed. Fields are date-only, so the 72-hour pointer cannot be settled on the third day. The workspace does not decide whether a claim is payable. A qualified person has not reviewed it.
