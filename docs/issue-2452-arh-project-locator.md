# Affordable rental housing project locator: named cities, operators and what is not published (#2452)

## What it is
Source-grounded city records and a pure, dependency-free engine for a locator of affordable rental housing projects that official sources name. It adds to, and does not repeat, the general ARH rules of #2441 (`src/data/issue2441PmayU2OverviewData.js`, record `pmay-u2-arh`) and the tenant access guide of #2444 (open PR #2629). Fact checks come from the #2535 engine (imported).

- Data: `src/data/issue2452ArhProjectLocatorData.js`
- Engine: `src/services/issue2452ArhProjectLocatorService.js`
- Tests: `src/services/issue2452ArhProjectLocatorService.test.js` (`npx vitest run src/services/issue2452ArhProjectLocatorService.test.js`)

## Records (read on 2026-12-07, last verified 2026-12-08)
17 records, 32 quoted facts plus 4 quoted rule and total checks (36 quotes, all machine-matched), all `pending_review`.

| Group | Places | Status wording |
| --- | --- | --- |
| Chandigarh (Maloya) | Chandigarh Housing Board is nodal agency and concessionaire; 2,195 flats earmarked, 1,703 allotted to pre-fab shelter families (Sept 2021); Rs 3,000 rent, +8 per cent every two years, 25-year maximum; a 2026 order shows allotments still administered; CHB contact | allotment operating (operator source) |
| Model-1 converted | Surat 393, Ahmedabad 1,376, Rajkot 698, Chittorgarh 480, Jammu 336, Dehradun 70, Lalkuan 100 (Ministry deck, 18 Nov 2024) | converted units reported; occupancy, rent, vacancy not published |
| Model-2 Tamil Nadu | Sriperumbudur, Hosur, Chennai: sanctioned units by entity (PIB 21 Mar 2022); 35,425 units completed across the three, ready for inauguration (Nov 2024) | completed, per-place split and occupancy unpublished |
| Model-2 sanctioned only | Raipur, Kampur Town, Prayagraj, Nizampet (and Surat Mitsumi) | sanctioned in 2022; nothing read says built or occupied |
| PMAY-U 2.0 ARH vertical | none | Expression of Interest issued only; no project verified |

Sources: MoHUA deck "PMAY(U) Milestones Achieved & Implementation Process for PMAY-U 2.0" (18 Nov 2024) and Group 3 deck on pmaymis.gov.in; PIB releases of 21 Mar 2022, 24 Mar 2025 and 27 Jul 2026; Chandigarh Housing Board newsletter (Sept 2021) and public notices page (Feb 2026).

## Engine
- `listProjects`, `lookup`, `placeIndex`: only records with a shown (fresh, quoted, official) fact are listed; a missing city is "not listed", never "none exists"; nothing is ever open, available or applyable.
- `reconcileTotals`: the Model-1 city counts add up to the Ministry's 5,648 and Gujarat's three cities to 2,467, or the check fails.
- `model2Summary`: sanctioned units by place against the completed pool that is reported only for three Tamil Nadu places together.
- `rentPath`, `chandigarhRentPath`: arithmetic on the published escalation rule (8 per cent every two years, 20 per cent cap over 5 years) for the first five years only; labelled not a bill.
- `boundaryCheck`: hostels, employer quarters, Chandigarh commercial porta cabins and private PG listings are not ARH.
- chbonline.in is accepted as an official host only through a recorded extra-host entry with a reason (maintainer to confirm).
- Stale (over 90 days), unofficial, over-25-word or unquoted facts are withheld.

## Not done
User interface, map, multilingual text, persistence. No vacancy list, current rent (except Chandigarh's 2021 initial rent), tenant form or document list is public in any source read. Operators of the Model-1 conversions outside Chandigarh are not named. No PMAY-U 2.0 ARH project is verified. The legacy ARHC portal (certificate not trusted by the checking machine) and the Rajya Sabha question PDFs (HTML shells) could not be read; state urban housing departments were not searched.
