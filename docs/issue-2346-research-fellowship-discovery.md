# National research fellowship discovery guide: records and engine (#2346)

## What it is
Versioned, source-grounded records for national research fellowships plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2346ResearchFellowshipData.js`
- Engine: `src/services/issue2346ResearchFellowshipService.js`
- Tests: `src/services/issue2346ResearchFellowshipService.test.js` (`npx vitest run src/services/issue2346ResearchFellowshipService.test.js`)

## Records (read from official pages on 2026-12-05)
| Record | Source | What is recorded |
| --- | --- | --- |
| ICSSR Doctoral Fellowship | icssr.org/doctoral-fellowship | age, qualification, duration, benefit wording (page text contains two figures for the contingency grant; kept as stated, unreconciled), how to apply. No dates: not announced. |
| ICSSR Post-Doctoral Fellowship | icssr.org/post-doctoral-fellowship | eligibility, duration, benefit, how to apply. No dates. |
| ICSSR Senior Fellowship | icssr.org/senior-fellowship | eligibility, duration, benefit, how to apply. No dates. |
| UGC Fellowship and Research Grants portal | frg.ugc.ac.in | five listed schemes; window 2022-09-05 to 2022-10-10 shown, so closed; no newer window found. |
| Joint CSIR-UGC NET (JRF eligibility) | csirnet.nta.ac.in | purpose and latest cycle listed (June 2025); no dates shown, so not announced. |
| UGC notice watch | ugc.gov.in | a public notice on NET for Ph.D. admission dated 04/12/2026 and the helpline listed on the home page. The PDF is a scanned image that was not read, so its content is not summarised. |
| ICMR/DHR HRD fellowships (pointer) | icmr.gov.in | only a pointer to schemes.dhr.gov.in/hrdinfo; no details recorded. |

Each fact has `value`, `sourceUrl`, `publishedOn`, `lastVerifiedOn`. `publishedOn: null` means the page shows no date; it is never guessed. Each record has `version` and `history`. Every record is `pending_review`: no maintainer has approved them, so no application window can be shown as open.

## Rules in the engine
- Source must be https on an official host (`gov.in`, `nic.in`, `ac.in`, `edu.in`, exact host or subdomain; look-alikes, shorteners and IP links refused). `icssr.org` is a listed exception that the maintainer must confirm before approval.
- A fact older than 90 days since verification is withheld as stale, not shown as current.
- A window is `open` only with both dates, an official notice link, an approved review, fresh verification, and today inside it. The closing day is valid to 23:59:59.999 IST. Closed windows stay closed; missing dates mean `not_announced`.
- `indicativeMatches` accepts only `studyLevel` and `stream`, rejects anything else and never says "eligible".
- `diffRecords` lists changes between versions and marks them for human review. `printableGuide` gives a plain-text checklist with provenance.

## Update workflow
1. Open the official page, copy only stated facts, set `lastVerifiedOn` to the day checked, leave `publishedOn` null if no date is shown.
2. Bump `version`, add a `history` entry, run `diffRecords` and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual explanations, grievance/helpdesk and document-readiness content, a persisted reviewer audit log, and most fellowships (DBT, ICMR JRF details, CSIR schemes, SJSA, AICTE and others) are not included. Several official sites could not be read.
