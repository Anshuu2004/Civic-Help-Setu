# PM-DAKSH and skill-linked tool or equipment support (#2543)

Answers one question from official documents: do PM-DAKSH or the programmes linked to it give tools, kits or equipment to trained beneficiaries?

Files: `src/data/issue2543PmDakshSkillToolSupportData.js`, `src/services/issue2543PmDakshSkillToolSupportService.js` and its test.

## Finding
PM-DAKSH is a skilling scheme. The PIB documents read describe free training, a stipend or wage compensation, certification, placement help, guidance for self-employment and corporation loans after training. None describes a tool, kit or equipment entitlement. The engine reports this as `not_found_in_sources_read` (not found, not confirmed absent). A confirmed in-kind toolkit exists under PM Vishwakarma, a different scheme (see #2490 and #2534).

## Status
The factsheet gives the target period as 2021-22 to 2025-26. A Parliament reply of 17 Dec 2025 says PM-DAKSH is to be merged with PMKVY for 2024-25 and onwards. No source extends it, so all records are `period_ended_continuation_unconfirmed` and never current. `applicationOpen` is always false.

## Sources (read 2026-12-07)
PIB factsheet 7 Apr 2022; PIB backgrounder 8 Aug 2024; PIB Parliament replies of 4 Sep 2023, 11 Mar 2025, 17 Dec 2025, 4 Feb 2026 and 11 Mar 2026.

## Not read
The portal pmdaksh.dosje.gov.in (connection refused), the Ministry scheme page and 2024-25 guidelines on socialjustice.gov.in (HTTP 503), and the NSFDC and NBCFDC pages. Stipend and wage-compensation amounts come from 2022 and 2023 documents and are marked historical. Contacts and a current application route are therefore not given. No UI, translation or storage. Records are `pending_review`.
