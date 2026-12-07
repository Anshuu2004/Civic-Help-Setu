# PMAY-U 2.0 application status, rejection reasons and correction guide (#2447)

## What it is
Four source-grounded records and a thin engine: where to see status, what is checked while an application is pending, the rejection grounds that official documents state, and the edit/withdraw/re-apply path. Six situations (cannot find status, pending, rejected, duplicate, mismatch, change/withdraw) map to those records and to the existing escalation levels in `issue2460PmayGrievanceData.js`.

## Reuse, not duplication
The engine imports the fact and record evaluation from `issue2460PmayGrievanceService.js`. Appeal and grievance levels (ULB, State, portal, CPGRAMS) are only referenced by id; document checklists (#2446), land title (#2459) and the overview (#2441) are not repeated.

## Sources (read 2026-12-07)
PMAY-U 2.0 Scheme Guidelines (cover "September 2024"), portal FAQ, portal home page and the portal's beneficiary application user manual. Each fact has URL, publication basis (no full date is printed in any of them), clause/question/PDF-page locator, a short quote and a last-verified date. Facts older than 90 days are shown as stale.

## Not covered
No UI, no multilingual text, no persistence. No exhaustive rejection list exists in the sources read, and the portal's rejected-applicant list was not opened. No processing time per stage or time limit for re-applying was found; both are recorded as unverified gaps. The engine never collects identifiers and never decides a case. All records are `pending_review`.
