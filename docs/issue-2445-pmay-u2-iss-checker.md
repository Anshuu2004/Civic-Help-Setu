# PMAY-U 2.0 ISS home-loan interest subsidy checklist (#2445)

## What it is
A transparent, non-binding checklist for the Interest Subsidy Scheme, plus sourced records for what the overview does not cover. It reuses the #2441 date, source and freshness rules by import. Nothing is collected or sent anywhere.

- Data: `src/data/issue2445PmayU2IssData.js`
- Engine: `src/services/issue2445PmayU2IssService.js`
- Tests: `src/services/issue2445PmayU2IssService.test.js` (`npx vitest run src/services/issue2445PmayU2IssService.test.js`)

## No hard-coded figures
The engine contains no loan limit, income band, tenure or date. `ISS_RULES` holds them as data, and each rule points to the sourced fact on main that states it (`factRef`) and the text that fact must contain (`mustContain`). `verifyRules` reports drift, a test fails if the sourced fact changes, and a rule whose source fact is stale (older than 90 days) is withheld rather than applied. To follow a new guideline, update the sourced fact and the rule value together.

## Not repeated (already on main, cross-referenced in `CROSS_REFERENCES`)
Core ISS facts (#2441 record `pmay-u2-iss`), ISS documents, Annexure-2C undertaking and layout-plan condition (#2446), land rules (#2459), appeals (#2460), scam warnings (#2464).

## New records (read from official sources on 2026-12-07)
| Record | Sources | Content |
| --- | --- | --- |
| Extra eligibility | MIS FAQ | gross income, lender appraisal is final, land-plus-construction loans, land-only and repair excluded, own-land construction, loans above Rs 8 lakh, pro-rata subsidy, partial disbursement, metro and non-metro, informal workers, family and single applicants, NRIs, loans revised after the cut-off |
| Lender route | FAQ, application user manual, Guidelines 5.4.13 | what a PLI is (an MoU with a Central Nodal Agency), choosing up to five lenders, changing the lender, branch display, register before disbursal, 30-day claim, rejection reasons, annual claims, geo-tagging |
| After the subsidy | FAQ | 5-year lock-in and recovery, resale, residential use only, NPA and regularisation, death and insurance closure |
| Calculator | ISS Subsidy Calculator page | the official calculator, its input fields and limits |

36 facts in 4 records; every quote (25 words or fewer) was machine-checked against the fetched text.

## Where official texts differ (kept as caveats)
- Own-land construction: one FAQ answer says "less than 120 sqm", the guidelines say "up to 120 sqm"; exactly 120 sqm returns `check_with_lender`.
- Loans above Rs 8 lakh: the FAQ says no subsidy for loans above Rs 8 lakh, the guidelines give 4% on the first Rs 8 lakh.
- Tenure: the calculator accepts tenures from 21 months, but the FAQ says at least 5 years; the guidelines say "more than five years", so exactly 5 years returns `check_with_lender`.

## Not stated anywhere read (gaps)
The names of participating lenders, the home-loan interest rate, and an end date for the scheme.

## Engine
`checkIssConditions` (coarse answers: income, loan dates, loan amount, house value, carpet area, tenure, other pucca house, prior benefit, purpose, lender MoU; per-condition result with locator; never "eligible"; no subsidy is computed, the official calculator is linked), `claimDueBy` (disbursal date plus the sourced claim window; a duty of the lender), `verifyRules`, `guideStatus`, `buildGuide`, `buildJourney` (eight steps), `listGaps`, `supersessionNotes`, `printableGuide`.

## Not covered
UI, Hindi or other languages, persistence, computing the subsidy amount (use the official calculator), a participating-lender list.
