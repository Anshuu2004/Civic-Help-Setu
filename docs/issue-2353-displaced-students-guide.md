# Scholarship guide for students displaced by disasters or conflict (#2353)

## What it is
A pure service plus a source-record file. The service decides whether each recorded fact may be shown as current; the records say only what the cited official page was seen to say.

- Service: `src/services/issue2353DisplacedStudentsGuideService.js`
- Records: `src/data/displacedStudentsGuideData.js` (versioned, with per-record change history)
- Tests: `src/services/issue2353DisplacedStudentsGuideService.test.js` (`npx vitest run src/services/issue2353DisplacedStudentsGuideService.test.js`)

## When a fact is shown as current
`evaluateFact(fact, now)` returns one status:

| Status | Meaning |
| --- | --- |
| `invalid` | missing source, owner or statement; source not https on gov.in/nic.in; unknown topic; malformed, future or reversed dates |
| `unverified` | source document not read in full (`verification` is not `read_in_full`), or no publication date, or no last-verified date |
| `historical` | the event window ended (`validUntil` passed, or `inForce: 'ended'`), or `inForce` is not `confirmed` |
| `stale` | last verified more than 30 days ago |
| `current` | none of the above |

Dates are calendar days in IST. A `validUntil` day is valid to its end and closed the next day. Dated event notices stay "past" until an editor checks that they still apply and sets `inForce: 'confirmed'`.

## Records shipped (read on 2026-12-05)
Read in full from the official PDF: three notices of the Council of Higher Secondary Education, Manipur (19 July 2023 migration certificate, window closed 30 November 2023; 6 September 2023 transfer and free duplicate documents for displaced students; 13 September 2023 enrolment/registration fee exemption and the documents accepted as proof), and the Ministry of Education specifications of the Special Scholarship Scheme for J&K and Ladakh students, 2025-26 (a regional scheme, not a disaster scheme; included so students do not confuse it with one). Seen only in a listing or search summary and therefore never shown as current: the Imphal West migration-certificate listing, the CBSE duplicate-document page, the CBSE 2024 digital migration certificate circular and a 2018 Kerala flood press release.

No Manipur notice is marked in force, because none states an end date and no later check was made. As a result the guide currently shows no fact as current and says deadlines, benefit amounts and relaxations are not announced. Bank and helpdesk details printed in the notices are deliberately not copied.

## Guide and discovery flow
`buildGuide(now, { topic })` returns `current`, `historical`, `stale`, `withheld`, a generic journey, a counsellor checklist and anti-fraud warnings. `printableGuide` gives plain text with source and dates. The discovery flow keeps only a label and multiple-choice answers per student; separate profiles, duplicate labels refused, identifier-like text refused, no free text. Results are non-binding.

## Not done
No UI or page (mobile, screen reader, keyboard, low bandwidth, print view), no multilingual FAQs, no human-reviewed notification or audit-log workflow, no persistence. Research coverage is partial: other states and disasters, UGC/AICTE/NMC relaxations and NSP schemes were not covered; the UGC fee-refund PDF was scanned and not read. This is not a complete answer to #2353.
