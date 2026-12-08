# PM Vishwakarma: eligibility, registration and toolkit e-voucher records and engine (#2490)

## What it is
Versioned, source-grounded records for PM Vishwakarma eligibility, registration, verification and the toolkit e-voucher, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, record status and version diffs are reused from the #2492, #2535 and #2346 engines.

- Data: `src/data/issue2490PmVishwakarmaEligibilityData.js`
- Engine: `src/services/issue2490PmVishwakarmaEligibilityService.js`
- Tests: `src/services/issue2490PmVishwakarmaEligibilityService.test.js` (`npx vitest run src/services/issue2490PmVishwakarmaEligibilityService.test.js`)

The general toolkit record (#2439) and the tailor-trade facts (#2492) are cross-referenced, not repeated.

## Records (read from official sources on 2026-12-07)
3 records, 28 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote was machine-checked against the fetched text.

| Record | Covers | Sources |
| --- | --- | --- |
| Eligibility and registration | age 18, trade, prior-loan rule (5 years), one member per family, government service, registration route, documents named, no fee, three-stage verification, scheme period to 2027-28 | Guidelines for Implementation PDF (Para 1.6, 4, 5.1, 5.2, 6.1); portal FAQ 7, 24, 25; PIB 16 Sep 2026 |
| Training and toolkit e-voucher | skill assessment first, up to Rs. 15,000 e-voucher at designated centres, no toolkit without training, Basic Training 40 hours, Rs. 500 per day stipend | Guidelines Para 3.2, 3.3; portal FAQ 17; portal home; PIB 16 Sep 2025 and 16 Sep 2026 |
| Help and grievance | CSC, MSME-DFO, DIC, scheme e-mail, toll-free helpline, District Implementation Committee grievance role | Portal FAQ 20, Contact Us; Guidelines Para 8.3 |

Two source conflicts are shown, not resolved: the guidelines allow CSC or portal self-application while PIB (Sep 2026) says CSCs only; and the portal home page calls the toolkit a "grant" while the guidelines describe e-vouchers.

## Rules in the engine
- A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates or an explicit "not printed" basis, and verification within 90 days. Otherwise it is withheld as `unverified` or `stale`.
- No application window is recorded because no dated official notice was found. `open` needs a window with a notice link and an approved review; nothing is shown as open today.
- Record status uses the date of the latest official source: a source older than 365 days is `source_old_status_unconfirmed`. `ongoing_per_source` never says that applications are open.
- `applicationJourney` returns nine numbered steps; a step is withheld when any fact it relies on cannot be shown.
- `selfCheck` takes five fixed choices (no free text), rejects anything else and never says "eligible".

## Not done
UI, multilingual explanations, persistence, a reviewer audit log and any direct registration link (the portal login routes were not used). Not found on any official page read: a dated notice that registration is open or closed, a list of designated centres for the e-voucher, and the State and UT nodal officer list (linked on the Contact Us page, not read). The 2023 and 2026 PIB releases already used in #2492 were not re-read.
