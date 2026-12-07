# State and UT coverage map for physical-asset welfare schemes: model and engine (#2468)

## What it is
A data model keyed by state/UT code x scheme, plus a pure, dependency-free engine that decides what each cell may be shown as. Nothing is collected or sent anywhere. Source checks, date parsing and the 90-day freshness limit are reused from the #2346 engine.

- Data: `src/data/issue2468StateUtCoverageData.js`
- Engine: `src/services/issue2468StateUtCoverageService.js`
- Tests: `src/services/issue2468StateUtCoverageService.test.js` (`npx vitest run src/services/issue2468StateUtCoverageService.test.js`)

## Statuses
| Status | When it may be shown |
| --- | --- |
| `covered` | Only with official-source evidence that was read: https official host, locator, short quote, publication date (or an explicit "not printed" basis), last-verified date within 90 days; and the quote itself names the state/UT and shows a count above zero. |
| `not_found` | The official source was read and the state/UT is absent from it, or listed with 0. This is not proof that no support exists. |
| `unverified` | Everything else: no cell, no evidence, non-official or stale source, or evidence that does not match the claim. This is the default. |

A stale cell is shown as `unverified` with reason `stale`, never as `covered`. `covered` means delivery was shown in the period stated. It does not mean the benefit is open now or that a person qualifies. The engine never returns "eligible".

## What is seeded (read on 2026-12-07)
One category: handloom looms, individual worksheds and lighting units under the National Handloom Development Programme (NHDP), Ministry of Textiles.

Source: PIB release PRID 2290320, "NATIONAL HANDLOOM DEVELOPMENT PROGRAMME", posted 28 JUL 2026, a written Lok Sabha reply. Its table "State/UT-wise details of upgraded looms & accessories, construction of worksheds, lighting units provided under NHDP during last three financial years" has 27 rows. The release does not name the three years, so the data says "last three financial years" and nothing more. The rows add up to the printed totals (48,891 looms and accessories, 4,216 worksheds, 3,749 lighting units); the test checks this.

Each of the 108 cells (36 x 3) carries source URL, publication date, locator (table caption, row, column), a quote (the printed row), the period label and the last-verified date. All cells are `pending_review`.

| Scheme | covered | not found | unverified |
| --- | --- | --- | --- |
| Upgraded looms and accessories | 22 | 14 | 0 |
| Individual workshed | 23 | 13 | 0 |
| Lighting units | 15 | 21 | 0 |

**25 of 36 states/UTs are covered for at least one of the three schemes**; 11 are not found in that source (9 states/UTs are not in the table at all: Goa, Sikkim, Delhi, Andaman and Nicobar Islands, Chandigarh, Dadra and Nagar Haveli and Daman and Diu, Ladakh, Lakshadweep, Puducherry; Jammu and Kashmir and Punjab are listed with 0 in all three columns). 0 are unverified in this category. For the other asset categories named in the issue (laptops/tablets, phones, bicycles, scooters, housing, solar) 0 of 36 are covered: none was researched, so they have no cells and would show `unverified`.

## Rules in the engine
- The list is the 28 states and 8 UTs; the model is rejected if that count is wrong, or if a cell has an unknown code, an unknown scheme or is duplicated (`validateModel`).
- Source must be https on an official host (`gov.in`, `nic.in`, `ac.in`, `edu.in`; look-alikes, shorteners and IP links refused).
- A quote may be at most 300 characters. `covered` needs a positive whole count that appears in the quote with the state name as printed (for example "Uttrakhand"). A zero-count `not_found` needs a real zero and the state name.
- `summarizeCoverage` always states the denominator (36) and that this is past delivery. `printableCoverage` gives plain-text lines with source and dates for low-bandwidth use.

## Update workflow
1. Open the official page, copy only what it prints, set `lastVerifiedOn` to the day checked, keep `publishedOn` as printed or give a `publicationBasis`.
2. Add schemes and cells in the data file; run `validateModel` and the tests. A second person reviews before `reviewStatus` is changed.
3. Re-verify at least every 90 days.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual text, persistence and a reviewer audit log. State-specific schemes (laptops, tablets, phones, bicycles, scooters, housing, solar) are not researched. The DC (Handlooms) state-wise beneficiary lists on handlooms.nic.in were found but not read into this model. Per-state application routes, eligibility, benefit values and grievance contacts are not recorded here (see the #2535 handloom/handicraft records for the central scheme). The 28 + 8 list is the standard list and was not cross-checked against a separate official page in this change.
