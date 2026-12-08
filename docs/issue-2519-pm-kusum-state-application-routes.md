# PM-KUSUM State application routes for stand-alone solar pumps: records and engine (#2519)

## What it is
Ten source-grounded records and a pure, dependency-free engine: eight State application routes for Component B (stand-alone pumps), the steps every State follows after you apply, and what happens after installation (maintenance, helpline, complaints). Nothing is collected or sent. Fact checks, programme status and diffs are reused from the #2535 and #2346 engines; the State list is reused from #2465.

- Data: `src/data/issue2519PmKusumStateApplicationData.js`
- Engine: `src/services/issue2519PmKusumStateApplicationService.js`
- Tests: `src/services/issue2519PmKusumStateApplicationService.test.js` (`npx vitest run src/services/issue2519PmKusumStateApplicationService.test.js`)

Scope split with the sibling issues: this is State application steps, documents, status and grievance. The overview and funding split are #2489; eligibility tests are #2499.

## Records (read on 2026-12-07), 49 facts
| Record | Route | Main facts |
| --- | --- | --- |
| `route-telangana` | online | register with mobile number, beneficiary share paid to TSREDCO, documents, EESL-finalised vendor, fund flow through TSREDCO |
| `route-assam` | online | register with name and mobile number, documents (photo, ID proof, myadi patta) |
| `route-himachal-pradesh` | online | register on the State agriculture site, create login, documents, Sub-Divisional Soil Conservation Officer |
| `route-jharkhand` | online | "Farmer Registration", documents, address proof choices |
| `route-ladakh` | offline | contact the PM KUSUM in-charge at LREDA, Leh; Rs 20 form fee printed in 2022 |
| `route-tamil-nadu` | online or offline | online or offline form to the subdivision office, empanelled company choice, demand draft in favour of the company |
| `route-tripura` | offline | paper form to TREDA or Block Development Officer offices, land record and ID |
| `route-punjab` | online | upload form on the PEDA site, Patwari, PSPCL and micro-irrigation certificates, SC certificate only for SC farmers |
| `route-generic-sia-journey` | general | State agency selects beneficiaries, vendor tender and award, farmer share, pre-dispatch inspection, notice to proceed |
| `route-status-and-grievance` | general | 5-year maintenance, helpline shown on the pump, district service centres, remote monitoring, State agency responsible |

Sources: eight "Flow chart for Component B" files on pmkusum.mnre.gov.in (no date printed in the text; file names carry 13 to 28 October 2022), the original MNRE guideline PDF (no date printed), MNRE training slides (no date printed) and Lok Sabha Unstarred Question 1613 of 29 July 2026 (sansad.in). Every quote was checked by script against the fetched text.

## Rules in the engine
- A fact is shown only with an official https source, locator, quote, valid dates and verification within 90 days.
- A State chart older than 365 days is never current: it is `older_than_one_year_confirm_with_state_agency`. On 2026-12-07 all eight are, so every State route is listed under `oldCharts`.
- No record shows an open window and no registration web address is published (none was link-checked; the Assam chart prints a bare IP address).
- A State without a chart is reported as "not read" with the general process; routes are never guessed.
- `routeForState`, `documentChecklist` and `applicationJourney` accept only a listed State name. Documents are names only; nothing is requested or stored.
- `NOT_FOUND` lists the gaps: no national status-tracking page, no PM-KUSUM grievance number, no routes for other States, no dated notice that any State is accepting applications.

## Not done
No UI, multilingual text, persistence, live State portal status or link-checking, State orders after 2022, Component A and C State routes, or the 2026 comprehensive guideline.
