# Per Drop More Crop micro-irrigation subsidy guide: records and engine (#2502)

## What it is
Versioned, source-grounded records for the Per Drop More Crop (PDMC) drip and sprinkler subsidy, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, window states and statuses are reused from the #2492 engine (built on #2346 and #2535).

- Data: `src/data/issue2502PerDropMoreCropData.js`
- Engine: `src/services/issue2502PerDropMoreCropService.js`
- Tests: `src/services/issue2502PerDropMoreCropService.test.js` (`npx vitest run src/services/issue2502PerDropMoreCropService.test.js`)

## Records (read from official pages on 2026-12-07)
6 records, 43 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer, machine-checked against the fetched text; the PDF was extracted with pdftotext) and `lastVerifiedOn`.

| Record | Benefit type | Main source | Status shown |
| --- | --- | --- | --- |
| Central assistance rules: 55% small/marginal, 45% others, 5 ha ceiling, 7-year repeat rule, 60:40 funding | subsidy (you pay the balance) | 2017 PDMC operational guidelines (pmksy.gov.in), PIB 30 Jun 2026 | Ongoing per source; applications not announced |
| Eligibility and priority, kept separate | subsidy | 2017 guidelines | Ongoing per source |
| Application, approved suppliers, estimate, installation, inspection, release (7 numbered steps) | service | 2017 guidelines, central portal contact page | Ongoing per source |
| Programme status: now part of PM-RKVY since 2022-23 | service | PIB 30 Jun 2026, PIB 4 Dec 2023, pmksy.gov.in | Ongoing per source |
| Telangana Micro Irrigation Project (state rates 90/80/70%, Mee-Seva or portal registration, 5 SMS stages) | subsidy | horticulture.tg.nic.in (undated page) | Source undated; not confirmed |
| Maharashtra MahaDBT listing | subsidy | mahadbt.maharashtra.gov.in (undated) | Source undated; not confirmed |

The central guideline is from 2017 and the portal's newest circular is for FY 2019-20, so the 2017 rates are not confirmed as current under PM-RKVY. No central rule sets income, age, caste, land-title or water-source conditions beyond the lease rule and the area ceiling; states may add them. Telangana's higher state rates are never shown as another state's rate.

## Rules in the engine
- A fact is shown only with an https official source, locator, quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days.
- An application is open only for a dated window printed on an official notice with an approved review. None was found, so every record reads `not_announced`.
- A source older than a year never makes a scheme "ongoing"; a record with an undated source is `source_undated_status_unconfirmed`.
- Each journey step lists its supporting facts; a step whose fact is withheld is marked not fully sourced.

## Not done
UI (mobile, offline view), multilingual text, persistence, the PM-RKVY operational guidelines, rupee unit costs from the guideline annexures, state guidelines and registration links other than Telangana and the MahaDBT listing, empanelled supplier lists, and the applicant portals (not opened).
