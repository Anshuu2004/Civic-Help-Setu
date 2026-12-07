# Beneficiary selection, merit list and waiting-list explainer: records and engine (#2457)

## What it is
Source-grounded records of how two scheme families select beneficiaries, and a pure engine that walks each scheme through the same stages (application, verification, merit list, cut-off, allotment, draw, waiting list, correction, grievance). A stage the sources do not mention is shown as "not found in the sources read", never invented. Nothing is collected or sent anywhere.

- Data: `src/data/issue2457SelectionMeritListData.js`
- Engine: `src/services/issue2457SelectionMeritListService.js` (reuses the fact checks of `issue2460PmayGrievanceService.js`)
- Tests: `src/services/issue2457SelectionMeritListService.test.js`

## Records (read on 2026-12-07; 14 sourced facts)
| Scheme | What is documented |
| --- | --- |
| Rajasthan Kalibai Bheel scooty and Devnarayan scooty | Dated notices from the College Education Department list: final merit lists by category (27/07/2026), the 2025-26 cut-off table (by district, board, stream and institute type, no single number), a document-verification circular for selected students (05/09/2026), the 2026-27 portal opening (29/09/2026) and its extension to 31.12.2026 (30/11/2026); the apply, principal-verifies, district nodal officer, Commissionerate route |
| PMAY-Urban 2.0 | District/ULB committee selects beneficiaries (3.9); implementing agency verifies (5.1.6, 5.1.7); verified lists appraised and approved (5.1.8); transparent AHP allotment (5.2.12); portal lists of applicants and of rejected applicants with reasons; complaint route. Selection is by eligibility verification and committee approval, not marks |

Each fact has `sourceUrl`, `publishedOn`/`publishedBasis` (the notice-list item date where printed), `locator`, a short verbatim `quote` (machine-checked against the fetched text) and `lastVerifiedOn`. All records are `pending_review`.

## Rules in the engine
- A stage is `documented`, `not_found_in_sources_read` or `withheld` (stale). No lottery, draw or waiting list is claimed.
- A printed deadline (31.12.2026) is compared with today but a window is never shown open: that needs both dates, an official notice link, an approved review and fresh verification.
- A list from an earlier session is labelled historical.
- `whatNext` accepts only a scheme id and a situation and never says a person will be selected.

## Gaps kept as unverified
Any lottery, draw or waiting list for either scheme; how ties and ranks are decided; a correction or objection window for merit lists; a grievance route for scooty selection; the opening date of the 2026-27 portal and the content of the notices (the notice PDFs use legacy fonts and could not be machine-read, so only titles and dates were read); dated PMAY-U applicant lists. The cut-off and merit PDFs were not transcribed, so no individual cut-off, rank or name is recorded.

## Not done
UI, multilingual text, persistence, other States and schemes (for example bicycle or tablet distribution lists), link health checks for the published lists.
