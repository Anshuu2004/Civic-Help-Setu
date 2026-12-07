# Housing assistance for registered construction workers: records and engine (#2497)

## What it is
Source-grounded records of what official board documents say about housing help for registered building and other construction workers, and a pure engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2497ConstructionWorkerHousingData.js`
- Engine: `src/services/issue2497ConstructionWorkerHousingService.js` (reuses the fact checks of `issue2460PmayGrievanceService.js`)
- Tests: `src/services/issue2497ConstructionWorkerHousingService.test.js`

## Records (read from official sources on 2026-12-07; 26 sourced facts)
| Record | Type label | Source |
| --- | --- | --- |
| Section 22 BOCW Act: boards may sanction house-construction loans and advances | statutory power | Delhi and Haryana board pages; Ministry of Labour release (25 Mar 2021) |
| Ministry rule: DBT only, in-kind only in exceptional circumstances | rule | Ministry of Labour release (25 Mar 2021) |
| Gujarat Housing Subsidy: Rs 30,000 a year for five years into a home loan account (loan up to Rs 15 lakh) | loan-linked subsidy | Gujarat board document (undated; cites a 29/06/2020 resolution) |
| Punjab housing interest subsidy (6.5% on Rs 6 lakh for 20 years; another document says one third of the interest) | loan-linked subsidy | two undated Punjab board documents |
| Assam refundable interest-free advance (Rs 3 lakh house, Rs 5 lakh flat, Rs 2 lakh land) | loan | Assam Labour Welfare page, last updated 03 Jul 2024 |

Each fact carries `sourceUrl`, `publishedOn`/`publishedBasis`, `locator`, a short verbatim `quote` (machine-checked against the fetched text) and `lastVerifiedOn`. All records are `pending_review`.

## Rules in the engine
- The type label and the "who pays whom" line show only while the backing fact is verified; a subsidy toward a bank loan or a refundable advance is never labelled a free grant.
- A State not researched is `unverified`, not "no scheme".
- No application window is open without both dates, an official notice link, an approved review and fresh verification; none of these records has one.
- `gujaratTimeLimit` derives "one year from house registration" and "registered after 29/06/2020" from the printed Gujarat rule; it is indicative and never a decision.
- `screening` accepts only `state`, `hasHomeLoan` and `registeredYears` and returns pointers, not eligibility.

## Gaps kept as unverified
Other States; Punjab: which version is current; Assam: repayment terms, eligibility, documents; Gujarat: tracking and grievance contact; whether any State page was changed after these documents. No central grant for a worker's own house was found. Registration steps are recorded only for Punjab (age 18-60, 90 days of work, form 28, Rs 25 once and Rs 10 a month).

## Not done
UI, multilingual text, persistence, other States' rules, registration portals, e-Shram. No application link is published as open.
