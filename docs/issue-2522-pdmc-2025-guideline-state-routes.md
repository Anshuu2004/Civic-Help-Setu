# Per Drop More Crop: 2025 central guidelines and state routes, records and engine (#2522)

## What it is
Versioned, source-grounded records for the Per Drop More Crop (PDMC) drip and sprinkler subsidy built on the 2025 central operational guidelines, plus Puducherry and Tamil Nadu as state-wise routes, and a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, window states and statuses are reused from the #2492 engine (built on #2346 and #2535).

Issue #2502 is the same topic; its open pull request records the older 2017 guidelines plus Telangana and Maharashtra. The two sets do not import each other and the shared rates (55% and 45%, 5 hectares) agree.

- Data: `src/data/issue2522PdmcStateRoutesData.js`
- Engine: `src/services/issue2522PdmcStateRoutesService.js`
- Tests: `src/services/issue2522PdmcStateRoutesService.test.js` (`npx vitest run src/services/issue2522PdmcStateRoutesService.test.js`)

## Records (read on 2026-12-07)
4 records, 39 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer, machine-checked against the fetched text) and `lastVerifiedOn`.

| Record | Benefit type | Main source | Status shown |
| --- | --- | --- | --- |
| 2025 central rules: 55%/45%, GST in unit cost, 60:40, 5 ha, 7-year repeat rule, lease, allocation priority, credit is a separate loan | subsidy | 2025 guidelines (cdp.nhb.gov.in), PIB 30 Jun 2026 | Ongoing per source; applications not announced |
| 2025 central process: state portal open all year, Aadhaar registration on the portal, supplier choice, geo-tagging, QR code, third-party inspection within 60 days, 3-year after-sales, toll-free grievance number (6 numbered steps) | service | 2025 guidelines | Ongoing per source |
| Puducherry: 100% (small/marginal) and 90% (others) with State top-up; land, tubewell, minimum area; offices; documents; 5 numbered steps | subsidy | Gazette of Puducherry, 19 March 2025 | Source older than a year; not confirmed |
| Tamil Nadu TANHODA: firm-registration notice (deadline 20.11.2026, passed) and the MIMIS application listing | service | tnhorticulture.tn.gov.in | Source undated; not confirmed |

No central land-title, water or minimum-area rule was found; Puducherry's own conditions are labelled as the UT's. The Puducherry 100%/90% is a State top-up and is never shown as another state's rate. The Tamil Nadu deadline is for companies, not farmers.

## Rules in the engine
- A fact is shown only with an https official source, locator, quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days.
- An application is open only for a dated window printed on an official notice with an approved review. None for farmers was found, so every record reads `not_announced`.
- A source older than a year never makes a scheme "ongoing"; a record with an undated source is `source_undated_status_unconfirmed`.
- Each journey step lists its supporting facts; a step whose fact is withheld is marked not fully sourced.

## Not done
UI (mobile, offline view), multilingual text, persistence, rupee unit costs from the guideline annexures, empanelled supplier lists, applicant portals (not opened). Not readable: the Uttar Pradesh and Haryana horticulture portals (expired TLS certificates on the day, so nothing was read with certificate checks on), the Gujarat, Karnataka and Andhra Pradesh sites (unreachable), and every other state.
