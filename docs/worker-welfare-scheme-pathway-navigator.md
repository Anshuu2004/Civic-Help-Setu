# Worker Welfare Scheme Pathway Navigator (#1733)

## Problem & Context
Informal, gig, and unorganized workers (construction laborers, domestic help, street vendors, delivery drivers) struggle to navigate statutory welfare funds (e.g. BoCW Boards, e-Shram, PM SVANidhi). Misleading promises by middlemen often lead workers to pay bribes for schemes they do not qualify for, or apply using outdated guidelines.

## Solution Architecture
1. **Clear Fit vs Official Eligibility**: Explicitly marks matches as "potential fits" and emphasizes that only the statutory welfare board makes final sanction decisions.
2. **Document & Channel Attribution**: Directs workers to authorized government registration portals and specifies concrete evidentiary prerequisites (e.g., 90-day construction certificate, ULB vending certificate).
3. **Stale Guideline Auditing**: Automatically flags welfare rules that have not been re-verified within the last 12 months.

## Verification
Automated test suite is located in `src/services/workerWelfareSchemePathwayNavigatorService.test.js`, testing multi-sector matching, document checklists, stale rule detection, and statutory disclaimer compliance.
