# Tamil Nadu free bicycle scheme for Class XI: source-checked record and guide logic (#2484)

## What it is
One source-grounded record and a small pure engine for the Tamil Nadu free bicycle scheme for Class XI students. Nothing is collected or sent anywhere. Fact checks, freshness, route status, integrity and quote checks are reused by import from the disability-device engine (#2477, built on #2439).

- Data: `src/data/issue2484TamilNaduBicycleData.js`
- Engine: `src/services/issue2484TamilNaduBicycleService.js`
- Tests: `src/services/issue2484TamilNaduBicycleService.test.js` (`npx vitest run src/services/issue2484TamilNaduBicycleService.test.js`)

## Record (read from official sources on 2026-12-07)
7 facts, each with source URL, locator, quote of 25 words or fewer (machine-checked, case-sensitive, against the fetched text), a date or explicit basis and last-verified 2026-12-07. Sizes and SHA-256 of the fetched files are in `FETCH_EVIDENCE`.

- Revised Budget 2026-27 speech (5 August 2026): modern branded bicycles with helmets and water bottles for approximately 5.32 lakh Class XI students in Government and Government-aided schools, about Rs 277 crore. No dates.
- Backward Classes department Policy Note 2025-26: Class 11 BC/MBC/DNC students; 3,74,051 bicycles worth Rs 180.34 crore in 2024-25 (boys and girls, BC and MBC/DNC split); Rs 193.06 crore allotted for 2025-26.
- Citizen charters 2023-24 (Backward Classes; Adi Dravidar and Tribal Welfare): the school headmaster is the contact for both; the Adi Dravidar route covers SC, ST and Adi Dravidar Christian students in Class XI.

The Class 11 target group, income wording, free bus pass and residential exclusion from the Backward Classes web page are already in #2461 and are not repeated as facts.

## Rules in the engine
- `bicycleStatus`: `announced_no_calendar` while the 2026-27 announcement is verified, otherwise `unverified`; never open.
- `costPerBicycle`: the averages Rs 4,821 (2024-25) and about Rs 5,207 (2026-27), worked from the sources' own totals and labelled derived, because the sources state no price.
- `routeFinder`: fixed answers (Class XI, community category, school type, hostel) compared with the sources; names the department route and the headmaster; never "eligible"; rejects free text.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not read: any Government Order, distribution calendar, selection procedure, documents, or correction/grievance workflow for 2026-27; tnschools.gov.in; the School Education Department's own policy note (not found at the addresses tried). The speech does not say how the new scheme relates to the department schemes.
