# PMAY-Urban document glossary for first-time applicants: records and engine (#2458)

## What it is
Plain-language glossary of the papers a first-time PMAY-Urban 2.0 applicant meets, with what the official sources say about each one per vertical (BLC, AHP, ARH, ISS). Nothing is collected or sent anywhere.

- Data: `src/data/issue2458HousingDocumentGlossaryData.js`
- Engine: `src/services/issue2458HousingDocumentGlossaryService.js` (reuses the source, quote and freshness checks of `issue2460PmayGrievanceService.js`)
- Tests: `src/services/issue2458HousingDocumentGlossaryService.test.js` (`npx vitest run src/services/issue2458HousingDocumentGlossaryService.test.js`)

## Terms (read from official sources on 2026-12-07)
Sources: PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), the PMAY-U 2.0 portal FAQ and home page (no date printed) and a PIB release of 10 Dec 2023 (UDID background).

| Term | What the sources say |
| --- | --- |
| Income certificate | listed for BLC (FAQ), "may include" for ISS, EWS limit Rs 3 lakh (cl. 3.3); issuing office not stated |
| Domicile certificate | not named in any PMAY-U 2.0 document list; kept as a gap, not "required" or "not required" |
| Caste certificate (SC/ST) | a preference proof "for records", not eligibility (FAQ) |
| Disability certificate / UDID | preference group; ground-floor preference in AHP (cl. 5.2.12); UDID is background only |
| Land title | ownership proof for BLC (cl. 5.1.5); accepted types not listed |
| Patta | States/UTs may grant to landless families (cl. 5.1.2) |
| Bank account details | listed with the application documents; DBT 40:40:20 for BLC |
| Family details | husband, wife, unmarried children (cl. 1.3) |
| Prescribed undertaking | Annexure-2 (A, B, C) declaration (cl. 1.10) |

Each fact has `value`, `sourceUrl`, `publishedOn`/`publishedBasis`, `locator`, a short verbatim `quote` (machine-checked against the fetched text) and `lastVerifiedOn`. Requirement levels: `required`, `may_be_required`, `priority_proof`, `local`, `not_listed`. `not_listed` means unverified, never "not required". All records are `pending_review`.

## Not answered (gaps)
Which office issues the income, domicile, caste and disability papers; how to apply for a UDID card (the UDID portal is script-rendered and could not be read as text); accepted land and bank proofs; AHP and ARH document lists. The citizen is told to ask the ULB.

## Application route
The FAQ names the Unified Web Portal, a CSC and the ULB. No dated notice of an open window was read, so the window is `not_announced` and the engine never returns `open`. Grievance and correction routes are in #2460; land papers in #2459; checklists in #2446.

## Not done
UI, multilingual text, persistence, State-specific certificate offices and forms, PMAY-Gramin.
