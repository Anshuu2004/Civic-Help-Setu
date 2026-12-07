# PM-KUSUM component-wise solar pump eligibility: records and pathway finder (#2499)

## What it is
Six source-grounded eligibility records and a pure, dependency-free engine. It explains how the conditions differ between Component B (stand-alone pump), Component C (individual pump and feeder level) and Component A (power plants), separates priority from eligibility, shows the State-aware 50% central-share rule, and offers a non-binding pathway finder. Nothing is collected or sent. Fact checks, programme status and diffs are reused from the #2535 and #2346 engines; the State list is reused from the #2465 entry.

- Data: `src/data/issue2499PmKusumEligibilityData.js`
- Engine: `src/services/issue2499PmKusumEligibilityService.js`
- Tests: `src/services/issue2499PmKusumEligibilityService.test.js` (`npx vitest run src/services/issue2499PmKusumEligibilityService.test.js`)

Scope split with the sibling issues: this is eligibility and exclusions. The overview and funding split are #2489; the per-State application routes are #2519.

## Records (read on 2026-12-07), 32 facts
| Record | Main facts |
| --- | --- |
| `elig-b-standalone-pump` | farmers, WUAs and clusters; irrigation purpose; land must not have a grid pump; diesel replacement and new pumps; no new pump in a dark zone; 7.5 HP cap; sizing; 5 HP per person for groups |
| `elig-c-individual-pump-solarisation` | needs an existing grid-connected pump; up to 7.5 HP; solar up to 2x kW; dark-zone rule; pumps solarised before sanction not considered |
| `elig-c-feeder-level-solarisation` | State-led, farmer does not apply; land lease |
| `elig-a-power-plant` | who, own land preferably within 5 km of a sub-station, land type |
| `elig-state-rate-areas` | the 14 States and UTs with 50% central share; State allocation depends on State demand |
| `elig-priority-and-exclusions` | small-farmer and micro-irrigation priority (not eligibility), pre-installed systems excluded, agency-level duplicate-funding certificate |

Sources: pmkusum.mnre.gov.in guideline PDF (no date printed; original 2019 text), PIB FAQ 17 June 2022, PIB 13 Nov 2020, the 2024 MNRE annexure on PIB (no printed date), MNRE training slides (no date printed) and Lok Sabha Unstarred Question 1613 of 29 July 2026 (sansad.in). Every quote was checked by script against the fetched text.

## Gaps stated to the reader
No income limit, caste or category condition, age limit or land-size limit was found in the documents read; the dark-zone definition and State eligibility orders were not read. The engine prints this note with every record and finder result so a gap is not read as "no condition".

## Engine
- Facts shown only with an official https source, locator, quote, valid dates and verification within 90 days; `sansad.in` is accepted as Parliament's own site.
- No record shows an open window and none gives a registration link.
- `suggestPathways({ applicantType, pumpNow, zone })` accepts three fixed-list answers, returns `may_be_relevant`, `conditional` or `not_matching` with the sourced reason, and never "eligible". `centralShareArea(state)` returns 50% or 30% for a listed State name.

## Not done
No UI, multilingual text, persistence, live portal status, State eligibility orders or the 2026 comprehensive guideline (its notice page returned HTTP 404). Amendments after the 2019 text may change details.
