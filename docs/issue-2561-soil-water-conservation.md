# Soil and water conservation support for small and marginal farmers: WDC-PMKSY 2.0 (#2561)

## What it is
Source-checked records and a small engine for central support to soil and water conservation works on farmers' land under the Watershed Development Component of PMKSY (WDC-PMKSY 2.0, Department of Land Resources). Fact checks, programme status and version diffs are reused from the #2535 engine (which reuses #2346). Nothing is collected or sent.

- Data: `src/data/issue2561SoilWaterConservationData.js`
- Engine: `src/services/issue2561SoilWaterConservationService.js`
- Tests: `src/services/issue2561SoilWaterConservationService.test.js`

## Records (read 2026-12-07)
6 records, 23 sourced facts plus one continuation fact, all `pending_review`. Every quote (25 words or fewer) was machine-checked against the fetched text.

| Record | Benefit type | Main source |
| --- | --- | --- |
| Scheme status: DoLR, 2021-22 to 2025-26, what is known after | service | User manual; pmksy.gov.in About page; PIB 17 Jun 2026 |
| Works (field bunds, contour and graded bunds, terracing, land levelling, farm ponds, check dams) and unit cost Rs 22,000 / 28,000 per ha | in-kind | WDC-PMKSY 2.0 Guidelines (2021) paras 19.2, 7.2, 20.6 |
| How a village and farmer are reached: area project, Gram Sabha, district Watershed Cell, State nodal agency | service | Guidelines paras 10.1, 13, 16, 20.6.2; portal Contact Us |
| Farmer contribution: 10% (general) or 5% (SC/ST, small and marginal) of works on private land; 20% / 10% for individual livelihood activities | in-kind | Guidelines paras 26.1, 26.8, 26.9 |
| Technical survey, approved estimates, maintenance of private works | service | Guidelines (resource inventory, PWDP, Schedules of Rates, WDF annexure) |
| MGNREGS convergence boundary (MGNREGA stated repealed from 1 Jul 2026) | service | Guidelines para 6.0; PIB FAQ 11 May 2026 |

## Rules
- The guideline period ended with 2025-26. A PIB release of 17 June 2026 says the Department is implementing WDC-PMKSY 2.0, so the records are `continued_per_official_source` with the caveat that no 2026-27 approval or revised guideline was read. The MGNREGS record is `period_ended_continuation_unconfirmed` and never shown as current.
- No individual application form, fee, document list or "apply before work" rule is described in the guidelines read, and the records say so. The warnings tell farmers not to start or pay for works expecting a refund.
- `contributionFor` accepts fixed activity and category choices and an optional numeric estimate; it returns the printed percentage, `null` where the text is silent (small or marginal non-SC/ST farmers on individual livelihood activities), and a labelled arithmetic illustration. `individualActivityCapPerHa` doubles the unit cost norm as para 26.9 states. `officeLadder` lists the offices the guidelines name.
- Stale facts (more than 90 days) are withheld.

## Not done
UI, multilingual text, persistence, State schedules of rates and State soil-conservation schemes (State agriculture departments were not researched), the Viksit Bharat G RAM G Act work lists, State watershed office directories, a grievance route specific to this scheme (none was found), and any individual application link. Per Drop More Crop equipment subsidies are separate (see the #2502 and #2522 pull requests) and are only cross-referenced here as text.
