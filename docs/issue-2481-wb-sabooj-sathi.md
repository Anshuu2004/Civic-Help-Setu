# West Bengal Sabooj Sathi bicycle distribution: records and engine (#2481)

## What it is
Two source-grounded records plus a thin engine over the shared #2492/#2346/#2535 checks. Nothing is collected or sent anywhere.

- Data: `src/data/issue2481WbSaboojSathiData.js`
- Engine: `src/services/issue2481WbSaboojSathiService.js`
- Tests: `src/services/issue2481WbSaboojSathiService.test.js` (`npx vitest run src/services/issue2481WbSaboojSathiService.test.js`)

## Records (read on 2026-12-07)
6 sourced facts, each with source URL, an explicit "not printed" date basis, locator, a verbatim quote of 25 words or fewer (machine-checked) and last-verified date.

| Record | What it states | Source | Status shown |
| --- | --- | --- | --- |
| School-mediated route (Cooch Behar district page, NIC) | Class IX to XII in Government run, aided and sponsored schools; enrolment online through the schools; the only document listed is school enrolment proof | coochbehar.gov.in (footer "Last Updated: 30.06.2022") | Source old; not confirmed as running; institution-mediated |
| BCW&TD Department notice list | A "Phase-XI" Saboojsathi bicycle procurement notice and an order titled "SARATHI", by title only | anagrasarkalyan.gov.in (no dates printed) | Source undated; not confirmed as running |

The class range, the 2022 state page and the nodal agency are already in #2461 (`wb-sabooj-sathi-bicycles`) and are cross-referenced, not repeated.

## What is NOT known
The links in the issue and the scheme portal (saboojsathi.wb.gov.in, wbsaboojsathi.gov.in) could not be reached on 2026-12-07 and are marked as not to be used. Not stated anywhere official that was read: a current-year order or phase for students, the current class range, selection stages, record correction, status tracking and grievance contact (`NOT_FOUND`). News reports of a rename to "Sarathi" and a Class VIII extension are in `UNVERIFIED_CLAIMS`; the "SARATHI" order is a scanned image whose text could not be read, so no rename is claimed (`SOURCE_CONFLICTS`).

## Rules in the engine
Reuses the #2492 rules (official https source, locator, 25-word quote, 90-day freshness, dated window with notice link, approved review for "open", source over a year old or undated is not "ongoing"). Adds the citizen view: journey, documents, source conflicts and the not-found list.

## Not done
UI, multilingual text, persistence, reviewer audit log, any working registration link, selection and tracking stages, grievance contacts.
