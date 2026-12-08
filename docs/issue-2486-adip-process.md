# ADIP assistive-device process: source-checked records and guide logic (#2486)

## What it is
Two source-grounded records and a small pure engine for how assistive devices reach a person under the national ADIP scheme: implementing agencies, the four request routes (district camps, agency headquarters, mobile app, ARJUN portal), assessment before fitting, travel and boarding payments, follow-up and the scheme's own stated period. Nothing is collected or sent anywhere. Fact checks, freshness, route status, the scheme-period check, integrity and quote checks are reused by import from the disability-device engine (#2477, built on the #2439 directory engine).

- Data: `src/data/issue2486AdipProcessData.js`
- Engine: `src/services/issue2486AdipProcessService.js`
- Tests: `src/services/issue2486AdipProcessService.test.js` (`npx vitest run src/services/issue2486AdipProcessService.test.js`)

## Records (read from official sources on 2026-12-07)
21 facts. Each has a source URL, locator, quote of 25 words or fewer (machine-checked against the fetched text), a date or an explicit basis, and last-verified 2026-12-07. SHA-256 and sizes of the fetched files are in `FETCH_EVIDENCE`.

| Record | Source |
| --- | --- |
| ADIP scheme, revision of 26 Sep 2024 (19 facts: agencies, routes, camps, 6-month expectation, repair, maintenance, travel, boarding, surgery norms, top-up funding, data upload, helpline, women share, stated period) | DEPwD Office Memorandum 26.09.2024 and the DEPwD ADIP pages |
| 2024-25 grantee agencies list (2 facts) | DEPwD list, listed on the department page as 09/12/2025 |

The eligibility, income bands, documents and repeat rule are already in #2439, #2465 and #2466 and are not repeated. This data reads the later 26 September 2024 revision rather than the 2 April 2024 text used earlier.

## Rules in the engine
- The scheme text's own period ended on 31 March 2026 and no continuation order was found, so the route is stale or unverified and never shown as open.
- `routeOptions` lists the four routes, none open. `sixMonthTarget` turns a registration date into the text's six-month expectation (app and portal requests only) and reports days left or overdue.
- `travelAndBoardingCeiling` gives the ceilings the text allows (Rs 250 travel per person; Rs 100 a day boarding for 15, 5 or 5 days, only up to Rs 22,500 monthly income) and says it is not a promise.
- `campSignsCheck` compares fixed yes/no answers with the signs the text says a camp shows. It never certifies a camp, and a fee request is flagged separately.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not found: any 2026-31 continuation order, camp dates and locations, the ARJUN form (login needed) and mobile app, status tracking and appeal steps. ALIMCO's own site is not an official-domain match for the engine and was not recorded.
