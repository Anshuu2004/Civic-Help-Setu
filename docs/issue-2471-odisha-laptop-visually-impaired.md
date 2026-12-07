# Odisha free laptop for visually impaired higher-education students: complementary records and engine (#2471)

## What it is
Source-grounded additions for the Odisha laptop scheme for visually impaired students. The core rules (resident of Odisha, disability certificate of 40% or more, course levels, no earlier laptop, apply to the Collector with the Principal's recommendation, JAWS software, camps) are already in the #2477 record `odisha-ssepd-free-laptop-visually-impaired` and are read by import, not copied. This work adds what #2477 did not record, from the same guideline file read in full (only one page has a text layer; the rest are scans that were rendered and read).

- Data: `src/data/issue2471OdishaLaptopVisuallyImpairedData.js`
- Engine: `src/services/issue2471OdishaLaptopVisuallyImpairedService.js`
- Tests: `src/services/issue2471OdishaLaptopVisuallyImpairedService.test.js` (`npx vitest run src/services/issue2471OdishaLaptopVisuallyImpairedService.test.js`)

## Records (read on 2026-12-07)
2 records, 14 sourced facts, all `pending_review`.
- The guideline file: cover letter of 10 January 2018 (No. 309/SSEPD) saying the guidelines were revised with effect from 1 April 2017; the scheme is part of the existing "Special Appliances" scheme under Section 42(iii); the only disability document named is a disability certificate (no UDID card is named); the Collector forwards proposals to the Director by 31 July each year, while a second scanned copy in the same file says 30 September; laptops are bought by the Director and given at camps; the prescribed format named in the cover letter is not in the file.
- The department pages: the scheme page offers only this one file and no registration link; the file it links now is byte-identical (same SHA-256) to the earlier 2024-04 link, so no newer guideline is published there.

## Rules in the engine
- Currency: a guideline whose own date is more than a year old is `source_old_status_unconfirmed` and never shown as current. The 2018 guideline is about 8 years old, so whether laptops are still given is unconfirmed.
- Application window: `not_announced` for every record; a window is open only with dates, an official notice link, an approved review and verification within 90 days.
- 31 July is computed as the Collector's forwarding date (IST) and labelled as not a student deadline.
- Verification checklist for the issue's items (UDID, residency, courses, income, age, merit, earlier laptop, institution route): each is answered by a verified fact or stated as not stated in the sources.
- The two forwarding dates (31 July and 30 September) are shown together with the inference that the typed 31 July copy is the revised one.
- Facts that are stale, unofficial, over 25 words or without a quote basis are withheld and the steps that depend on them disappear.

## Not done
UI, multilingual text, persistence, the prescribed application format (not in the file), any status-tracking or grievance route (none published; the only contact is the 2018 letterhead), an academic-year notice, laptop specification and price, and any application window. Scanned pages were read by eye and their quotes are not machine-matched.
