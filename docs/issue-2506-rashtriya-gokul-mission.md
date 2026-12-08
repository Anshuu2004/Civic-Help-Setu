# Rashtriya Gokul Mission: farmer-facing support and breeding infrastructure (#2506)

## What it is
Source-grounded records for the Rashtriya Gokul Mission (RGM) and a pure, dependency-free engine. Records are split by audience: what a dairy farmer can ask for, and what only institutions receive. Nothing is collected or sent anywhere. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2506RashtriyaGokulMissionData.js`
- Engine: `src/services/issue2506RashtriyaGokulMissionService.js`
- Tests: `src/services/issue2506RashtriyaGokulMissionService.test.js` (`npx vitest run src/services/issue2506RashtriyaGokulMissionService.test.js`)

## Records (read from official documents on 2026-12-07)
6 records, 36 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Audience | Benefit type |
| --- | --- | --- |
| Free doorstep artificial insemination (NAIP), 607 districts, Pashu Aadhaar ear tag | farmer | service |
| Sex-sorted semen, assistance up to 50% of cost | farmer | subsidy |
| Rs 5000 per assured pregnancy through IVF | farmer | grant |
| 3% interest subvention on a bank loan for IVF heifers, up to 6 heifers | farmer | loan (repayable) |
| Heifer rearing centres, 35% of capital cost to agencies | institution | grant |
| Semen stations and the central-sector structure | institution | grant |

Sources: the RGM operational guidelines on dahd.gov.in (no date printed) and the Lok Sabha answer of 4 August 2026 and PIB 19 Aug 2025.

## Status
The guideline's approved period is 2021-22 to 2025-26 (ended 31 March 2026). The only 2026 source read is the 4 Aug 2026 Lok Sabha answer saying DAHD is implementing RGM, so records show `continued_per_official_source` with the note that revised guidelines were not read. The DAHD 2026-27 approval or extension notices could not be opened.

## Engine
`listByAudience`, `sexSortedSemenAssistance` (the most the "up to 50%" could be, from a price the user enters), `ivfIncentiveAtRate`, `indicativeMatches` (fixed needs only), `evaluateRecord`, `printableGuide`.

## Not covered
UI, multilingual text, persistence, State veterinary contact numbers (not read; the guide points to the State department and the 1962 app), the list of 607 districts, the price per semen dose, conditions for the IVF incentive, any live DAHD portal link. `sansad.in` is added as an accepted host for the Lok Sabha answer and needs maintainer confirmation.
