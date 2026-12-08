# Uttar Pradesh Rani Lakshmibai Scooty Yojana: source-grounded record and engine (#2478)

## What it is
One source-grounded record plus a thin engine over the shared #2492/#2346/#2535 checks. Nothing is collected or sent anywhere.

- Data: `src/data/issue2478UpScootyData.js`
- Engine: `src/services/issue2478UpScootyService.js`
- Tests: `src/services/issue2478UpScootyService.test.js` (`npx vitest run src/services/issue2478UpScootyService.test.js`)

## What was read (2026-12-07)
Two All India Radio (News On AIR, newsonair.gov.in) reports of the Cabinet decision (English and Hindi, both dated 22 July 2026) and the home page of the Uttar Pradesh Higher Education Department (uphed.gov.in). 7 facts, each with source URL, printed date or "not printed" basis, locator, a verbatim quote of 25 words or fewer (machine-checked against the fetched text) and a last-verified date.

| Fact | As reported |
| --- | --- |
| Stage | Cabinet approved the implementation guidelines |
| Selection | Merit, from the list of the top 5 percent of female graduates |
| Benefit | In-kind scooter with insurance, registration, helmets, accessories and 4 litres of petrol; no cash value or contribution stated |
| Income | An income limit is relaxed for disabled girls, daughters of martyrs and destitute families; the limit itself is not printed |

## What is NOT known (and is not stated)
No Government Order text, application portal or form, application window, income limit, document list, residency/institution rules, status tracking or grievance contact was found in an official source. The record is shown as "approved, applications not announced" and never as open or current. Figures seen only in news or aggregator pages (a Rs 12 lakh income cap, 50,000 scooters, 5 litres of petrol, distribution dates) are listed in `UNVERIFIED_CLAIMS` and are not shown.

## Rules in the engine
Reuses the #2492 rules (official https source, locator, 25-word quote, 90-day freshness, dated window with notice link, approved review needed for "open"). Adds: a record at `approved_guidelines_only` stage can never be `ongoing_per_source` or `open`.

## Not done
UI, multilingual text, persistence, reviewer audit log, any registration link, documents list, grievance contacts (none published).
