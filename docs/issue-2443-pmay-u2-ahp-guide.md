# PMAY-U 2.0 AHP project discovery and allotment guide (#2443)

## What it is
A complementary slice for the Affordable Housing in Partnership (AHP) vertical, built mainly on the MoHUA "AHP Standard Operating Procedure" (cover "April 2026"), which is newer than the September 2024 Scheme Guidelines already on main. It reuses the #2441 date, source and freshness rules by import. Nothing is collected or sent anywhere.

- Data: `src/data/issue2443PmayU2AhpData.js`
- Engine: `src/services/issue2443PmayU2AhpService.js`
- Tests: `src/services/issue2443PmayU2AhpService.test.js` (`npx vitest run src/services/issue2443PmayU2AhpService.test.js`)

## Not repeated (already on main, cross-referenced in `CROSS_REFERENCES`)
AHP rules and the assistance table (#2441 record `pmay-u2-ahp`), documents (#2446), land title (#2459), appeals (#2460), scam warnings (#2464).

## New records (read from official sources on 2026-12-07)
| Record | Sources | Content |
| --- | --- | --- |
| Discovery | AHP SOP sections 2, 3 and 5; FAQ | how ULBs and agencies list projects on the portal, what a listing should show, ULB verification before a project is visible, whitelisted meaning, RERA and no change of proponent |
| Application | AHP SOP section 4 | routes (portal, CSC, ULB), steps, Aadhaar authentication on the official portal only, form sections, 100 kb income upload, optional project entry, Application ID, "no right or claim", prior-allotment rule, no GoI reimbursement of developer-collected money for ineligible applicants |
| Booking and allotment | AHP SOP 5.1-5.3; Guidelines 5.2.16, 9.9.1 | 5-10% booking money, construction-linked payment plan, launch conditions, attachment to a project, allotment after house registration, 100% occupancy aim, voucher timing, buy-back, grievance mechanism |
| Project milestones | Scheme Guidelines 5.2.10-5.2.15, 9.8, 9.9, 9.10 | public-project instalment conditions, house-wise release, five geo-tag stages, delay rule, recovery from failing agencies, single-instalment voucher, TIG |

45 facts in 4 records; every quote (25 words or fewer) was machine-checked against the extracted text. The SOP PDF uses ligature glyphs; its text was extracted with PyMuPDF and the glyphs mapped to "ti", "ft", "tt" and "ff" before checking.

## Where official texts differ (kept as caveats, not resolved)
- Booking amount: Guidelines give no percentage; the SOP gives 5-10% of the beneficiary share.
- Voucher timing: Guidelines para 9.9.1 says at registration or purchase; the SOP and para 5.2.16 B(x) say on verified occupancy. The Scheme Guidelines prevail (SOP disclaimer 4).
- Income certificate upload: 100 kb in the AHP SOP versus 200 kb in the older BLC manual.

## Not stated anywhere read (listed as unverified gaps)
Cancellation and refund of booking money, any draw or lottery rule, and unit price, payment dates and booking amount for a named project. No project is named and none is shown open.

## Engine
`guideStatus`, `buildGuide` (carries gaps), `buildStages` (eight stages; only the allotment stage has `isAllotment`), `projectListingGate` (a registration link for one project needs a dated official notice, official hosts, whitelisted or sanctioned status and a checked RERA registration; open only inside a dated window), `bookingAmountRange` (5-10% arithmetic, states no refund rule), `supersessionNotes`, `listGaps`, `printableGuide`. Facts older than 90 days are withheld as stale.

## Not covered
UI, Hindi or other languages, persistence, any specific project, State affordable-housing policies and State RERA lookups.
