# DNT, NT and SNT student support guide: provenance and freshness engine (#2344)

## What it is
A pure, dependency-free service plus a small data file. The data file holds scheme facts, each with its own provenance. The service decides whether a fact or an application window may be shown as current, and says why when it may not.

- Data: `src/data/dntNtSntSupportData.js`
- Service: `src/services/issue2344DntNtSntSupportGuideService.js`
- Tests: `src/services/issue2344DntNtSntSupportGuideService.test.js` (run `npx vitest run src/services/issue2344DntNtSntSupportGuideService.test.js`)

## What was verified (last read 2026-12-05)
| Source | Published | Used for |
| --- | --- | --- |
| PIB backgrounder, "PM Young Achievers' Scholarship Award Scheme for Vibrant India (PM YASASVI)", `static.pib.gov.in/WriteReadData/specificdocs/documents/2024/oct/doc20241023421901.pdf` | 2024-10-23 | umbrella, DNT subsumption from 2021-22, post-matric allowance range, Top Class School, income key point |
| Ministry of Social Justice & Empowerment guideline "PM YASASVI (2021-2022 to 2025-26)", pre-matric part, copy on `scholarships.gov.in` | not stated in the document | pre-matric scope, income, amount, renewal, grievance, cancellation |
| Same guideline, post-matric part, copy on `scholarships.gov.in` | not stated in the document | post-matric scope, income, courses, institution conditions, exclusions, Freeship Card, renewal |

Not verified, and so recorded as `unverified` with no source and no figures:
- **SEED** (Scheme for Economic Empowerment of DNTs) and **SHREYAS**: the official PIB pages returned HTTP 403, the Ministry site HTTP 503, and the SEED portal host did not resolve. Only secondary reports were found, and they are not used for facts.
- Whether PM-YASASVI continues in 2026-27, and any 2026-27 application dates. The guidelines cover 2021-22 to 2025-26. No official notice was found; dates quoted by third-party sites were deliberately not used.
- Top Class College Education details, hostel scheme details, course-wise post-matric amounts (the table text could not be read reliably), helpline numbers and e-mail addresses (the guidelines give none).

Result on 2026-12-05: no recorded fact is shown as current, because the validity period in the source (2025-26, ending 2026-03-31) has ended and continuation is not verified. This is deliberate. A maintainer adds the 2026-27 facts only from an official notice.

## Rules
`evaluateFact(fact, scheme, now)` returns one status, in this order:

| Status | Meaning |
| --- | --- |
| `invalid` | missing id or text, non-https or non-gov.in/nic.in source, malformed or future dates |
| `unverified` | not marked verified, or no source |
| `period_ended` | the scheme's `validThrough` day has passed (valid to the end of that day, IST) |
| `publication_date_missing` | the source states no publication date |
| `stale` | last verified more than 90 days ago |
| `current` | none of the above |

`evaluateWindow(scheme, academicYear, now)` gives `not_announced` unless an official dated notice for that academic year exists. A notice needs academic year, opening and closing day, publication date, last-verified day and an official https source. Extensions count only with their own official source and a later closing day. The newest notice for a year wins. A passed closing day is `closed`; an open or upcoming window older than 30 days since verification is `stale`, not open. Years are kept separate.

## Other pieces
- `diffFacts` and `publishRevision`: change alerts and a human-review gate (named editor, a different named reviewer, a note) that bumps the version and appends to `changeHistory`.
- `staleSources`: the re-check queue.
- `indicativeCheck`: four coarse answers (study stage, institution type, income band, category certificate yes/no/unsure). It refuses any other field, stores nothing, never says "eligible" and never asks for community, Aadhaar, bank details, phone, OTP or documents.
- `printableChecklist`: plain text with confirmed and not-confirmed items under separate headings.
- `BENEFIT_CATEGORY_NOTES`: keeps scholarship, coaching, fellowship, fee concession, stipend, reimbursement and loan assistance apart.

## Update workflow
1. Open the official notice or guideline. Record its URL, the publication date it states (null if none) and today as last verified.
2. Add or change the fact in the data file, bump the scheme `version`, and add a `changeHistory` entry.
3. A second person reviews (`publishRevision` records both names and the note).
4. Add an application window only from an official dated notice.

## Not done in this change
- No page or UI: no mobile, screen-reader, keyboard, low-bandwidth or print view yet.
- No multilingual explanations.
- Research coverage is partial: PM-YASASVI pre-matric, post-matric and umbrella facts only. SEED, SHREYAS, Top Class College, hostel, document-correction steps, rejection causes and helpdesk contacts are not verified.
- No accessibility validation and no integration tests beyond the service.
