# PMFME SHG seed capital for food-processing tools: records and engine (#2512)

## What it is
Versioned, source-grounded records for PMFME seed capital for self-help group (SHG) members engaged in food processing, the contrast with the individual credit-linked subsidy, and the scheme period, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, programme status and version diffs are reused from the #2535 and #2346 engines, with the 25-word quote limit added.

- Data: `src/data/issue2512PmfmeSeedCapitalData.js`
- Engine: `src/services/issue2512PmfmeSeedCapitalService.js`
- Tests: `src/services/issue2512PmfmeSeedCapitalService.test.js` (`npx vitest run src/services/issue2512PmfmeSeedCapitalService.test.js`)

## Records (read from official sources on 2026-12-07)
3 records, 25 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote was machine-checked against the fetched text.

| Record | Covers | Sources |
| --- | --- | --- |
| SHG seed capital | Rs 40,000 per member for working capital and small tools (Rs 4 lakh per SHG cap on the MoFPI page only), grant to the federation then a repayable loan to members, eligibility kept apart from priority, details collected by the federation, 1-day training, resource-person handholding, women and progress | PMFME Scheme Guidelines PDF (Para 5.3); MoFPI scheme page; PIB 12 Dec 2025 and 22 May 2026 |
| Individual credit-linked subsidy | 35% up to Rs 10 lakh per unit, 10% own contribution, existing units only, subsidy credited after three years if the loan stays standard, SHG federation capital investment grant, no fee | Guidelines Para 4 and 5.3.4; PMFME FAQ (7 Dec 2021) |
| Scheme period and status | guidelines 2020-21 to 2024-25; "extended till September 2026" (PIB 22 May 2026); no new measures after August 2025 (PIB 12 Dec 2025); a PIB backgrounder says 2025-26 (conflict shown) | Guidelines Para 1.4.1; PIB |

## Status on 2026-12-07
The newest source read says the scheme was extended only till September 2026 and none says it continues. The engine therefore shows every record as `period_ended_continuation_unconfirmed` and never as current. `periodEndsOn` is 2026-09-30 because the source gives only the month; any day in September gives the same status today.

## Rules in the engine
- A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates or an explicit basis, and verification within 90 days.
- A programme is `continued_per_official_source` only with an official source that says so; this scheme has none.
- `compareSeedCapitalAndSubsidy` puts the two benefits side by side with the facts behind each row, dropping a side whose facts cannot be shown.
- `applicationJourney` gives seven sourced steps, starting with a check that the scheme is still running.
- `selfCheck` takes three fixed choices, rejects anything else and never says "eligible".

## Not done
UI, multilingual explanations, persistence, reviewer audit log and any application link. Not read: the PMFME portal pages (script-driven), State Nodal Agency contacts and the District Resource Person list (linked on the MoFPI page, not opened), and any State Rural Livelihoods Mission page. No revised guidelines, member application form, document checklist or utilisation-certificate format was found.
