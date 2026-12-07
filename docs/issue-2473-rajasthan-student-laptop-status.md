# Rajasthan student laptop benefit: status and route (#2473)

## What it is
Official-source records and an engine that answer: is the Rajasthan student laptop benefit active, for which classes, with what cut-off, and how does a student get it? Two different things are on official pages and are kept apart. Fact checks come from the #2535 engine, window rules from the #2346 engine, and the "free laptop for everyone" scam warning from the #2439 directory, all by import.

- Data: `src/data/issue2473RajasthanStudentLaptopData.js`
- Engine: `src/services/issue2473RajasthanStudentLaptopService.js`
- Tests: `src/services/issue2473RajasthanStudentLaptopService.test.js` (`npx vitest run src/services/issue2473RajasthanStudentLaptopService.test.js`)

## Records (read on 2026-12-07)
2 records, 15 sourced facts, all `pending_review`.

| Record | Source | Status shown |
| --- | --- | --- |
| Rajeev Gandhi Digital Yojna (laptops, class 8) | State scheme portal entry 249, Secondary Education Department (read from the portal's own data service; entry last modified 2024-03-16) | `source_old_status_unconfirmed`: 75% class 8 optional board exam for the first 6,000 in the state list, 70% for the district list (100 per district); no application, documents nil |
| E-voucher up to Rs 20,000 for a tablet or laptop (classes 8, 10, 12) | Budget Speech 11.02.2026 para 61; DIPR press release 15.02.2026 | `announced_not_operational`: future tense, no order, guideline, portal, cut-off or date found |

Claims seen only on non-official sites (75% for classes 10 and 12, an SSO application, a state total) were not used; the engine answers a fixed list of such claims from the official facts.

## Rules in the engine
- Nothing is ever shown as open, running or current. An RGDY entry older than a year is "status unconfirmed"; an announcement is "announced, not operational", and "announced, old, no order found" after a year.
- Application window: `not_announced` for both; open only with dates, an official notice link, an approved review and verification within 90 days.
- Comparison of classes, cut-offs and the form of benefit (laptop in kind vs e-voucher) side by side; route guide that says RGDY has no application and the e-voucher has no published route.
- Facts that are stale, unofficial, over 25 words or without a quote basis are withheld.

## Not done
UI, multilingual text, persistence, any department order for the e-voucher (none found), Jan Soochna beneficiary lists, the Shala Darpan portal (refused the request), laptop specification. The Budget Speech stores Hindi in a legacy font, so only its Latin tokens were machine-matched there; the meaning was read from the extracted characters.
