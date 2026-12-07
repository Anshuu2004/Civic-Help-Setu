# Fodder development and chaff-cutter assistance for livestock keepers (#2565)

## What it is
Source-grounded records and a small offline engine on central and State support for fodder seed, fodder processing (chaff cutters, silage, hay, fodder blocks), fodder land and storage. Nothing is collected or sent anywhere. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2565FodderChaffCutterData.js`
- Engine: `src/services/issue2565FodderChaffCutterService.js`
- Tests: `src/services/issue2565FodderChaffCutterService.test.js` (`npx vitest run src/services/issue2565FodderChaffCutterService.test.js`)

## Main findings (read on 2026-12-07)
- The central fodder support is the National Livestock Mission (NLM) Sub-Mission on Feed and Fodder Development (DAHD). Its machinery support is an entrepreneur scheme: 50% capital subsidy up to Rs 50 lakh through a bank loan, for hay, silage, TMR and fodder-block units. A heavy-duty chaff cutter is one item in a 2000-2400 tonne a year silage unit. No stand-alone household chaff-cutter subsidy was found in the January 2025 NLM guidelines.
- An individual farmer's chaff cutter appears in the farm mechanization scheme (SMAM, Department of Agriculture and Farmers Welfare): 40% of machine cost, or 50% for small and marginal, SC/ST, women and North-East or Himalayan farmers, up to a machine-wise cap in Annexure-I. The per-machine rupee cap could not be read reliably from the PDF table, so none is stated.
- Rashtriya Gokul Mission has fodder only inside institutions (heifer rearing centres, semen stations). Its farmer services are covered in the Gokul Mission work (#2506, #2526) and are referred to as text only.
- The NLM portal says online loan applications "shall be started soon" and gives no date, so no window is shown as open. A DAHD memorandum of 15 April 2026 and a portal notice give 2026 deadlines for projects already approved (31 December 2026 on the portal; the memorandum said 30 September 2026).
- State example: Odisha 2020-21 sheets (chaff cutter Rs 6,000 central share per unit, silage unit, seasonal minikits, perennial fodder). Shown as a past-year example, never as an offer. No current-year State page was found.

## Records
7 records, 50 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source |
| --- | --- |
| NLM fodder sub-mission overview | NLM operational guidelines (Jan 2025, dahd.gov.in); Lok Sabha answer 4 Aug 2026 |
| NLM 50% subsidy for silage, hay and fodder-block units (chaff cutter as an item) | NLM guidelines, Activity II and Annexure VII |
| NLM application route and 2026 timelines | NLM guidelines; NLM portal; DAHD OM 15 Apr 2026 |
| NLM fodder seed and fodder land | NLM guidelines, Activities I, IV, V, Annexure XIX |
| Chaff cutter for individual farmers under SMAM | SMAM Operational Guidelines 2025 (farmech.dac.gov.in); PIB 9 Jul 2026 |
| Rashtriya Gokul Mission: fodder only in institutions | RGM operational guidelines |
| Odisha 2020-21 examples (historical) | fard.odisha.gov.in scheme sheets |

## Engine additions
`nlmSubsidyIllustration` (50%, Rs 50 lakh cap, two instalments, 10% margin), `nlmDeadlineCheck` (for already-approved projects only), `indicativeRoutes` (two fixed choices, sends a household chaff cutter to the right scheme), `journeyOutline`, `printableGuide`. The Parliament (sansad.in) and NLM portal (udyamimitra.in) hosts are added to the accepted official domains because the #2346 list has government domains only; a maintainer should confirm them.

## Rules enforced
- Facts shown only with an official https source, locator, short quote, date or basis, and a last-verified date within 90 days.
- The Odisha 2020-21 record is `superseded_historical` and never current. No record shows an open application window; every record is `pending_review`.
- No Aadhaar, bank details, OTP or document collection; no office phone numbers.

## Not covered
UI, multilingual text, persistence. Not read: any State other than Odisha, the 2020 NLM amendment on chaff cutters and the DAHD fodder leaflet (links not served), SMAM per-machine caps and State SMAM portals, supplier lists, State office contacts, and an NLM portal opening date (none found).
