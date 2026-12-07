# Housing and convergence support for fisherfolk and coastal households: records and engine (#2498)

## What it is
Source-grounded records of what official Department of Fisheries documents say about housing support for fishers, and a pure engine that decides what may be shown. This is the narrow honest slice the sources support. Nothing is collected or sent anywhere.

- Data: `src/data/issue2498FisherfolkHousingData.js`
- Engine: `src/services/issue2498FisherfolkHousingService.js` (reuses the fact checks of `issue2460PmayGrievanceService.js`)
- Tests: `src/services/issue2498FisherfolkHousingService.test.js`

## Records (read on 2026-12-07; 12 sourced facts)
| Record | Status | Sources |
| --- | --- | --- |
| PMMSY integrated modern coastal fishing villages: disaster-resilient houses and cyclone/tsunami shelters as village-level items, "to the extent possible"; avoid duplicating other schemes; convergence list names no housing scheme | current document, labelled a village project, not a household grant | PMMSY Operational Guidelines (June 2020): strategy item (f), para 8.1, para 10.1, Annexure-III item 6.1 |
| Blue Revolution "Housing for fishers" sub-component (50:50 / 80:20 / 100% sharing) | ended programme (CSS ended 31 March 2020) | PIB 12 Mar 2026; PMMSY guidelines para 29; NFDB annual report 2017-18; Fisheries Handbook Nov 2020 Table 9.1; PIB 12 Dec 2024 (18,481 units, Rs 256.89 crore in total) |

Each fact has `sourceUrl`, `publishedOn`/`publishedBasis`, `locator`, a short verbatim `quote` (machine-checked against the fetched text) and `lastVerifiedOn`. All records are `pending_review`.

## What the engine does
- An ended programme is listed apart and never has an open window, even if a record claims one.
- The benefit kind (village project, ended grant share) and the who-pays line show only while the backing fact is verified.
- `householdGuidance` accepts only `householdType`, states that no current individual-household fisher housing grant is verified, and lists unanswered topics. It never decides eligibility.

## Gaps kept as unverified
Any current individual-household fisher house grant; per-house unit cost, eligibility and beneficiary share under the ended sub-component (only totals and sharing ratios were read); housing for disaster-affected coastal households; coastal land and tenure rules; State-level schemes and beneficiary lists (State fisheries pages could not be fetched with certificate checks on, so none is recorded); status tracking and grievance route.

## Not done
UI, multilingual text, persistence, State schemes, beneficiary lists, direct registration links (none confirmed open).
