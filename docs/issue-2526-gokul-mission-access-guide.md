# Rashtriya Gokul Mission: access points, costs and State infrastructure (#2526)

## What it is
Source-grounded records that show the Rashtriya Gokul Mission (RGM) from the farmer's side (where to get a service, what it costs, how to become a village AI technician, which States have infrastructure on record, who monitors it) plus a pure, dependency-free engine. It is the access-and-cost companion to the benefits guide (#2506) and keeps its own small copy of the few shared facts it needs so that it stands alone. Nothing is collected or sent anywhere. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2526GokulMissionAccessGuideData.js`
- Engine: `src/services/issue2526GokulMissionAccessGuideService.js`
- Tests: `src/services/issue2526GokulMissionAccessGuideService.test.js` (`npx vitest run src/services/issue2526GokulMissionAccessGuideService.test.js`)

## Records (read from official documents on 2026-12-07)
8 records, 32 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source |
| --- | --- |
| Where to get doorstep AI: village technician list and boards, empty straw and Sire Directory, 1962 app, Bharat Pashudhan | RGM guidelines (dahd.gov.in), PIB 19 Aug 2025 |
| What a farmer pays: doorstep AI is free of cost; MAITRIs may collect the cost of goods and services (flagged as unresolved); sex-sorted semen up to 50%; IVF Rs 5,000 per assured pregnancy; repayable 3% subvention loan | RGM guidelines, PIB 19 Aug 2025 |
| Becoming a MAITRI: Rs 31,000 training and Rs 50,000 equipment, district committee selection, 3 months training | RGM guidelines Annexure-VII, PIB 19 Aug 2025 |
| State infrastructure on record: Tamil Nadu, Maharashtra, Bihar, and the five sex-sorted semen stations (Gujarat, Madhya Pradesh, Tamil Nadu, Uttarakhand, Uttar Pradesh) | PIB 19 Aug 2025, Lok Sabha answer 4 Aug 2026 |
| Monitoring: District Monitoring Committee, State Monitoring Committee, DISHA | RGM guidelines Annexure-VI |

## Engine
`costView(service)`, `journeyFor(service)` (numbered steps, each tied to a record or marked not read), `stateAccessGuide(state, now)`, `indicativeMatches` (fixed needs), `evaluateRecord`, `printableGuide`.

## Rules enforced
- Facts shown only with an official https source, locator, short quote, date or basis, and a last-verified date within 90 days.
- The approved period (2021-22 to 2025-26) has ended; the 4 Aug 2026 Lok Sabha answer is the only continuation source, so records show `continued_per_official_source` with a note that revised guidelines were not read.
- No telephone number, address or e-mail is stored anywhere (a test scans for them). `contacts` is `not_read` for every State.
- A State with no record says "no record read" and never borrows another State's items.

## Not covered
UI, multilingual text, persistence, State veterinary contact numbers (not read), a grievance phone number or form, the 607-district list, the price of a sex-sorted semen dose, conditions for the IVF incentive, DAHD 2026-27 approval notices (could not be opened). `sansad.in` is added as an accepted host for the Lok Sabha answer and needs maintainer confirmation.
