# National student asset-benefit directory: records, filters and comparison engine (#2461)

## What it is
Versioned, source-grounded records for State student schemes that give a bicycle, scooty, tablet or smartphone, plus a pure, dependency-free engine that filters, compares and decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2461StudentAssetData.js`
- Engine: `src/services/issue2461StudentAssetService.js`
- Tests: `src/services/issue2461StudentAssetService.test.js` (`npx vitest run src/services/issue2461StudentAssetService.test.js`)

This work stands alone. It overlaps in spirit with #2439 (asset benefits generally) and shares the "viral free laptop" warning record, but no module is shared, so either PR can merge without the other.

## Records (read from official pages on 2026-12-07)
| Record | Source | What is recorded |
| --- | --- | --- |
| Tamil Nadu free bicycles, Class 11 | bcw.tn.gov.in (Directorate of Backward Classes Welfare) | who qualifies, "irrespective of parental income", free-bus-pass and hostel rules. No application route, year or dates on the page. |
| West Bengal Sabooj Sathi | wb.gov.in schemes page, "Last updated on: 2nd May, 2022" | Class IX to XII in government, aided and sponsored schools; nodal agency. Flagged as an old source; the portal wbsaboojsathi.gov.in named by a search result was unreachable and is flagged. |
| Bihar Mukhyamantri Balika Cycle Yojana | betastate.bihar.gov.in women-empowerment page | one-time Rs 3000 aid for Class 9 girls, started 2007. No route, department or conditions on the page. |
| Rajasthan Kalibai Bheel Scooty | hte.rajasthan.gov.in rules page (Hindi, quoted verbatim) | free scooty, 65% RBSE / 75% CBSE Class 12 marks, first-year degree, income below Rs 2,50,000, documents, SSO online route and college verification. No dates. |
| Uttar Pradesh DigiShakti tablets and smartphones | digishakti.up.gov.in FAQ and About pages | academic year 2021-22 only; no student application, institutions supplied data; shown as closed. |
| Viral "National Student Laptop Scheme 2026" | newsonair.gov.in 2026-01-12; PIB 2025-12-19 | not a scheme; PIB Fact Check says none was announced; reporting channels. |

Each fact has `value`, a verbatim `quote`, a `locator`, `sourceUrl`, `publishedOn` (null plus `publishedNote` when no date is printed) and `lastVerifiedOn`. Every record is `pending_review` and lists what was `notRead`.

## Engine
- Source rules, 90-day freshness, route statuses (`open`, `ongoing`, `upcoming`, `closed`, `institution_mediated`, `not_announced`, `unverified`, `stale`, `invalid`, `not_a_scheme`) work as in the #2439 design. Additionally a source whose own date is over 2 years old can never show as open or ongoing, and an ended financial/academic-year cycle is `closed`.
- `listRecords` filters by asset, state, benefit form, class/course level, gender and institution type. A record that does not state a dimension is kept, not hidden.
- `compareRecords` builds a 2 to 4 record side-by-side table from shown facts only; a missing, stale or unsourced fact reads "Not confirmed by the official source that was read", never a blank that could look like "no condition". Cells keep source, locator and dates; route status, year, old-source and flagged-link markers are listed per record.
- Links carry recorded health checks; unreachable links are flagged and no apply link is offered for them.
- `searchRecords` refuses Aadhaar-, phone-, email-, OTP- or account-number-like text. Every view carries the fraud warning.

## Update workflow
Copy only stated facts with a short verbatim quote and locator, set `lastVerifiedOn`, record link checks, bump `version`, run `diffRecords`, get a second reviewer before changing `reviewStatus`, and re-verify at least every 90 days.

## Not done
UI (filter and comparison screens, mobile layout), multilingual text, persistence and reviewer audit log, automated link checking, and most State schemes (laptop schemes, Gujarat, Assam, Karnataka, Odisha and others; the Gujarat official page could not be reached). Application dates, status tracking and grievance contacts are missing for most records because the pages read do not state them. The myScheme index was not used as a source.
