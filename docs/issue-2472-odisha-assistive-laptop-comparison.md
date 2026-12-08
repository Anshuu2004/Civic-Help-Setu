# Odisha assistive technology, laptop and scholarship support for students with disabilities (#2472)

## What it is
Source-grounded records and a comparison engine that keep apart the Odisha benefits students with disabilities confuse: a laptop, an assistive device, a smart appliance, the Banishree scholarship for students with disabilities, and the scholarship for CHILDREN of persons with disabilities. The laptop for visually impaired students is already in the #2477 record `odisha-ssepd-free-laptop-visually-impaired` and is read by import, not copied. Fact checks come from the #2535 engine and window rules from the #2346 engine.

- Data: `src/data/issue2472OdishaAssistiveLaptopData.js`
- Engine: `src/services/issue2472OdishaAssistiveLaptopService.js`
- Tests: `src/services/issue2472OdishaAssistiveLaptopService.test.js` (`npx vitest run src/services/issue2472OdishaAssistiveLaptopService.test.js`)

## Records (read on 2026-12-07)
3 records, 35 sourced facts, all `pending_review`.

| Record | Source | Form of benefit |
| --- | --- | --- |
| Banishree scholarship | SSEPD notification No. 9819 dated 29.09.2026 (scanned, read page by page; supersedes the resolution of 24.12.2025) | Money by DBT: Rs 400 to Rs 700 a month by level, reader's allowance, transport allowance, 10 months a year; apply on the State Scholarship Portal; window 1 August to 30 November every year |
| BBSA aids and appliances, smart appliances | BBSA guideline "Revised as on 01.04.2018" (text layer) | Items given at camps: free up to Rs 2,40,000 family income, 50% of cost above it; ceiling Rs 20,000 per appliance; the aids list has no laptop |
| BBSA education supports | Same guideline | Scholarship for children of persons with disabilities (up to Rs 50,000 a year, reimbursement, through the institution) and a case-by-case merit incentive |

## Rules in the engine
- The comparison is by fixed need (`laptop`, `assistive_device`, `scholarship`, `parent_has_disability`, `unsure`); each row says who it is for, the benefit form (item, DBT cash, reimbursement, case-by-case), the authority, the route, documents and what it is not.
- Banishree's yearly window is a standing rule. The engine shows where today falls against it (`before_window`, `in_scheduled_window_unconfirmed`, `closed_for_this_year`) and the next scheduled opening, and never shows it as open; on 2026-12-07 the 2026 window has ended and the next scheduled opening is 2027-08-01.
- Amounts come from the printed tables through fixed choices (level, location, two yes/no flags; an income band for aids). Free text, numbers and extra fields such as an identity number are rejected.
- A 2018 guideline is `source_old_status_unconfirmed`, never current.
- Sensitive documents (Aadhaar, UDID, bank passbook) are marked official-portal-only; nothing is collected here.

## Not done
UI, multilingual text, persistence, the State Scholarship Portal pages (script-rendered and unreadable here, so no live window or form was seen), BBSA annexure forms (scanned), camp dates, supplier lists, a status-tracking page for aids, and any laptop provision for disabilities other than visual impairment (none found). Scanned-page quotes (the whole Banishree notification) were read by eye, not machine-matched.
