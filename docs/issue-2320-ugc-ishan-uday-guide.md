# UGC Ishan Uday (North Eastern Region) scholarship guide: records and engine (#2320)

## What it is
Versioned, source-grounded records for the UGC "Ishan Uday" Special Scholarship Scheme for the North Eastern Region, plus a pure engine that decides what may be shown. Nothing is collected, stored or sent anywhere.

- Data: `src/data/issue2320IshanUdayData.js`
- Engine: `src/services/issue2320IshanUdayService.js` (reuses date/source/fact helpers from `issue2346ResearchFellowshipService.js`)
- Tests: `src/services/issue2320IshanUdayService.test.js` (`npx vitest run src/services/issue2320IshanUdayService.test.js`)
- Note: an earlier generic workflow service for issue #2300 exists (`issue2300UgcIshanUdayNerService.js`). It holds no scheme facts; this guide is separate and does not change it.

## Sources read on 2026-12-07 (official only)
| Record | Source | Notes |
| --- | --- | --- |
| Guidelines v1 | ugc.gov.in/pdfnews/2648442_final-NER-guidelines.pdf | No date printed (file metadata 2016-03-17 is not a publication date). Historical. |
| Guidelines v2 | scholarships.gov.in/public/schemeGuidelines/ISHAN_UDAY_GUIDELINE.pdf | Refers to 2017-18 applications; no date printed. Historical. |
| Guidelines v3 | scholarships.gov.in/public/schemeGuidelines/Guidelines_ISHAN UDAY_2324.pdf | Cover "(2021)"; special note covers 2026-27; linked as "Specifications" on the NSP 2026-27 list. Current reference. |
| FAQ | scholarships.gov.in/public/FAQ/FAQ_Ishanuday.pdf | File no. 1-9/2025(SA-III); no date printed. |
| UGC scheme page | ugc.gov.in/Scholarships/stu_Scholarship5 | 10,000 slots, Rs 80,000 per annum, tenure "3 to 5 years"; no dates or notices. |
| Helplines | ugc.gov.in home page | UGC scholarship helpline and NSP helpline. |
| Cycle 2026-27 | scholarships.gov.in/All-Scholarships | Scheme open from 16-09-2026; student application till 31-12-2026; defective verification and institute verification till 15-01-2027; DNO/SNO/MNO verification till 31-01-2027. The page prints "Last update on November 2026" only. |

Each fact stores `value`, `sourceUrl`, `publishedOn`, `locator` (page/section/FAQ number), a short `quote` and `lastVerifiedOn`. `publishedOn: null` means the document prints no publication date; it is never guessed.

## Status and conflicts
- No official source read says the scheme was renamed, merged, paused, discontinued or replaced. It is on the NSP 2026-27 list under UGC.
- Amount: v1/v2 show Rs 5,400 / Rs 7,800 per month; v3, the FAQ and the UGC page show Rs 8,000 x 10 months (Rs 80,000 a year). Older figures are kept as `historical` and never shown as current. The sources do not say the older figures were withdrawn.
- Institution test: v3 section 3 mentions NAAC accreditation; its special note says the 2025-26 criteria (no NAAC mention) continue for 2026-27.
- Non-promotion: v1 allowed one repeat year; v3 says forfeit.
- The UGC page shows the portal as `scholarship.canarabank.in` in text while the link goes to `scholarships.gov.in`.
- The three guideline versions are ordered by date; no source states that one replaces another, and the records say so.

## Engine rules
- A fact is shown only with an official https source and a verification date not older than 90 days; otherwise it is withheld as stale or unverified. Facts of `historical` records are labelled historical.
- `evaluateCycle` states: `not_announced`, `upcoming`, `open`, `closing_soon` (7 days or fewer), `renewal` (renewal-only window), `under_verification` (student window over, a verification window running), `closed`, `unverified`, `stale`, `invalid`. A cycle whose last window has passed is `closed` even if unreviewed or stale. Any other state needs an approved review and a dated notice; the NSP listing has no notice date, so the 2026-27 cycle is `unverified` (its `listedPhase` is reported) until a maintainer approves it and records a dated notice.
- `indicativeEligibility` and `evaluateRenewal` accept fixed multiple-choice words only (no free text, no identifiers) and return `may_be_relevant`, `unclear` or `likely_not_matching`; never "eligible". Income is a band: exactly Rs 4.50 lakh is not below the limit (`incomeBand`).
- `expiryWarnings` lists records by urgency (`invalid`, `expired`, `expiring_soon` within 14 days, `ok`). `reviewGate` returns blockers for a new version: version bump, history entry, official sources, locator and quote on every fact, valid dates, supersession note, author different from reviewer. It never approves.
- `statusMessage` gives language-ready text with an explicit English fallback flag.

## Update workflow
1. Open the official document, copy only stated facts with page/section and a short quote, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry and a `supersessionNote`, run `reviewGate` and `compareVersions`, have a second person review before changing `reviewStatus`.
3. When a dated UGC or NSP notice exists for a cycle, record `noticeDate`/`noticeUrl`. Re-verify at least every 90 days.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views) and automated accessibility checks, real translations beyond the English message table, a persisted reviewer audit log, a scheduled job that sends expiry warnings, and the content of the UGC public notice on results (scanned image, not read). See `NOT_VERIFIED` in the data file for facts that could not be confirmed.
