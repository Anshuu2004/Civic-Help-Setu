# Gujarat NAMO e-Tablet scheme: source-checked record and guide logic (#2485)

## What it is
One source-grounded record plus a small pure engine for the Gujarat NAMO e-Tablet scheme (first-year college and polytechnic students). Nothing is collected or sent anywhere. Fact checks, freshness, route-status, integrity and quote checks are reused by import from the disability-device engine (#2477, built on the #2439 directory engine).

- Data: `src/data/issue2485GujaratNamoTabletData.js`
- Engine: `src/services/issue2485GujaratNamoTabletService.js`
- Tests: `src/services/issue2485GujaratNamoTabletService.test.js` (`npx vitest run src/services/issue2485GujaratNamoTabletService.test.js`)

## Record (read from official pages on 2026-12-07)
8 facts from the Knowledge Consortium of Gujarat scheme page and home page: objective, eligibility pointer, market price (Rs 8000-9000 vs Rs 1000 token), suppliers (Acer, Lenovo, no specification), scale (3 lakh students), stated budget (about Rs 200 crore, attributed to the Chief Minister), the scheme still being listed among programmes, and the notice-board check (no tablet notice). Every quote (25 words or fewer) was machine-checked against the fetched text; bytes and SHA-256 are in `FETCH_EVIDENCE`.

The scheme text is dated 29-06-2018 on the page. No current year, window, document list or registration link was found, so the record is shown as `historical_unconfirmed` and never as open. The Digital Gujarat page for the scheme says "under construction" (recorded in #2475, not repeated).

## Rules in the engine
- `namoStatus`: historical or undated or older-than-two-years scheme text is `historical_unconfirmed`; no shown fact is `unverified`; `showAsOpen` is always false.
- `contributionBreakdown`: arithmetic on the page's own figures (about 11.1% to 12.5% of market price paid), labelled derived; the government's subsidy figure is not stated.
- `selfCheck`: three fixed answers compared with the page's conditions; returns `meets_page_conditions`, `does_not_meet` or `cannot_tell`, never "eligible"; rejects free text.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not found or not readable: any current-year resolution or notice, the Directorate of Technical Education listings (no entries loaded), Gujarat Informatics tender documents (HTTP 502), myScheme (script-rendered). Document checklist, numbered application steps, verification, tracking, corrections and grievance contacts are therefore not stated. Newspaper reports that tablets were not distributed for two years are not official sources and are not recorded.
