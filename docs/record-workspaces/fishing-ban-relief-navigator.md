# Coastal fishing-ban calendar, vessel categories and relief claims (#3187)

Route: `/learn/workspaces/fishing-ban-relief-navigator`. Definition: `src/data/recordWorkspaces/fishing-ban-relief-navigator.js`. Tests: `src/data/recordWorkspaceTests/fishing-ban-relief-navigator.test.jsx`.

## Never "fishing is permitted"
The workspace only knows the notifications a person enters. After a ban ends, when a vessel type is not listed, or when a category is unclear, it says that this is not a statement that fishing is permitted and points to the fisheries office. A test checks that no finding of the example says "permitted" or "allowed" outside that sentence.

## Records
- **Ban notification**: issued by the Government of India or a State or Union Territory, department, number, issue date, coast or zone as written, waters (territorial, beyond, both), first and last day of the ban, the notification it says it replaces, whether it lists mechanised boats, motorised craft and non-motorised traditional craft (yes, no, unclear), prohibited activities as written, and when the person last looked for a newer version.
- **Vessel**: a name the person uses, type, length, engine power, gear and zone. No registration number.
- **Relief circular**: scheme name, issuer, issue date, season, whether it is open this season (yes, no, unclear), amount stated, application window and documents asked for.
- **Relief application**: scheme, date applied, acknowledgement, date and amount received, private note.

## What it works out
- Ban length counting both days, with leap years handled by the engine's calendar day count (tested for February 2027 and 2028).
- Revisions: a notification that says it replaces another removes the older dates and shows both; two notifications for the same level, zone and year with different dates where neither replaces the other are a conflict to check, and both stay in view.
- Today's position: days until a ban starts (a check within 7 days), "day N of M" while in force, and after the end a note with the reminder above.
- Overlaps: central and State overlaps are explained as each applying in its own waters; overlapping State zones ask which zone applies.
- Vessel categories: matched by zone; an unclear category is a gap ("treat the ban as possibly applying"), a missing type or zone is a gap.
- Relief: unclear whether a scheme is open is a gap; days left to apply (a check in the last two days); the amount received compared with the circular; applications with no payment yet.
- Freshness: notifications and circulars still relevant and last looked at more than 30 days ago (the workspace's own choice).
- Questions (coast, waters, vessel) point to the State or central notification, or both; all "Not sure" stays uncertain.

## Sources (checked 2026-12-11)
- Fisheries Department, Tamil Nadu (`https://www.fisheries.tn.gov.in/`), Directorate of Fisheries, Odisha (`https://fisheries.odisha.gov.in/`), Fisheries Department, Maharashtra (`https://fisheries.maharashtra.gov.in/`) and Directorate of Fisheries, Goa (`https://fisheries.goa.gov.in/`), as examples of State fisheries websites.
- INCOIS (`https://incois.gov.in/`): ocean information for fishers.
- India Code (`https://indiacode.gov.in/`).
- Left out: `dof.gov.in` (403 to automated requests) and `pmmsy.dof.gov.in` (certificate error), so the central ban notification and central schemes are not cited.

## Limits
No current ban dates, zones, vessel categories, gear rules or relief schemes were checked for any State or for the central ban. The workspace does not handle weather, and shows a note to follow official forecasts. A qualified person has not reviewed the workspace.
