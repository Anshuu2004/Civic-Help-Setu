# Bihar Mukhyamantri Cycle Yojana: source-grounded record and engine (#2480)

## What it is
One source-grounded record plus a thin engine over the shared #2492/#2346/#2535 checks. Nothing is collected or sent anywhere.

- Data: `src/data/issue2480BiharCycleData.js`
- Engine: `src/services/issue2480BiharCycleService.js`
- Tests: `src/services/issue2480BiharCycleService.test.js` (`npx vitest run src/services/issue2480BiharCycleService.test.js`)

## What was read (2026-12-07)
A News On AIR (All India Radio) report dated 20 September 2025: the Chief Minister transferred money by DBT into the bank accounts of more than 49 lakh students under Education Department schemes that include the Mukhyamantri Cycle Yojana. 3 facts, each with source URL, printed date, locator, a verbatim quote of 25 words or fewer (machine-checked) and last-verified date. The total (2,920 crore rupees) is across all schemes, not the cycle scheme alone, and the per-student cycle amount is not stated.

The class (Class 9 girls) and the one-time Rs 3000 are already in the #2461 student asset directory (`bihar-mukhyamantri-balika-cycle`, undated state portal page); they are cross-referenced, not repeated.

## What is NOT known (and is not stated)
The Education Department's own portal returned no page, so no current-year order was read. Not stated: the current amount, attendance condition, school and enrolment conditions, boys' eligibility, application steps, documents, student-record correction process, status tracking and grievance contact (`NOT_FOUND`). Because the only dated official source is over a year old, the record is "latest official source more than a year old; not confirmed as running" and is never shown as current or open. News and aggregator claims (a 75 percent attendance rule and its removal, boys' eligibility, a status portal and toll-free numbers) are in `UNVERIFIED_CLAIMS` and not shown. A 2014 Bihar Human Rights Commission order on cycle payments exists but its host's HTTPS certificate was expired, so it was not used.

## Rules in the engine
Reuses the #2492 rules (official https source, locator, 25-word quote, 90-day freshness, dated window with notice link, approved review for "open", historical never available, source over a year old not "ongoing"). Adds the citizen view: journey, documents note, source conflicts and the not-found list.

## Not done
UI, multilingual text, persistence, reviewer audit log, any registration link, documents list, grievance contacts (none found).
