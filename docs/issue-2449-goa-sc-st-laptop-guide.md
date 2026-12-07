# Goa free laptop scheme for meritorious SC/ST students: guide records and engine (#2449)

## What it is
Source-grounded records and a pure, dependency-free engine for the Goa scheme "Providing Free Laptops to meritorious students belonging to Scheduled Tribe (ST) & Scheduled Caste (SC) Communities". It adds to the #2466 Goa document-checklist record (`goa-sc-st-class-x-laptop-2025-26`) and the #2439 laptop-scam record by import and reference; it does not copy them. Fact checks come from the #2535 engine and window rules from the #2346 engine.

- Data: `src/data/issue2449GoaScStLaptopData.js`
- Engine: `src/services/issue2449GoaScStLaptopService.js`
- Tests: `src/services/issue2449GoaScStLaptopService.test.js` (`npx vitest run src/services/issue2449GoaScStLaptopService.test.js`)

## Records (read on 2026-12-07)
3 records, 25 sourced facts, all `pending_review`.

| Record | Source | What it adds |
| --- | --- | --- |
| `goa-sc-st-laptop-notification-2022` | Scanned Department of IT notification (handwritten date, month illegible) | Objective, 5 boys + 5 girls per taluka for each of ST and SC, Rs 90 lakh grant-in-aid each under TSP and SCSP (scheme budget, not a per-student amount), the Department's power to relax conditions, Cabinet approval of 20/07/2022 |
| `goa-sc-st-laptop-cycle-2025-26` | ITG scheme page, 2025-26 instruction sheet, consent form | Current eligibility, online-form route, selection by rank, document list, helpdesk, consent condition (laptop not to be sold or used commercially) |
| `goa-cm-scholarship-portal-listing-laptop` | Goa CM Scholarship portal scheme details | Discovery listing under the ST and SC categories and a second document list |

## Rules in the engine
- Cycle status: the 2025-26 cycle prints no start or last date, so it is `not_announced` and never open. A window is `open` only with dates, an official notice link, an approved review and verification within 90 days.
- Eligibility is split into mandatory thresholds (community, birth in Goa or parent born in Goa, first attempt, 70 per cent), a ranking rule (top 5 boys or girls of the taluka) and a local rule (taluka). No income limit and no priority category is stated by any source, and the engine says so.
- Changed rule: the notification said "born in the State of Goa"; the current pages add "or have at least one parent born in Goa".
- Documents: the ITG page lists a passport-size photograph and no Apaar card; the portal lists the Apaar card and no photograph. The engine flags both as differing and tells the user to ask the helpdesk.
- Facts that are stale (over 90 days), unofficial, over 25 words or without a quote basis are withheld, and journey steps and conditions that depend on them disappear.

## Not done
UI (mobile, screen reader, low-bandwidth), multilingual text, persistence, status tracking and grievance (no official route was found, only a technical helpdesk), the online application form itself (no link is printed on the page), upload size limit, laptop specification, and any opening or closing date. The notification is a scanned image: its quotes were read by eye, not machine-matched.
