# Handloom and handicraft support for looms, work sheds and tools: records and engine (#2535)

## What it is
Versioned, source-grounded records for central support to weavers and artisans, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Source checks, fact freshness and version diffs are reused from the #2346 engine.

- Data: `src/data/issue2535HandloomHandicraftSupportData.js`
- Engine: `src/services/issue2535HandloomHandicraftSupportService.js`
- Tests: `src/services/issue2535HandloomHandicraftSupportService.test.js` (`npx vitest run src/services/issue2535HandloomHandicraftSupportService.test.js`)

## Records (read from official documents on 2026-12-07)
11 records, 34 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Every quote was checked by script against the fetched text.

| Record | Benefit type | Main source | Status shown on 2026-12-07 |
| --- | --- | --- | --- |
| Handloom: upgraded looms and accessories (HSS), NHDP | in-kind, 90% central / 10% weaver | NHDP guidelines (handlooms.nic.in), A.6.6(i) | Continued per PIB 6 Aug 2026 |
| Handloom: individual workshed, NHDP | grant, Rs. 1,20,000 per 25 sq m; 100% central for BPL/SC/ST/women/transgender/differently-abled, else 75/25 | NHDP guidelines A.6.6(iii) | Continued per PIB |
| Handloom: lighting units, NHDP | in-kind, up to Rs. 15,000 per unit, 90/10 | NHDP guidelines A.6.6(ii) | Continued per PIB |
| Handloom: Concessional Credit / Weaver MUDRA | repayable loan; margin money 20% up to Rs. 25,000 for an individual weaver | NHDP guidelines E.2-E.6 | Continued per PIB |
| Handloom: Raw Material Supply Scheme | subsidy (freight reimbursement, 15% price subsidy on specified yarns) | PIB backgrounder only; the RMSS guideline was not read | Continued per PIB; how to apply not recorded |
| Handloom: Pehchan / e-Pehchan card | service | PIB backgrounder; NHDP guidelines E.5 | No period stated |
| Handloom Helpline | service | NHDP guidelines (numbers copied, not called) | No period stated |
| Handicrafts: Improved Toolkit Distribution (NHDP) | in-kind via an agency; up to Rs. 10,000 per toolkit, Rs. 20,000 furnaces/looms | DC (Handicrafts) NHDP guidelines, printed page 38 | Period ended 2025-26; continuation not confirmed |
| Handicrafts: interest subvention and margin money on MUDRA | loan with subsidy | same guidelines, Direct Benefit to Artisans | Period ended; not confirmed |
| Handicrafts: PAHCHAN artisan card | service | same guidelines; portal home page link text | Period ended; not confirmed |
| Handicrafts: CHCDS clusters | grant to an agency for a cluster project | CHCDS guideline; PIB 9 Dec 2025 | Period ended; not confirmed |

Sources: `handlooms.nic.in` NHDP compendium PDF (no publication date printed; effective 12.04.2023), PIB National Handloom Day 2026 backgrounder (6 Aug 2026), `indian.handicrafts.gov.in` NHDP and CHCDS guideline PDFs (no date printed), PIB "Handicrafts at the Heart of India's Rural Economy" (9 Dec 2025). `handicrafts.nic.in` and `handicrafts.gov.in` could not be reached from the fetching machine; nothing was read from those two hosts.

## Rules in the engine
- A fact is shown only with an https official source (`gov.in`, `nic.in`, `ac.in`, `edu.in`), a locator, a quote of at most 300 characters, valid dates (not in the future, verified not before published), a publication date or an explicit basis, and verification within 90 days. Otherwise it is withheld as `unverified` or `stale`.
- Programme status: no shown fact means `unverified`; any stale fact means `stale`; no period means `no_period_stated`; inside the approved period means `in_approved_period`; period over with an official source saying it continues means `continued_per_official_source`; period over otherwise means `period_ended_continuation_unconfirmed`. Only the first, second and fourth of these are shown as current, and only when the facts are fresh.
- Benefit type is one of grant, subsidy, in-kind, service or loan, with a plain meaning so a loan is not mistaken for a grant.
- Every record states the application route (office, bank, agency or portal) and whether self-registration was found. Where none was read it says `not_found`; the Pehchan and PAHCHAN records report a portal link but it is not verified.
- `indicativeMatches` takes only `sector` and `need` from fixed lists, rejects anything else and never says "eligible".
- The warnings tell people not to pay agents or share OTPs, and that Aadhaar, bank details and original documents are not collected here.

## Update workflow
1. Open the official document, copy only stated facts with a verbatim quote and locator, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry, run `diffRecords` and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days, and whenever the National Handloom and Handicraft Programme announced in the Union Budget 2026-27 gets guidelines.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual explanations, persistence and a reviewer audit log. Not researched or not read: RMSS guidelines and application route, item and cost norms (Annexure-A8), state-specific loom or shed schemes, Mega Handloom Cluster and other NHDP components, the handicraft Skill Development, Ambedkar Hastshilp Vikas Yojana and infrastructure components, handicraft scheme status for 2026-27, grievance contacts other than the handloom helpline, and any official application or status-tracking links beyond those named above. The new National Handloom and Handicraft Programme has no guidelines read.
