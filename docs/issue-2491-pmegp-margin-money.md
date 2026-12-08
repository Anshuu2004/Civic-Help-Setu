# PMEGP asset purchase and margin-money subsidy: records and engine (#2491)

## What it is
Versioned, source-grounded records for the Prime Minister's Employment Generation Programme (PMEGP), plus a pure, dependency-free engine that decides what may be shown and illustrates how a project cost divides between own contribution, bank loan and the subsidy held for three years. Nothing is collected or sent anywhere. Fact checks, record status and version diffs are reused from the #2492, #2535 and #2346 engines.

- Data: `src/data/issue2491PmegpMarginMoneyData.js`
- Engine: `src/services/issue2491PmegpMarginMoneyService.js`
- Tests: `src/services/issue2491PmegpMarginMoneyService.test.js` (`npx vitest run src/services/issue2491PmegpMarginMoneyService.test.js`)

PMEGP is shown as a credit-linked subsidy: a bank loan pays for the project and the margin money is held in a locked account for 3 years. It is not free machinery.

## Records (read from official sources on 2026-12-07)
3 records, 29 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote was machine-checked against the fetched text.

| Record | Covers | Sources |
| --- | --- | --- |
| New-unit conditions | age, no income ceiling, VIII pass above Rs 10/5 lakh, new projects only, capital expenditure needed, land excluded, shed/rent for 3 years, one per family, Udyam, negative list, trading and transport limits | pmegp.msme.gov.in portal and terms page |
| Subsidy, cost and lock-in | 25/15% general and 35/25% special rural/urban, Rs 50 lakh manufacturing and Rs 20 lakh service caps, 5%/10% own contribution, bank share, bank appraisal, EDP training and exemption, 3-year lock-in, second loan, committee view that the ceiling is outdated (a recommendation only) | PIB 1 Aug 2024 and 11 Mar 2026; MSME booklet 2025-26; portal terms |
| Application and grievance | online route, offline form (conflict shown), caution notice, signboard, grievance aim of 48 hours, BE 2026-27 allocation | portal terms and home; MSME booklet; PIB 11 Mar 2026 |

## Rules in the engine
- A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days. Otherwise it is withheld.
- No window is recorded; nothing is shown as open. `ongoing_per_source` means a dated source (11 Mar 2026) describes the scheme as running, not that applications are open or that a bank will lend.
- `illustrateCostSplit` takes a number and three fixed choices, uses rates only while the facts they come from can be shown, and returns no figure otherwise.
- `selfCheck` takes five fixed choices, rejects anything else and never says "eligible".

## Not done
UI, multilingual explanations, persistence, reviewer audit log and any direct application link. The KVIC e-portal named in the issue (kviconline.gov.in) and the revised guidelines of 07-12-2023 hosted there could not be reached from the fetching machine (DNS lookup failed repeatedly), so nothing was taken from them; the exact EDP duration per project size, the document checklist, helpdesk numbers and the notification list (loaded by the portal after the page opens) are therefore not recorded. Whether a "PMEGP 2.0" portal is live was not found.
