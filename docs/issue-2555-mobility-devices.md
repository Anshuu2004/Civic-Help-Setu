# Mobility devices (tricycles and wheelchairs): source-checked records and guide logic (#2555)

## What it is
Two source-grounded records and a small pure engine for manual and motorised tricycles and wheelchairs: the national ADIP scheme and the Tamil Nadu department's schemes. Nothing is collected or sent anywhere. Fact checks, freshness, route status, the scheme-period check, integrity and quote checks are reused by import from the disability-device engine (#2477, built on #2439).

- Data: `src/data/issue2555MobilityDevicesData.js`
- Engine: `src/services/issue2555MobilityDevicesService.js`
- Tests: `src/services/issue2555MobilityDevicesService.test.js` (`npx vitest run src/services/issue2555MobilityDevicesService.test.js`)

## Records (read from official sources on 2026-12-07)
19 facts, each with source URL, locator, quote of 25 words or fewer (machine-checked, case-sensitive, against the fetched text), a date or explicit basis and last-verified 2026-12-07. Sizes and SHA-256 of the fetched files are in `FETCH_EVIDENCE`.

- ADIP (scheme text of 26 September 2024 and comprehensive list of 9 July 2024), 12 facts: motorised tricycle/wheelchair rules (80% disability, age 16+, once in five years, subsidy Rs 50,000), the cognitive-impairment exclusion, the 40% relaxation for school students in Class IX to XII, the same-purpose rule, ALIMCO/NIs/CRCs-only supply, listed maximum prices (Li-ion motorised tricycle Rs 63,000; motorised tricycle with box Rs 45,000; hand-propelled tricycle Rs 10,000; one-hand-drive tricycle Rs 8,000), assessment before fitting, and the scheme's stated period.
- Tamil Nadu Commissionerate for Welfare of the Differently Abled (pages dated April 2024), 7 facts: tricycles, foldable wheelchairs, battery operated wheelchairs (muscular dystrophy or tetraplegia), modified wheelchairs (cerebral palsy), retrofitted petrol scooters, the district-officer application route and the printed grievance contact.

The eligibility income bands, documents, 3-year rule and the request routes are already in #2439, #2465, #2466 and (by text) the ADIP process guide #2486 and are not repeated.

## Rules in the engine
- `motorisedScreen`: fixed answers (disability band, age band, Class IX to XII, cognitive impairment, device in last five years) compared with the clauses; one reason per clause; never "eligible".
- `motorisedPriceGap`: listed maximum price against the Rs 50,000 limit, with both readings of the 50% income rule because the text does not say whether it applies.
- `nextMotorisedDate`: the five-year wording applied to a date.
- `tamilNaduDevicesForNeed`: a functional need matched with the department's printed conditions.
- The ADIP scheme period ended on 31 March 2026 and no continuation was found, so no ADIP route is shown as open; the Tamil Nadu route is office-mediated and never open.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not read: the Kerala assistive-device page (HTTP 403) and other States, current-year windows or lists, device prices for the State devices, prices of joystick and folding wheelchairs, the ARJUN form, status tracking, repair and replacement steps, and any continuation after 31 March 2026.
