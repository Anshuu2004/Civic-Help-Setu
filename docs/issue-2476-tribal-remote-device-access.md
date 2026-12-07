# Digital device access for tribal and remote-area students: records and route engine (#2476)

## What it is
Official-source records and an engine that separate the three routes by which a tribal or remote-area student can get digital-device support, because each works differently. No central scheme was found that hands a laptop or tablet to an individual student. Fact checks come from the #2535 engine and window rules from the #2346 engine, by import. The DEPwD Top Class grants for students with disabilities (#2477), broadband and Wi-Fi programmes (#2475) and the fake-laptop claims (#2439) are covered elsewhere and not repeated.

- Data: `src/data/issue2476TribalRemoteDeviceData.js`
- Engine: `src/services/issue2476TribalRemoteDeviceService.js`
- Tests: `src/services/issue2476TribalRemoteDeviceService.test.js` (`npx vitest run src/services/issue2476TribalRemoteDeviceService.test.js`)

## Records (read on 2026-12-07)
3 records, 25 sourced facts, all `pending_review`; every quote was matched by script against the fetched text.

| Record | Source | Route |
| --- | --- | --- |
| Ministry of Tribal Affairs National Scholarship (Top Class) computer component | Ministry guideline (2021-22 to 2025-26), FAQ A.Y. 2025-26, Annual Report 2024-25, NSP home page | Student applies on the National Scholarship Portal, the institute verifies, Rs 45,000 one time (desktop or laptop, without bills) is paid by DBT to the student, who buys the device. Family income up to Rs 6.0 lakh, notified institutes only, once in the tenure. Scheme period ended 31 March 2026, continuation unconfirmed. Last printed window 30 June to 15 December 2024 |
| Eklavya Model Residential Schools | PIB release 15 September 2026 (NSTFDC-HPCL, 29 schools in Rajasthan, 10 tablets per school, Rs 16.01 crore), Annual Report 2024-25 (smart classes in 174 EMRSs, 154 more planned) | Equipment held by the school; students do not apply and take nothing home |
| Ministry of Education options without a device | PIB replies of 25 July 2022 and 2 August 2023 | Community radio, Shiksha Vani, textbooks to the residence, PM e-Vidya; the 1,482,565 tablets named are for teachers; nothing to apply for; sources old |

## Rules in the engine
- Status: the Top Class record is `period_ended_continuation_unconfirmed`; nothing is ever shown as open or current. The 2024-25 window is shown only as a past window that predicts nothing.
- The institute list is 252 in the guideline and 265 in the Annual Report; both are shown with advice to check the current list.
- The indicative screen takes four fixed choices (notified institute, income band, earlier computer grant, other scholarship for the same study), rejects free text and identity numbers, and never says "eligible".
- Windows are `not_announced`; open only with dates, an official notice link, an approved review and verification within 90 days.

## Not done
UI, multilingual text, persistence, State tribal-welfare laptop and tablet schemes (not researched), the NSP application form (login needed), the current notified institute list, a 2026-27 guideline or window for the Top Class scheme (none found).
