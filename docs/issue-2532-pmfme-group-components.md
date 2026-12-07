# PMFME group components around SHG seed capital (#2532)

Records and a small engine for the PMFME components that SHG federations, FPOs and cooperatives deal with besides seed capital:
common infrastructure, common incubation centres, branding and marketing, and training with the helpdesk route.

Files: `src/data/issue2532PmfmeGroupComponentsData.js`, `src/services/issue2532PmfmeGroupComponentsService.js` and its test.

## Scope and overlap
- Seed capital (Rs 40,000 per SHG member via the federation) and the individual credit-linked subsidy are covered by the #2512 records and are not repeated; this set adds the other components.
- Fact checks, programme-period status and diffs are reused from `issue2535HandloomHandicraftSupportService.js`.

## Sources read on 2026-12-07
- PMFME Scheme Guidelines PDF (pmfme.mofpi.gov.in): paras 2.6, 6, 7, 8.3. No publication date printed.
- MoFPI scheme page (mofpi.gov.in/schemes/pmfme): common infrastructure, branding and marketing, capacity building, incubation centres. Page prints "Content Last Updated On: 30.11.2026".
- PMFME FAQ PDF (7 Dec 2021): helpdesk email, what to do if a District Resource Person asks for money.
- PIB release of 22 May 2026: scheme extended till September 2026; incubation and branding progress.

## Status rule
No source read says PMFME continues after September 2026, so every record is `period_ended_continuation_unconfirmed`, never current. `applicationOpen` is always false: no dated official notice for any window was read.

## Not covered
PMFME portal pages and Online MIS screens (script-driven), State Nodal Agency and District Resource Person lists, state-specific notices, the "as prescribed" maximum grant for branding and marketing, any UI, translation or storage. Records are `pending_review`.
