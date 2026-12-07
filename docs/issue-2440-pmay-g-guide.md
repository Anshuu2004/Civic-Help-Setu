# PMAY-G rural house assistance: eligibility, selection and application journey (#2440)

## What it is
Versioned, source-grounded records for PMAY-G plus a small engine that decides what may be shown. It reuses the date, source and fact rules of the PMAY-U 2.0 engine (#2441) by import. Nothing is collected or sent anywhere.

- Data: `src/data/issue2440PmayGData.js`
- Engine: `src/services/issue2440PmayGService.js`
- Tests: `src/services/issue2440PmayGService.test.js` (`npx vitest run src/services/issue2440PmayGService.test.js`)

## Records (read from official sources on 2026-12-07)
| Record | Sources | Content |
| --- | --- | --- |
| Scheme | Framework for Implementation (2022) paras 3-6 and Annexure I; PIB 19 Nov 2024 and 1 Apr 2025; portal "Am I Eligible?" page | extension to 2028-29, list-based selection, eligible universe, automatic inclusion, priority and tie-breaks, revised exclusion criteria (13 to 10, Rs 15,000 a month), 2022 list kept as history, unit assistance Rs 1.20 / 1.30 lakh, funding pattern, top-up gap, MGNREGS days, toilet, house size, optional Rs 70,000 loan, house title |
| Selection | Awaas+ 2024 SOP (MoRD, 27 Dec 2024); Framework ch. 4; portal home page | self and assisted survey, eKYC, photos, declaration, corroboration, checks, Gram Sabha verification, 7-day publicity, 15-day complaint window, appellate committee, Permanent Wait List, Annual Select List |
| Construction | Framework ch. 5 and 9; portal home page; PIB | geo-tagged site photo, landless provision, registration details, sanction order and PMAY-G ID, first instalment in 7 working days, no contractor, 12 months, 7 stages and instalment mapping, payment tracking |
| Help | Framework ch. 12; portal home and Contact Us pages | grievance levels and 15-day disposal, CPGRAMS, Ombudsperson, helpline 1800-11-6446, PFMS support, officials directory |

65 facts in 4 records. Each fact has `value`, `quote` (25 words or fewer, machine-checked against the fetched text), `locator` (paragraph, printed page and PDF page), `sourceUrl`, `publishedOn` (or null with a stated basis), and `lastVerifiedOn`. Every record is `pending_review`.

## Status shown
No source states an application window or deadline, and PMAY-G is list-based, so the guide reports `no_open_window_announced` and `selectionModel: verified_list_and_survey`. The portal home page says survey enumeration is concluded, while circulars dated 10/09/2026 and 23/09/2026 grant extra time for the Awaas+ 2024 survey; the guide shows both and tells the user to ask the Gram Panchayat or Block office.

## Old text kept as history
The 2022 Framework exclusion list (13 parameters, Rs 10,000 a month) was revised (10 criteria, Rs 15,000 a month). It is returned under `historicalFacts` with a caveat and is never listed as current.

## Engine
`guideStatus`, `buildGuide`, `buildJourney` (ten ordered steps with fact references), `buildDocumentList` (sourced items versus items no source names), `helpRoute` (seven help topics, topic name only), `supersessionNotes`, `printableGuide`. Facts older than 90 days are withheld as stale.

## Not covered
No UI, no Hindi or other languages, no persistence, no per-State survey status or top-up amounts (no source read states them), no PDF of the Ministry's letter on survey commencement (scanned image, not machine readable), no state-level portals.
