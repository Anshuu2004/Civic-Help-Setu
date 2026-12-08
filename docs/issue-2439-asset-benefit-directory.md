# National asset-benefit scheme directory: records and engine (#2439)

## What it is
Versioned, source-grounded records for government benefits that give a physical asset (solar system, house, farm machinery, tool kit, disability aids) plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2439AssetBenefitData.js`
- Engine: `src/services/issue2439AssetBenefitService.js`
- Tests: `src/services/issue2439AssetBenefitService.test.js` (`npx vitest run src/services/issue2439AssetBenefitService.test.js`)

## Records (read from official pages on 2026-12-07)
| Record | Source | What is recorded |
| --- | --- | --- |
| PM Surya Ghar: Muft Bijli Yojana | PIB feature 2024-03-01; PIB (MNRE) release 2025-03-13 | subsidy formula and amounts "at current benchmark prices", four eligibility conditions, six-step portal journey, two differing payout-time statements, 2026-27 target. No dated intake notice, so the route is `unverified`, not ongoing. |
| ADIP aids and appliances | depwd.gov.in ADIP page (revised 26.09.2024 per its text) | UDID 40% condition, income bands (Rs 22,500 / Rs 30,000), caps per device class, apply via Implementing Agency, PMD-VK or ARJUN portal. |
| PM Vishwakarma tool kit | pmvishwakarma.gov.in home and contact pages | Rs 15,000 toolkit grant, eligibility and exclusion, helpline. Registration steps and current openness were not readable, so no apply link is given. |
| SMAM farm machinery subsidy | agrimachinery.nic.in guidelines, "Revised in August 2026" | 50% / 40% subsidy by farmer category, State-run selection with online lottery, DBT payment. Institution (State) mediated; no national link or deadline. |
| PMAY-G rural housing | PIB Cabinet release 2024-08-09 | Rs 1.20 lakh / Rs 1.30 lakh unit assistance, Awaas+ and SECC lists, caveat on continuation after March 2026. Portal pmayg.nic.in was unreachable on the check day and is flagged. |
| Viral "free laptop" messages | newsonair.gov.in report 2026-01-12; PIB release 2025-12-19 | Not a scheme: PIB Fact Check says no such scheme was announced. Reporting channels. |

Each fact has `value`, a verbatim `quote`, a `locator` (page/section), `sourceUrl`, `publishedOn` (null plus `publishedNote` when the page prints no date) and `lastVerifiedOn`. All quotes were machine-checked against the fetched page text. Every record is `pending_review`, so nothing can be shown as ongoing or open until a maintainer approves it and a dated official intake notice is recorded. Each record lists what was `notRead`.

## Rules in the engine
- Source must be https on `gov.in` or `nic.in` (exact host or subdomain; look-alikes, shorteners, IP links and social posts are refused).
- A fact needs quote and locator; older than 90 days since verification it is withheld as stale. A source whose own printed date is over 2 years old is flagged `old_source`.
- Route statuses: `open`, `ongoing`, `upcoming`, `closed`, `institution_mediated`, `not_announced`, `unverified`, `stale`, `invalid`, `not_a_scheme`. `open` and `ongoing` need an approved review, fresh verification and an official dated notice. A passed closing day or an ended financial-year cycle is `closed`.
- An apply link is offered only if it is official and its recorded link check was `ok`; otherwise the engine says no verified self-registration link exists.
- `searchRecords` refuses Aadhaar-, phone-, email-, OTP- or account-number-like text. Every view carries the fraud warning.
- `diffRecords` lists changes between versions for human review; `printableGuide` gives plain text with provenance and flagged links.

## Update workflow
1. Open the official page, copy only stated facts with a short verbatim quote and locator, set `lastVerifiedOn` to the day checked, leave `publishedOn` null if no date is shown.
2. Record a link check for each URL. Bump `version`, add a `history` entry, run `diffRecords`, and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
UI (mobile layout, search screen, comparison view), multilingual text, a persisted reviewer audit log, automated link checking, document checklists and grievance routes for most records, and many schemes (laptop/tablet/phone schemes of individual States, bicycles, scooters, sewing machines, PM-KUSUM, PMAY-Urban and others). The myScheme index was not used as a source. Student-specific schemes are in the separate #2461 work.
