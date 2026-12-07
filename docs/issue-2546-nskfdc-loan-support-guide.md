# NSKFDC loan and support guide: records and engine (#2546)

## What it is
Versioned, source-grounded records for National Safai Karamcharis Finance & Development Corporation (NSKFDC) loans and related support for safai karamcharis, waste pickers, manual scavengers and their dependants, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. The engine imports the date, source and fact checks from the research-fellowship engine (#2346) instead of duplicating them.

- Data: `src/data/issue2546NskfdcData.js`
- Engine: `src/services/issue2546NskfdcService.js`
- Tests: `src/services/issue2546NskfdcService.test.js` (`npx vitest run src/services/issue2546NskfdcService.test.js`)

## How the facts were read (important)
On 2026-12-07 the live `nskfdc.nic.in` host could not be reached from the researcher's network (connection refused / timeout). The text was therefore read from dated Internet Archive captures of the official pages (captures between 2025-05-12 and 2026-06-13). Each fact keeps the official URL as `sourceUrl`, plus `captureUrl`, `capturedOn` and `readVia`. Such facts are shown as `snapshot`, are never presented as current, and need a maintainer to re-check the live page before anything is called current. Page dates are the footer "Last update" stamps, which may be site-wide; the lending policy PDF prints no date (its file name says 2024-25).

## Records (7 records, 38 facts)
| Record | Benefit type | Main source pages |
| --- | --- | --- |
| Target group and eligibility | information | eligibility pages, FAQ, lending policy |
| General Term Loan | repayable loan | scheme page, Loan Schemes page, How to Apply |
| Micro Credit Finance | repayable loan | scheme page, Loan Schemes page |
| Education Loan | repayable loan | scheme page, lending policy |
| Swachhta Udyami Yojana (vehicles/equipment) | repayable loan | SUY page, Loan Schemes page, lending policy |
| SRMS and NAMASTE | subsidy / grant (not a loan) | SRMS Brief, NAMASTE, FAQ |
| Application, channelising agencies, grievance | information | How to Apply, Contact Us, Feedback, loan application page, agency list |

## Rules in the engine
- A fact needs an official https source, a locator, a short quote and a valid verification date. A verification older than 90 days is `stale` and withheld.
- Facts read from a capture are `snapshot`, never `presentedAsCurrent`.
- Where official pages disagree (General Term Loan, Micro Credit Finance, SUY rates), both figures are kept and flagged; no figure is picked silently.
- Loans are labelled repayable and subsidies are kept separate. No record has a dated application window, so nothing is shown as open.
- `indicativeRoute` accepts only `occupation` and `need`, rejects anything else or anything that looks like an identifier, and never says "eligible".

## Not verified
Live site state, current guideline text for NAMASTE (the guideline files showed 0 bytes), whether SRMS amounts apply unchanged under NAMASTE, the Ministry of Education interest reimbursement route, the rate actually charged where pages disagree, the 2026 lending policy version (a newer edition may exist; only the 2024-25 PDF was read), agency-level contacts and any timelines.

## Update workflow
1. Open the live official page, copy only stated facts, set `lastVerifiedOn` to the day checked and clear `capturedOn` only when the text was read live.
2. Bump `version`, add a `history` entry, run `diffRecords`, have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
UI (mobile, screen reader, keyboard), multilingual explanations, persistence or reviewer audit log, per-state channelising agency directory, the full lending-policy scheme set (Mahila Samridhi, Mahila Adhikarita, Green Business, Sanitary Marts, Pay and Use toilets), and the NAMASTE guideline details.
