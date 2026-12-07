# PM-KUSUM solar pump and agriculture solarisation overview: records and engine (#2489)

## What it is
Five source-grounded records and a pure, dependency-free engine that explain what each PM-KUSUM component supports, who runs it, who pays what, and what the scheme does not promise ("not a guaranteed free pump"). Nothing is collected or sent. Fact checks, programme status and diffs are reused from the #2535 and #2346 engines.

- Data: `src/data/issue2489PmKusumSolarisationData.js`
- Engine: `src/services/issue2489PmKusumSolarisationService.js`
- Tests: `src/services/issue2489PmKusumSolarisationService.test.js` (`npx vitest run src/services/issue2489PmKusumSolarisationService.test.js`)

Scope split with the sibling issues: this is the overview and cost split. Component-by-component eligibility tests are #2499 and per-State application routes are #2519. The #2465 questionnaire entry `pm-kusum-component-b-solar-pump` is referenced, not repeated.

## Records (read on 2026-12-07), 40 facts
| Record | Benefit type | Main facts |
| --- | --- | --- |
| `kusum-a-decentralised-plants` | income | 500 kW to 2 MW plants, who may set them up, land, DISCOM invitation and bidding, 25-year power agreement, central incentive goes to the DISCOM, processing fee cap |
| `kusum-b-standalone-pumps` | subsidy | up to 7.5 HP, diesel replacement, dark-zone rule, priority vs eligibility, 30%/50% central share, farmer 40%/20% or 70% with no State share, bank loan option (repayable), vendors, groups above 7.5 HP |
| `kusum-c-individual-pump-solarisation` | subsidy | grid pump solarisation up to 2x kW, surplus sold to DISCOM, same split, dark zones, net metering modes |
| `kusum-c-feeder-level-solarisation` | service | Rs 1.05 crore per MW, no mandatory State share, CAPEX or RESCO, no surplus sale, land lease |
| `kusum-scheme-status-and-targets` | service | extension to 31 March 2027 (Lok Sabha answer), demand-driven allocation, targets that differ across the 2019 guideline, 2022 FAQ and 2024 annexure |

Sources: pmkusum.mnre.gov.in guideline PDF (no date printed; original 2019 text), PIB FAQ 17 June 2022, PIB 13 Nov 2020, 4 Dec 2020 and 9 Aug 2023, the 2024 MNRE annexure on PIB (no printed date), MNRE training slides on pmkusum.mnre.gov.in (no date printed) and Lok Sabha Unstarred Question 1613 of 29 July 2026 (sansad.in). Every quote was checked by script against the fetched text.

## Engine
- A fact is shown only with an https official source (`sansad.in` is accepted as Parliament's own site), a locator, a quote, valid dates and verification within 90 days.
- No record shows an open window; all are `not_announced` with no registration link.
- `splitCost` applies the printed central, State and farmer percentages to a typed cost for Components B and C (individual pump). It refuses A and feeder-level, does not guess where the sources are silent (listed areas without State share), and is labelled illustrative.
- `componentSummary`, `listRecords`, `printableGuide` expose source, locator and dates; stale facts disappear.

## Not done
No UI, multilingual text, persistence, live portal status, benchmark cost table, State orders, status-tracking or grievance route (none was read for PM-KUSUM), or the 2026 comprehensive guideline (its notice page returned HTTP 404). Amendments after the 2019 text may change details.
