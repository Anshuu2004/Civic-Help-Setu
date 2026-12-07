# PM Ujjwala Yojana LPG connection support: records and engine (#2488)

## What it is
Versioned, source-grounded records for PM Ujjwala Yojana (PMUY), plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, window states and statuses are reused from the #2492 engine (itself built on #2346 and #2535). The core eligibility rules and document list are already in the #2465 questionnaire (`pmuy-lpg-connection`) and are not repeated.

- Data: `src/data/issue2488PmujLpgData.js`
- Engine: `src/services/issue2488PmujLpgService.js`
- Tests: `src/services/issue2488PmujLpgService.test.js` (`npx vitest run src/services/issue2488PmujLpgService.test.js`)

## Records (read from official pages on 2026-12-07)
6 records, 32 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer, machine-checked against the fetched text) and `lastVerifiedOn`.

| Record | Benefit type | Sources | Status shown |
| --- | --- | --- | --- |
| What the connection includes | in-kind (deposit-free connection, free first refill and stove) | pmuy.gov.in home, About, FAQ; PIB 8 Aug 2025 | Ongoing per source; applications not announced |
| Who can and cannot get a connection | in-kind | About, FAQ | Ongoing per source |
| How to apply, KYC, installation check (5 numbered steps) | service | FAQ, e-KYC, ujjwala2 page | Ongoing per source |
| Rs 300 refill subsidy approved for FY 2025-26 (up to 9 refills) | subsidy | PIB 8 Aug 2025 | Historical |
| Rs 300 on the first four refills a year (PIB 7 Jun 2026) | subsidy | PIB 7 Jun 2026 | Ongoing per source; FY 2026-27 decision not read |
| Status, corrections, missing subsidy, helplines | service | FAQ, home footer | Ongoing per source |

Two PMUY portal pages print different cash-assistance figures (2050 on the home page, Rs. 1600 on About, for a 14.2 kg connection). Both are recorded and the conflict is stated, not resolved. The beneficiary pays nothing for the connection either way (the FAQ notes a possible state stamp fee and a Rs 20 charge at a CSC).

## Rules in the engine
- A fact is shown only with an https official source, locator, quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days. Otherwise it is withheld.
- An application is open only for a dated window printed on an official notice with an approved review. PMUY prints no window, so every record reads `not_announced`.
- A record marked historical is never current; a source older than a year never makes a scheme "ongoing".
- Each journey step lists its supporting facts; a step whose fact is withheld is marked not fully sourced.

## Not done
UI (mobile, screen-reader, offline view), multilingual text, persistence, direct registration links (the oil-company application forms were not opened, so only the PMUY portal and FAQ links are listed as information links), the PMUY Contact Us page (under maintenance on the day), form PDFs and any FY 2026-27 subsidy decision.
