# Household and community biogas: apply, install, pay, warranty and complaint process (#2537)

## What it is
Source-checked records for the process side of the MNRE Biogas Programme (National Bioenergy Programme, Phase-I), plus a small engine. Nothing is collected or sent. Fact checks, programme status and version diffs are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2537BiogasHouseholdCommunityProcessData.js`
- Engine: `src/services/issue2537BiogasHouseholdCommunityProcessService.js`
- Tests: `src/services/issue2537BiogasHouseholdCommunityProcessService.test.js`

## Scope against #2517
Subsidy amounts by plant size, the commercial waste-to-energy route, GOBARdhan and the State agency list are in the separate #2517 work (a separate pull request at the time of writing). This issue adds only the process: how to apply, what commissioning means, how the subsidy is paid, what the beneficiary contributes, warranty, inspection, complaints, and how a medium or community plant differs. No amount is repeated here.

## Records (read 2026-12-07)
6 records, 29 sourced facts, all `pending_review`. Sources: the MNRE administrative approval and Biogas Programme guidelines of 2 Nov 2022 (the PDF is a scan; quotes are copied as recognised), and the portal pages "About the Biogas programme" and "Help Desk" (no date printed). Every quote (25 words or fewer) was machine-checked against the fetched text.

| Record | Benefit type | Stage |
| --- | --- | --- |
| Household plant: how to apply | subsidy | applying |
| Household plant: installation, commissioning, completion certificate | service | installing |
| Household plant: how the subsidy is paid and what you contribute | subsidy | subsidy_payment |
| Household plant: five-year warranty, user card, complaints, inspection | service | warranty_and_repair |
| Medium/community plant (above 25 to 2,500 m3/day) | subsidy | inspection |
| MNRE Biogas Division help desk (institutional address) | service | complaint |

## Rules
- Phase-I ended on 31 March 2026 and no official source read says it continues, so the five programme records are `period_ended_continuation_unconfirmed` and never shown as current. No record shows an open window.
- Stale facts (more than 90 days) are withheld; `householdJourney` then drops the step and lists it as withheld.
- `routeBySize` and `warrantyWindow` accept numbers only and never return an eligibility decision.
- Officers' names and phone numbers on the help-desk page were not copied.

## Not done
UI, multilingual text, persistence, the document list for registration (not printed in the text read), the portal's exact complaint page, State top-ups, 2025-26 and 2026-27 targets, and any registration link beyond the portal's own button.
