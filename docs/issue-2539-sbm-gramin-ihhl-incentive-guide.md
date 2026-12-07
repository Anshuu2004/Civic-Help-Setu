# SBM-Gramin individual household toilet incentive guide: records and engine (#2539)

## What it is
Versioned, source-grounded records for the Swachh Bharat Mission (Grameen) Phase II incentive for an individual household toilet, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, window states and statuses are reused from the #2492 engine (built on #2346 and #2535).

- Data: `src/data/issue2539SbmgIhhlData.js`
- Engine: `src/services/issue2539SbmgIhhlService.js`
- Tests: `src/services/issue2539SbmgIhhlService.test.js` (`npx vitest run src/services/issue2539SbmgIhhlService.test.js`)

## Records (read from official pages on 2026-12-07)
4 records, 31 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer, machine-checked against the fetched text; the guideline PDF was extracted with pdftotext) and `lastVerifiedOn`.

| Record | Benefit type | Main source | Status shown |
| --- | --- | --- | --- |
| The incentive: up to Rs 12,000, not full cost, DBT, stages, state top-up, 60:40 / 90:10 funding | incentive | Phase II guidelines 2020, FAQ, PIB 19 Feb 2020, PIB year-end review (data of 16 Dec 2025) | Ongoing per source; applications not announced |
| Eligibility (BPL and identified APL groups) and priority order, kept separate; new households only; retrofit | incentive | Guidelines section 5.1, FAQ | Ongoing per source |
| Process, evidence and portal: self-build, safe technology, geotagging, stage payment, portal listing (5 numbered steps) | service | Guidelines, SBM-G home page, Phase II sign-in page | Ongoing per source |
| Status, contacts and grievance routes | service | Guidelines, home and contact pages | Ongoing per source |

Phase II was approved for 2020-21 to 2024-25 and no extension order was found, so the incentive is shown as running per the December 2025 PIB data only, with the formal period unconfirmed. The FAQ's Phase I shares (Rs 7,200 and Rs 4,800) are not used for Phase II. The home page grievance link returned HTTP 500 and is not recorded as working. The toll-free number printed is the SBM Academy's.

## Rules in the engine
- A fact is shown only with an https official source, locator, quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days.
- An application is open only for a dated window printed on an official notice with an approved review. None was found, so every record reads `not_announced`.
- A source older than a year never makes a scheme "ongoing".
- Each journey step lists its supporting facts; a step whose fact is withheld is marked not fully sourced.

## Not done
UI (mobile, offline view), multilingual text, persistence, state SBM-G orders and state-wise steps, the Citizen's Charter, Gram Panchayat formats, the portal behind its sign-in, the grievance portal (HTTP 500), and any extension order for Phase II.
