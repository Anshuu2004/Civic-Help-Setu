# PMAY-U 2.0 overview and four housing-benefit pathways: records and engine (#2441)

## What it is
Versioned, source-grounded records for PMAY-U 2.0 and its four verticals (BLC, AHP, ARH, ISS), plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2441PmayU2OverviewData.js`
- Engine: `src/services/issue2441PmayU2OverviewService.js`
- Tests: `src/services/issue2441PmayU2OverviewService.test.js` (`npx vitest run src/services/issue2441PmayU2OverviewService.test.js`)

The older `src/data/publicHousingSchemeData.js` has a short PMAY-U entry with no source locators and no dates. This work does not change it; the new records are the sourced version of the same scheme.

## Records (read from official documents on 2026-12-07)
| Record | Main source | Facts |
| --- | --- | --- |
| Scheme-wide rules | PMAY-U 2.0 Scheme Guidelines (MoHUA, cover "September 2024"), hosted at pmaymis.gov.in; MIS "Instruction", FAQ and home pages | period from 01.09.2024, CSS/Central Sector structure, no-pucca-house condition, EWS/LIG/MIG income bands, 20-year prior-assistance rule, priority groups, residence cut-off, house title, lock-in, undertaking, Aadhaar requirement (not collected here), selection committee, how to apply (portal, CSC, ULB), vertical cannot be changed, "form is not an approval", status tracking, grievance, helpline numbers |
| BLC | Guidelines paras 5.1, 8.1, 9.7; Instruction page | EWS only, own land, landless patta, 30-45 sqm, assistance table, 40:40:20 DBT instalments, 12-18 month timeline |
| AHP | Guidelines paras 5.2, 8.1; Instruction page | EWS, supply-side, Redeemable Housing Voucher, project rules (25% EWS, 100 houses, RERA), applying for whitelisted projects, booking amount, allotment |
| ARH | Guidelines para 5.3; Instruction page; FAQ | EWS/LIG, in-kind rental, Model-1 and Model-2, rent escalation, stock display, entity rules, Rs 3,000/sqm builder grant |
| ISS | Guidelines para 5.4; FAQ; Instruction page | loans disbursed on or after 01.09.2024, 4% on first Rs 8 lakh up to 12 years, loan Rs 25 lakh, house Rs 35 lakh, 120 sqm, subsidy up to Rs 1.80 lakh in 5 yearly instalments, exclusions, applying through the portal |

61 facts across 5 records. Each fact has `value`, `quote` (short passage), `locator` (paragraph, printed page and PDF page; printed page = PDF page minus 14), `sourceUrl`, `publishedOn`, `publicationBasis` and `lastVerifiedOn`. `publishedOn` is `2024-09` for the guidelines (only the month is printed) and `null` for portal pages that show no date; it is never guessed. Every record is `pending_review`.

## Application status
No application window, deadline or "applications open" notice appears in the guidelines or the portal pages read. Every record therefore reports `not_announced`. The scheme period (five years from 01.09.2024) is reported separately as `scheme_period_started`, with `periodEndNotStated: true`; it never turns a window into "open".

## Rules in the engine
- Source must be https on an official host (`gov.in`, `nic.in`; exact host or subdomain; look-alikes, shorteners and IP links refused).
- A fact is shown only with value, quote, locator, official source and a valid last-verified date. A fact verified more than 90 days ago is withheld as stale, not shown as current.
- A window is `open` only with both dates, an official notice link, an approved review, fresh verification, and today inside it. Closing day valid to 23:59:59 IST.
- `indicativePathways` accepts only `ownsPuccaHouse`, `incomeBand` and `goal`, rejects anything else, never says "eligible", and returns nothing relevant for a family that owns a pucca house or earns above Rs 9 lakh.
- `diffRecords` lists changes between versions and marks them for human review. `printableOverview` gives a plain-text sheet with locators and the fraud warning.

## Things the official sources do not say (kept as unverified)
- Whether applications are open now, any deadline, or the scheme end date.
- How a tenant applies for ARH, the rent, or the documents for ARH.
- The booking amount for AHP and the sale-price ceilings (set by States).
- The FAQ says "up to the eligible loan amount" in one answer and "8 lakh" in another for the ISS processing fee; both are kept.
- The portal home page prints a non-government email address; it is not reproduced.

## Update workflow
1. Open the official document or page, copy only stated facts, set `lastVerifiedOn` to the day checked, leave `publishedOn` null if no date is shown.
2. Bump `version`, add a `history` entry, run `diffRecords` and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days; re-check the application window on the portal each time.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual explanations, persisted reviewer audit log, State-specific rules (income limits, cut-off dates, local forms), the Angikaar campaign, and the document checklist (separate issue #2446).
