# PMAY-G beneficiary list and AwaasSoft status lookup walkthrough (#2453)

## What it is
Five source-grounded records and a thin engine: which official pages show registration, Permanent Wait List, sanction and instalments; who is in the list (eligibility universe, 2022 and 2024-29 exclusions, Awaas+ 2024 survey status); how the list is ranked, verified and published; benefit and sanction rules; and what to do if a name is missing or a record is wrong (Gram Panchayat to State grievance levels, 15-day list-complaint window, appellate committee, restoration after wrong deletion). Five situations map to the records.

## Sources (read 2026-12-07)
PMAY-G portal home page (footer "Last Updated: 26/11/2026"), the "Framework for Implementation of PMAY-G (2022)" linked as "PMAY-G Guidelines (English)", the Ministry letter on deletion of ineligible Awaas+ 2024 households ("November 2025"), and the AwaasPlus 2024 information page. Each fact has URL, publication basis, locator, short quote and last-verified date. Facts older than 90 days show as stale.

## Reuse
The engine reuses fact and record rules from `issue2460PmayGrievanceService.js`. Escalation beyond the Gram Panchayat route (CPGRAMS and its appeal) is referenced to the #2460 directory, not repeated.

## Not covered
No UI, multilingual text or persistence. No portal page was signed in to, so lookup fields, status labels and any individual record were not read. The Rs 1.20 / 1.30 lakh unit assistance is the 2022 Framework figure and is not confirmed as the present-day amount. State-wise survey dates, the 2024-29 automatic-inclusion rules and a PMAY-G-specific online correction form were not found and are recorded as unverified gaps. No application window is announced; all records are `pending_review`.
