# PMAY-U 2.0 BLC guide: sanction pipeline, milestones, declaration and online application (#2442)

## What it is
A dedicated Beneficiary Led Construction (BLC) guide as a complementary slice to the PMAY-U 2.0 records already on main. It reuses the date, source and freshness rules of the overview engine (#2441) by import. Nothing is collected or sent anywhere.

- Data: `src/data/issue2442PmayU2BlcData.js`
- Engine: `src/services/issue2442PmayU2BlcService.js`
- Tests: `src/services/issue2442PmayU2BlcService.test.js` (`npx vitest run src/services/issue2442PmayU2BlcService.test.js`)

## Not repeated (already on main, cross-referenced in `CROSS_REFERENCES`)
BLC basics (EWS limit, 30-45 sqm, assistance table, 40:40:20, 12-18 months, landless patta) are in the #2441 record `pmay-u2-blc`; BLC documents in #2446; land title in #2459; appeals and grievances in #2460; scam warnings in #2464.

## New records (read from official sources on 2026-12-07)
| Record | Sources | Content |
| --- | --- | --- |
| Sanction pipeline | Scheme Guidelines (Sept 2024) paras 5.1.5-5.1.18; MIS FAQ | who may approach, CSC route, layout-plan exemption, funds-capacity check, SLAC/SLSMC/CSMC chain, 3/6-monthly proposals, Aadhaar before sanction, ULB role, flowchart, tenable slums |
| Construction | Guidelines 5.1.11-5.1.13; FAQ | plots under 30 sqm, safety standards, first instalment from State share, State share must be money, optional loan, monitoring |
| Milestones | Guidelines 9.7.1-9.7.8; FAQ | first/second/third instalment triggers, per-house release, the 100/75/50 example, State compliance, quality and audit reports, five geo-tag stages |
| Declaration | Guidelines Annexure-2A | the prescribed BLC self-undertaking clause by clause, including the 12-month own-share clause and false-information consequences |
| Online application | Portal "User Manual - Application Entry" PDF | Apply tab, eligibility check, Aadhaar authentication (official portal only), form sections, income and land uploads, Final Save, Application ID, withdraw |

49 facts in 5 records; every quote (25 words or fewer) was machine-checked against the fetched text. The manual prints no date (its file name contains 27_12_24, which is not treated as a date).

## Status
No source states a BLC window or deadline, so every record is `not_announced`. Central sanction is cyclical (every 3 or 6 months per city), so no individual date or selection is promised.

## Engine
`guideStatus`, `buildGuide`, `buildJourney` (ten steps), `releaseEligibility` (para 9.7.8 arithmetic, no payment date), `readinessCheck` (Annexure-2A clauses, yes/no/unsure answers only, never "eligible", identifiers rejected), `printableGuide`. Facts older than 90 days are withheld as stale.

## Not covered
UI, Hindi or other languages, persistence, State/ULB-specific papers and top-up amounts (no source read states them), ULB contact lists (the lists were not read).
