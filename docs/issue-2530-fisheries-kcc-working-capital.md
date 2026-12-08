# Fisheries Kisan Credit Card: working-capital journey (#2530)

## What it is
Source-grounded records and a small offline engine for how a Kisan Credit Card (KCC) works as bank credit for fishers and fish farmers: facility structure, how the limit is assessed, collateral and documents, repayment and renewal, how interest subvention reaches the borrower, and how to complain. A KCC is a repayable bank loan, not a grant. Nothing is collected or sent anywhere. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2530FisheriesKccWorkingCapitalData.js`
- Engine: `src/services/issue2530FisheriesKccWorkingCapitalService.js`
- Tests: `src/services/issue2530FisheriesKccWorkingCapitalService.test.js` (`npx vitest run src/services/issue2530FisheriesKccWorkingCapitalService.test.js`)

## How this differs from #2510
Open PR #2617 (for #2510) covers eligibility, the printed limits, the 7% / 4% terms and the bank-led route from PIB releases and the Department of Fisheries Annual Report 2024-25. This work reads different primary documents from the Reserve Bank of India and does not import or repeat that file. It cross-references #2510 as text only.

## Records (read on 2026-12-07)
7 records, 49 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source | Status shown on 2026-12-07 |
| --- | --- | --- |
| Facility structure; how a KCC differs from a term loan (six-year composite, revolving short-term part, investment part) | RBI KCC Directions, 19 Jun 2026 (commercial banks, RRBs, rural co-operative banks) | Not yet in force (applies to loans sanctioned from 1 Jan 2027) |
| How the working-capital limit is assessed (scale of finance, drawing power, outside-KCC rule) | RBI Directions 2026; RBI letter 4 Feb 2019 | Not yet in force |
| Collateral, documents and charges | RBI Directions 2026 | Not yet in force |
| Operation, repayment, review and renewal | RBI Directions 2026; RBI letter 4 Feb 2019 | Not yet in force |
| Interest subvention mechanics and limits | RBI circular 13 Jan 2026 (MISS 2025-26) | Ended period, continuation unconfirmed (not current) |
| OLD 2018-19 / 2019-20 subvention | RBI circular 26 Aug 2019 | Historical, never current |
| Complaint route (bank first, then RBI Ombudsman) | RBI Integrated Ombudsman Scheme 2026 FAQ | No period stated |

## Points worth knowing
- The June 2026 Directions add an investment-credit part to a KCC. The 2019 RBI letter described fisheries KCC as working capital only. Both are recorded and the difference is flagged.
- The 13 January 2026 RBI circular sets, for 2025-26, an overall Rs 3 lakh base with a Rs 2 lakh sub-limit for borrowers who do only allied activities, and crop credit counts first. This settles a point left open in #2617 for 2025-26. It says nothing for 2026-27, and no 2026-27 circular was found.
- The subvention goes to the lender; the lender files claims. The borrower files none.

## Engine additions
`rulesForSanctionDate`, `subventionBase` (reproduces the circular's five illustrations), `collateralNote`, `complaintTimeline` (30-day and 90-day dates), `journeyOutline`, `printableGuide`. The RBI host is added to the accepted official domains because the #2346 list has government domains only.

## Rules enforced
- Facts shown only with an official https source, locator, short quote, date or basis, and a last-verified date within 90 days.
- Records under the June 2026 Directions show as `not_yet_in_force` until 1 January 2027; the 2025-26 subvention record is `period_ended_continuation_unconfirmed`; the 2019 record is `superseded_historical`. None is called current.
- No application window is shown as open; every record is `pending_review`.

## Not covered
UI, multilingual text, persistence. Not read: the DAHD KCC guideline and leaflet PDFs (the static links returned "not found"), the DFS standard operating procedure of 24 September 2021 (not located), any 2026-27 subvention notice, the Department of Fisheries KCC page, a fisheries-specific document list, the bank's own grievance contact, and scale-of-finance figures for any State.
