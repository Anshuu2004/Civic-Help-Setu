# Procurement centre token, weighment and quality-rejection register (#3167)

Route: `/learn/workspaces/procurement-centre-register`. Definition: `src/data/recordWorkspaces/procurement-centre-register.js`. Tests: `src/data/recordWorkspaceTests/procurement-centre-register.test.jsx`.

## Records
Every record carries the source of its values: a slip or receipt from the centre, the procurement portal or SMS, a published order, your own weighing or note, or something only told to you.
- **Procurement window and price** and **Quality limit**: copied from the published orders for the crop and season, with order number, where read and when checked. A revised limit is a new entry with its own start date.
- **Lot and token**: token number, crop, season, centre as on the token, procuring agency, token and arrival dates, quantity brought (kg, quintals, tonnes or bags with the bag weight), private note.
- **Weighment** (by the centre or your own), **Quality test**, **Purchase or rejection record**, **Payment** and **Dispute raised**, each linked to the lot by token. A dispute records the role or office it was raised with, never a name.

## What it works out
- Unit conversions in whole grams (1 quintal = 100 kg, 1 tonne = 1,000 kg, bags x bag weight); an unknown bag weight or unit is a gap.
- Centre weighment against your own weighing, with the difference in kg and as a share of the centre weight.
- Each quality test against the limit version in force on the test date, noting later versions; a value within the limit but recorded as rejected, a parameter with no limit entered, and a value only told to you are flagged.
- Duplicate tokens (ignoring case, spaces and hyphens) and stage records whose token matches no lot.
- Partial procurement: bought + not bought against the quantity weighed, and whether a reason is written.
- Payment reconciliation in paise: quantity bought x price per quintal, against the payments recorded.
- Arrival against the procurement window; unofficial, unnumbered or old sources; stages not yet recorded.

## Sources (checked 2026-12-11)
- Food Corporation of India (`https://fci.gov.in/`): an app shell; the procurement policy text (open-ended MSP procurement within the procurement period for grain meeting the Government of India's quality specifications, at centres opened by or with the State government) was read from the site's own script.
- Department of Food and Public Distribution (`https://dfpd.gov.in/`): its pages load by script; only the title and toll-free number 1967 were read.
- Commission for Agricultural Costs and Prices (`https://cacp.da.gov.in/`): the home page lists price policy reports and crop-wise, year-wise MSPs.
- CPGRAMS (`https://pgportal.gov.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: no quality specification order, procurement window or MSP notification could be read from the server (the DFPD and FCI pages load by script), so none is built in; they are entered by the farmer from the published order.

## Limits
The appeal route (centre, the agency's district office, the State food department, CPGRAMS) is the general administrative route, not a procedure read in an official document, and is labelled so on the page. Weighment tolerances, value cuts and relaxations, State charges and payment time limits were not checked. The register does not decide whether a result was right and never names or blames anyone. A qualified person has not reviewed it.
