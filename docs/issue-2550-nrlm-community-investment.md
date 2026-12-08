# DAY-NRLM community investment and livelihood funds across SHG, VO and CLF (#2550)

Records and a small engine for how DAY-NRLM community funds move through the SHG, Village Organisation (VO) and Cluster Level Federation (CLF) tiers: the Community Investment Fund chain and repayment, SHG readiness criteria, the VO Vulnerability Reduction Fund, the one-time federation start-up fund, and Model CLF benchmarks.

Files: `src/data/issue2550NrlmCommunityInvestmentData.js`, `src/services/issue2550NrlmCommunityInvestmentService.js` and its test.

## Overlap
The current SHG Revolving Fund, CIF and interest-subvention figures, SVEP and vehicle support are in the #2493 records. This set adds the VO/CLF tiers, readiness criteria and federation-level funds. The current PIB figure appears once, only so the older figures can be shown as historical beside it.

## Sources read on 2026-12-07
- PIB release of 4 Aug 2026 (current SHG capitalisation figures, programme reach).
- Interim guidance note on funds to community institutions, a copy hosted by the Punjab State Rural Livelihood Mission. No date is printed; the file path shows an upload folder 2021/03. Amounts are historical.
- Ministry of Rural Development advisory on Model SHG Federations, a copy hosted by the Tripura State Rural Livelihood Mission. No date is printed; it cites letters up to 20 Dec 2022.

## Caveats
- nrlm.gov.in was not read: its TLS certificate does not match the host, so certificate checks failed (not bypassed). aajeevika.gov.in did not connect. The central Framework for Implementation was not read.
- The two guidance documents are State-hosted copies of central material and may differ from the latest central text. Facts starting "HISTORICAL" are flagged and kept out of `currentFacts`.
- No current VRF or start-up fund amount was found, so none is shown as current.
- `applicationOpen` is always false: funds are released through the State Mission and no dated window was found.

## Not covered
Block-level contacts, State-specific schemes, bank-linkage procedure, UI, translation, storage. Records are `pending_review`.
