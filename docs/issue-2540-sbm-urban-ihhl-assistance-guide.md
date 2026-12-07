# SBM-Urban 2.0 individual household toilet assistance guide: records and engine (#2540)

## What it is
Versioned, source-grounded records for Swachh Bharat Mission-Urban 2.0 household toilet assistance, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, window states and statuses are reused from the #2492 engine (built on #2346 and #2535). One addition: the engine accepts the host `sbmurban.org` (the mission's own portal, which hosts the guidelines PDF) as an extra official host, with a recorded reason and a "maintainer to confirm" note in `EXTRA_OFFICIAL_HOSTS`, because the gov.in host that carried the guidelines was unreachable on the day.

- Data: `src/data/issue2540SbmuIhhlData.js`
- Engine: `src/services/issue2540SbmuIhhlService.js`
- Tests: `src/services/issue2540SbmuIhhlService.test.js` (`npx vitest run src/services/issue2540SbmuIhhlService.test.js`)

## Records (read from official pages on 2026-12-07)
4 records, 26 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer, machine-checked against the fetched text; the PDF was extracted with pdftotext, which drops the rupee sign) and `lastVerifiedOn`.

| Record | Benefit type | Main source | Status shown |
| --- | --- | --- | --- |
| Central and State shares per toilet (4,000 central; 2,667 State in other States; 10,800 / 1,200 North East and Hilly; assumed cost 30,000; no household contribution stated) | incentive | SBM-U 2.0 operational guidelines, Oct 2021, s.4.5.1 | Ongoing per source; applications not announced |
| Eligibility, tenure (no land-title condition, slums and unauthorised colonies included), design (30 m sewer rule), upkeep, and how community toilets differ | incentive | Guidelines s.5.1, 5.2 | Ongoing per source |
| Applying through UMANG or mSBM, ULB verification within 7 working days, geo-tagged photographs, payment to Aadhaar-linked account (6 numbered steps) | service | Guidelines s.5.1.5 | Ongoing per source |
| Mission status and complaint routes | service | PIB 12 Oct 2021, 20 May 2026, 19 Jun 2026; guideline; home page | Ongoing per source |

The Cabinet approved the mission until 2025-26. No extension order was read (the MoHUA scheme page renders in the browser and returned no text), so no later end date is stated; PIB reports of May and June 2026 show the mission still under review. The 1969 helpline is labelled as a public-toilet checklist item.

## Rules in the engine
- A fact is shown only with an https official source, locator, quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days.
- An application is open only for a dated window printed on an official notice with an approved review. None was found, so every record reads `not_announced`.
- A source older than a year never makes a scheme "ongoing".
- Each journey step lists its supporting facts; a step whose fact is withheld is marked not fully sourced.

## Not done
UI (mobile, offline view), multilingual text, persistence, the UMANG and mSBM app screens, ULB and State orders, the IHHL page on swachhbharaturban.gov.in (connection failed), the MoHUA scheme page, any extension order, and the grievance portal content.
