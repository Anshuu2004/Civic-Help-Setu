# National Bioenergy Programme: household and community biogas support, records and engine (#2517)

## What it is
Six source-grounded records, 32 State agency rows and a pure, dependency-free engine. It separates household biogas assistance from medium and community plants and from commercial waste-to-energy projects, and states plainly that the Phase-I programme period ended on 31 March 2026 with no continuation found. Nothing is collected or sent. Fact checks, programme status and diffs are reused from the #2535 and #2346 engines; the State list is reused from #2465.

- Data: `src/data/issue2517NationalBioenergyBiogasData.js`
- Engine: `src/services/issue2517NationalBioenergyBiogasService.js`
- Tests: `src/services/issue2517NationalBioenergyBiogasService.test.js` (`npx vitest run src/services/issue2517NationalBioenergyBiogasService.test.js`)

## Records (read on 2026-12-07), 42 facts plus 32 agency rows
| Record | Benefit type | Main facts | Status on 2026-12-07 |
| --- | --- | --- | --- |
| `nbp-programme-status` | service | Phase-I FY 2021-22 to 2025-26, Rs 858 crore, three sub-schemes, new waste-to-energy and biomass applications closed 31 Dec 2025, Phase II pending, GOBARdhan successor | period ended, continuation not confirmed |
| `nbp-household-biogas` | subsidy | 1-25 cubic metre plants: own space, feedstock and own share; Rs 9,800 to 70,400 per plant by size and category; toilet, slurry-filter, turn-key fee; paid after commissioning; PIA acts only after a target is allocated | period ended, continuation not confirmed |
| `nbp-medium-community-biogas` | subsidy | above 25 to 2500 cubic metres, per-kW ceilings, 20% special incentive, PIA submits, reimbursement, 8-day test | period ended, continuation not confirmed |
| `nbp-waste-to-energy-commercial` | subsidy (developers) | boundary at 2500 cubic metres, Rs 0.25 crore per 12,000 cubic metres, exclusions, portal closed 31 Dec 2025 | period ended; window closed |
| `nbp-gobardhan-cbg-scheme` | subsidy (producers) | Cabinet 6 Aug 2026, FY 2026-27 to 2035-36, capital assistance up to Rs 2 crore per tonne a day, credit guarantee, registration portal; not a household plant subsidy | in stated period; no window announced |
| `nbp-state-pias-and-help` | service | MNRE Biogas Division address and email as printed; 32 State and UT agency names | no period claim |

Sources: MNRE administrative approval of 2 November 2022 and Biogas Programme guidelines, the 10 May 2023 corrigendum (biogas.mnre.gov.in), the biogas portal about and help-desk pages (undated), Waste to Energy guidelines November 2022 (gobardhan.sbm.gov.in), the Bio-Urja portal (undated) and PIB document of 6 August 2026. Every quote was checked by script against the fetched text; each agency row was checked against its numbered line in the help-desk text.

## Engine
- A fact is shown only with an official https source, locator, quote, valid dates and verification within 90 days; stale facts are withheld.
- Period-ended records are `period_ended_continuation_unconfirmed` and never shown as current. No record shows an open window; the commercial route is `closed`.
- `classifyPlantSize` splits at 25 and 2500 cubic metres a day, `routeFinder` takes a fixed scale and returns the record and status, `cfaTable` returns the printed Table-I amounts with the band caveat, `piaForState` returns the printed agency for a listed State. None returns "eligible".

## Not done
No UI, multilingual text, persistence or live portal status. Whether household targets were allocated for 2025-26 or 2026-27 is unknown (the allocation file is a scanned image). The Table-I size bands are printed with the pre-April 2023 labels and a corrigendum relabels them, so the band must be confirmed with the State agency. No State top-up order, no GOBARdhan operational guideline and no registration link are included.
