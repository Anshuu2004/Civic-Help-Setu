# School meal menu, serving days and social-audit record (#3172)

Route: `/learn/workspaces/school-meal-service-record`. Definition: `src/data/recordWorkspaces/school-meal-service-record.js`. Tests: `src/data/recordWorkspaceTests/school-meal-service-record.test.jsx`.

## Questions
The kind of school (government, aided, private unaided, other), the meal (PM POSHAN midday meal or a State's own meal such as breakfast) and the concern. Government and aided schools are routed to PM POSHAN; a private unaided school is described as usually outside it; other institutions and any "not sure" answer give an uncertain result.

## Records
- **Published menu**: programme, weekday (or the whole week), items as published, date in force, date printed on it and the day it was looked at.
- **Observation period**: a school label chosen by the person (such as "School A"), dates, and whether meals are served Monday to Saturday or Monday to Friday.
- **Holiday or no-meal day**: one day or a range, with the reason given.
- **Day report**: served, not served or partly served, whether the menu was followed and what was served. The source of each report is kept: department-published, school-reported or community-observed.
- **Inspection or social audit record**, and **reports to the school or offices** (school, cluster, block, district, State, online portal) with the number of days reported.

## What it works out
- Serving days in a period: calendar days, those on the serving weekdays, less holidays (overlapping holidays and holidays on non-serving days counted once or not at all, leap years included), with each line of the count shown.
- For every serving day, whether the reports agree. Days are tallied as served, not served, partly served, differing reports or no report. Differing reports are listed side by side with their sources; neither is treated as settled.
- The menu in force for the weekday on the day, placed next to what was reported when the menu was not followed.
- Freshness: menus last looked at more than 180 days ago (the workspace's own choice) are listed for a fresh look.
- Days since a report was sent, or until a reply came.

## Privacy and accessibility
Persistence is `none`: nothing is saved and closing the page erases it. No field asks for a child's name, class, health, caste, identity or attendance; the workspace counts days, not children. Text fields refuse phone numbers, e-mail addresses, Aadhaar and PAN. Glossary terms carry Hindi equivalents.

## Sources (checked 2026-12-11)
- NFSA portal (`https://nfsa.gov.in/`): the National Food Security Act, 2013.
- UDISE+ (`https://udiseplus.gov.in/`): school directory with the school's management type.
- FSSAI (`https://www.fssai.gov.in/`): food safety standards and contacts.
- NCPCR (`https://ncpcr.gov.in/`): child rights complaints.
- CPGRAMS (`https://pgportal.gov.in/`): central grievance portal.
- Left out: `pmposhan.education.gov.in`, `mdm.nic.in` and `samagra.education.gov.in` could not be confirmed (certificate errors with curl and WebFetch); `education.gov.in` returned only a script page.

## Limits
No State menu, serving weekday rule, holiday calendar, office name or social-audit procedure was checked. The escalation route (school, cluster, block, district) is general and differs by State. A qualified person has not reviewed the workspace.
