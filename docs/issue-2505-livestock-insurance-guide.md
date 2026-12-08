# Livestock insurance subsidy guide: records and engine (#2505)

## What it is
Source-grounded records for the Livestock Insurance activity of the National Livestock Mission (NLM), plus a pure, dependency-free engine. Nothing is collected or sent anywhere. Fact checks, programme status and record views are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2505LivestockInsuranceData.js`
- Engine: `src/services/issue2505LivestockInsuranceService.js`
- Tests: `src/services/issue2505LivestockInsuranceService.test.js` (`npx vitest run src/services/issue2505LivestockInsuranceService.test.js`)

## Records (read from official documents on 2026-12-07)
4 records, 25 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source |
| --- | --- |
| Central: premium subsidy, animals covered, 15% farmer share, 10 cattle unit cap, tagging, valuation | NLM comprehensive operational guidelines (January 2025, dahd.gov.in), PIB 6 Aug 2024, Lok Sabha answer 4 Aug 2026 |
| Central: 2024 changes (share cut to 15%, cap 5 to 10 units, RFID) with the old 20-50% shares marked out of date | PIB 21 Feb 2024 and 6 Aug 2024 |
| Puducherry: 10 cattle units, three-year cover, Centre 85% / farmer 15% | Gazette of Puducherry, 15 Apr 2026 (G.O. dated 12 Mar 2026) |
| Tamil Nadu: only a 2023-24 rate sheet exists; rates deliberately withheld | tnlda.tn.gov.in sheet title |

## What the engine does
- `stateGuide(state, now)`: central record plus any State record read; a State with none says so and never borrows figures.
- `splitPremium({ premiumRupees, region })`: illustration of the 15% farmer share and the Centre/State split (60:40, 90:10, 100% Centre) of a premium the user read on their own quote. Not a quote.
- `checkCattleUnitCap`, `smallAnimalsToCattleUnits`: cap check from the printed 10 / 5 cattle unit rule.
- `listRecords`, `evaluateRecord`, `printableGuide`, `indicativeMatches` (fixed list of needs, never an eligibility decision).

## Rules that are enforced
- A fact is shown only with an official https source, locator, short quote, valid date or basis, and a last-verified date within 90 days.
- An ended period without a continuation source is `period_ended_continuation_unconfirmed`, never current (Tamil Nadu 2023-24 sheet).
- No record shows an open application window. All have `status: not_announced` and `selfRegistration: not_found`.
- Premium ceilings in the guideline are labelled as ceilings, not the rate in a State.

## Not covered
UI, multilingual text, persistence, claim-settlement walkthrough (see the separate claim-guide work), policy exclusions (insurer wording not read), State notifications other than Puducherry, any live DAHD portal link. The DAHD scheme pages are script-rendered and could not be read; `sansad.in` is added as an accepted host for the Lok Sabha answer and needs maintainer confirmation.
