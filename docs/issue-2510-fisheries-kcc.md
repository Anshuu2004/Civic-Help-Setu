# Fisheries Kisan Credit Card: working-capital eligibility and application (#2510)

## What it is
Source-grounded records for the Kisan Credit Card (KCC) for fishers and fish farmers, plus a pure, dependency-free engine. A KCC is a repayable bank loan for working capital, not a grant. Nothing is collected or sent anywhere. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2510FisheriesKccData.js`
- Engine: `src/services/issue2510FisheriesKccService.js`
- Tests: `src/services/issue2510FisheriesKccService.test.js` (`npx vitest run src/services/issue2510FisheriesKccService.test.js`)

## Records (read from official documents on 2026-12-07)
5 records, 21 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source | Status shown on 2026-12-07 |
| --- | --- | --- |
| Who can apply (inland, marine, SHG/JLG/women groups, licence and ownership or lease) and which working-capital costs are covered | PIB 2 Jul 2019; Department of Fisheries Annual Report 2024-25 | No period stated |
| Limits: collateral-free Rs 2 lakh from 1 Jan 2025; Rs 5 lakh limit under MISS (Budget 2025-26); subvention cap Rs 2 lakh vs Rs 5 lakh flagged as not settled | PIB 25 Mar 2025, PIB 11 Mar 2026, DoF Annual Report | Ended period, continuation unconfirmed (not current) |
| Interest: 7%, 1.5% upfront subvention to lender, 3% prompt repayment incentive, effective 4%; 2019 terms marked OLD | PIB 25 Mar 2025, PIB 11 Mar 2026, PIB 2 Jul 2019 | Ended period, continuation unconfirmed (not current) |
| How to apply: bank branch, CSC help, Kisan Rin / JanSamarth digitisation | DoF Annual Report, PIB 11 Mar 2026 | No period stated |
| Grievance cell and reach figures | DoF Annual Report, PIB 25 Mar 2025 | No period stated |

## Engine
`checkLoanAmount` (bands against the printed Rs 2 lakh and Rs 5 lakh figures), `interestIllustration` (one-year simple interest at 7% / 4% for up to Rs 2 lakh only), `applicationOutline` (7 numbered bank-led steps, each tied to a record or marked not read), `indicativeMatches` (fixed activities; buying a boat or pond is not working capital), `listRecords`, `evaluateRecord`, `printableGuide`.

## Rules enforced
- Facts shown only with an official https source, locator, short quote, date or basis, and a last-verified date within 90 days.
- Rates tied to 2025-26 with no continuation source read are `period_ended_continuation_unconfirmed`, never current.
- No application window is shown as open; every record has `selfRegistration: not_found` and `status: not_announced`.

## Not covered
UI, multilingual text, persistence. Not read: the Department of Fisheries KCC page and any 2026-27 notice on fisheries subvention (script-rendered pages), the RBI letter of 4 Feb 2019, the DFS SOP of 24 Sep 2021, a fisheries-specific document list, the bank's grievance contact and any status tracking page.
