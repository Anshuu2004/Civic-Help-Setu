# PM Surya Ghar household subsidy, vendor choice and application journey: records and engine (#2487)

## What it is
Four source-grounded records and a pure, dependency-free engine for the PM Surya Ghar: Muft Bijli Yojana household route. Nothing is collected or sent. Fact checks, programme status and version diffs are reused from the #2535 and #2346 engines.

- Data: `src/data/issue2487PmSuryaGharHouseholdData.js`
- Engine: `src/services/issue2487PmSuryaGharHouseholdService.js`
- Tests: `src/services/issue2487PmSuryaGharHouseholdService.test.js` (`npx vitest run src/services/issue2487PmSuryaGharHouseholdService.test.js`)

The existing #2439 directory record and #2465 questionnaire entry (`pm-surya-ghar-rooftop-solar`) are referenced, not repeated. This work adds what those records say was not read.

## Records (read on 2026-12-07), 29 facts
| Record | Benefit type | Main facts |
| --- | --- | --- |
| `psg-household-cfa` | subsidy | period to 31 Mar 2027, eligibility, exclusions (non-residential, off-grid, non-DCR modules, once only), Rs 30,000 and Rs 18,000 per kWp (Rs 33,000 and Rs 19,800 special-category States), cap at 3 kWp, State top-up, loan, 15-day processing |
| `psg-vendor-registration` | service | portal-registered vendor only, State or national registration, vendor profile and rating, 5-year free maintenance, de-registration, agreement |
| `psg-application-journey` | service | apply, feasibility (up to 10 kW deemed accepted), install and photographs, DISCOM inspection, meter, e-token, the 1 crore active-application limit |
| `psg-grievance-and-status` | service | portal, app and call centre routes, 30-day target, call centre 15555, billing forum, July 2026 progress figures |

Sources: MNRE guideline PDF "Guidelines for PM-Surya Ghar: Muft Bijli Yojana, Central Financial Assistance to Residential Consumers" (no publication date printed), Lok Sabha Unstarred Question 1698 answered 29 July 2026 (sansad.in), PIB release 28 July 2026. Every quote was checked by script against the fetched text.

## Engine
- Fact shown only with an https official source, locator, quote, valid dates and verification within 90 days; otherwise `unverified` or `stale`. `sansad.in` (Parliament's own site) is accepted as an extra host.
- No record shows an open window: all carry `windowStatus: 'not_announced'` and no registration link. The guideline limits the portal to 1 crore active applications, so openness must be checked on the portal.
- `applicationJourney`, `vendorChecklist`, `listRecords`, `printableGuide`: output carries source, locator and dates; unsourced steps are withheld when facts go stale.
- `estimateCfa({ capacityKWp, region })`: applies the printed per-kWp rates, caps at 3 kWp, rejects any other field. It is illustrative arithmetic, never an eligibility decision.

## Not done
No UI, no multilingual text, no persistence, no live portal status (the portal blocks automated requests), no State subsidy orders, no vendor-registration procedure (REC guideline not read), no document checklist beyond what the guideline names. The July 2025 MNRE amendment notice could not be read, so rates should be re-checked against it.

## Update workflow
Copy only stated facts with a verbatim quote and locator, set `lastVerifiedOn`, bump `version` and `history`, run `diffRecords`, have a second person review before changing `reviewStatus`. Re-verify at least every 90 days and before 31 March 2027.
