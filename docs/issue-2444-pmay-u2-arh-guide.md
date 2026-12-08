# PMAY-U 2.0 ARH affordable rental housing access guide (#2444)

## What it is
A complementary slice for the Affordable Rental Housing (ARH) vertical. It reuses the #2441 date, source and freshness rules by import. Nothing is collected or sent anywhere. The guide does not invent a national tenant registration form: none exists in the sources read, and the engine never produces an application link.

- Data: `src/data/issue2444PmayU2ArhData.js`
- Engine: `src/services/issue2444PmayU2ArhService.js`
- Tests: `src/services/issue2444PmayU2ArhService.test.js` (`npx vitest run src/services/issue2444PmayU2ArhService.test.js`)

## Not repeated (already on main, cross-referenced in `CROSS_REFERENCES`)
General ARH rules (target groups, models, rent escalation, rent agreement, stock display, Model-2 size, builder grant) in the #2441 record `pmay-u2-arh`; ARH documents (#2446); land (#2459); appeals (#2460); scam warnings (#2464).

## New records (read from official sources on 2026-12-07)
| Record | Sources | Content |
| --- | --- | --- |
| Legacy versus current | PIB 27 Jul 2026 and 24 Mar 2025; pmay-urban.gov.in notice; Guidelines 5.3.6 A(vi) | the 2020 ARHC sub-scheme (history, with caveat) versus the ARH vertical, demand-driven with no target, the Expression of Interest is for entities, concession period set by bidding |
| Tenant conditions | Scheme Guidelines 5.3; FAQ | rental use only, rent deduction and aggregators, municipal charges at par with residential, employer access, dormitory standard, rent recovers investment, only government houses convert, vacate at end, hand-back after concession |
| Find and apply | ARH page, ARH login page, user manual | stock shown on the portal and ULB website, the ARH login page does not describe a tenant form, the manual's form sections cover BLC, AHP and ISS only |

26 facts in 3 records; every quote (25 words or fewer) was machine-checked against the fetched text.

## Not stated anywhere read (unverified gaps, never shown as requirements)
Tenant documents (identity, work or study proof), a national tenant registration form or window, tenure length, the initial rent, which projects operate now and where, and what the ARH page's "Applicant login" is for.

## Limits of the sources
The legacy ARHC portal (arhc.mohua.gov.in) could not be read (its certificate chain is untrusted here, and certificate checks were not bypassed). The Expression of Interest PDF is a scanned image and was not read, so no deadline is stated.

## Engine
`guideStatus` (label `institution_mediated_no_window_announced`), `buildGuide` (legacy facts returned separately as `historicalFacts`), `buildJourney` (eight steps), `listGaps`, `supersessionNotes`, `operatorListingGate` (the page of one named ULB, concessionaire or entity may be linked only if it is on an official https host and verified recently; availability is never asserted), `maxRentSchedule` (ceiling on rent increases for a rent the caller supplies: Model-1 8% every two years capped at 20% over 5 years, Model-2 8% every two years with no cap stated; both compounding readings returned), `printableGuide`.

## Not covered
UI, Hindi or other languages, persistence, a list of operating ARH projects, State rental housing policies.
