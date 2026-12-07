# Electric two-wheeler incentives: records and engine (#2479)

## What it is
Source-grounded records for electric two-wheeler purchase incentives, plus a thin engine over the shared #2492/#2346/#2535 checks. Nothing is collected or sent anywhere.

- Data: `src/data/issue2479EvTwoWheelerData.js`
- Engine: `src/services/issue2479EvTwoWheelerService.js`
- Tests: `src/services/issue2479EvTwoWheelerService.test.js` (`npx vitest run src/services/issue2479EvTwoWheelerService.test.js`)

These are discounts on a vehicle you buy, not free scooters. No "free electric scooty" scheme was found in the sources read (`NOT_FOUND`).

## Records (read from official pages on 2026-12-07)
3 records, 36 sourced facts. Each fact has source URL, printed date (or a "not printed" basis), locator, a verbatim quote of 25 words or fewer (machine-checked against the fetched text) and last-verified date.

| Record | What it gives | Main sources | Status shown |
| --- | --- | --- | --- |
| PM E-DRIVE, registered e-2W (central) | Rs 2,500 per kWh capped at Rs 5,000 per vehicle, ex-factory price up to Rs 1.5 lakh; applied at the dealer through an e-Voucher; terminal date 31 Mar 2028, last claim date 31 Dec 2027; fund-limited | pmedrive.heavyindustries.gov.in, Gazette of India 10 Aug 2026 (S.O. 4424(E)), PIB backgrounder 1 Oct 2026 | Ongoing per source; applications not announced |
| Delhi EV Policy 2026, e-2W | Rs 10,000/kWh up to Rs 30,000 stepping down by year, ex-showroom price up to Rs 2.25 lakh; Rs 10,000 scrapping bonus; 100% road tax and registration fee exemption; apply on the portal within 30 days of the RC; paid by ABPS within 60 days; documents and grievance route | Delhi Gazette 30 Jun 2026, Transport Department operational guidelines (listed 8 Jul 2026) | Ongoing per source; no calendar window |
| Uttar Pradesh EV policy 2022 | 100% road tax and registration fee relief for 3 years from notification; one-year purchase subsidy | invest.up.gov.in (entry dated 14 Oct 2022; extension notice Aug 2024) | Source old; not confirmed as running |

`SOURCE_CONFLICTS` keeps visible: the PM E-DRIVE FAQ page's out-of-date "31st September 2024" terminal date; the 27 Mar 2026 (31 Jul 2026) versus 10 Aug 2026 (31 Mar 2028) e-2W dates; the Delhi table's year-to-rate mapping, which should be confirmed on the PDF; and the unconfirmed UP relief period.

## Rules in the engine
Reuses the #2492 rules (official https source, locator, 25-word quote, 90-day freshness, dated window with notice link, approved review needed for "open", source over a year old is not "ongoing"). Adds `isFreeVehicle` (true only for an in-kind record, none found), per-record source conflicts, journey, documents and a not-found list.

## Not done
UI, multilingual text, persistence, reviewer audit log, direct registration links (the Delhi subsidy portal was named but not opened), other states, a per-model price list, the Hindi UP extension order (text not extractable), and the legible-only reading of the 10 Aug 2026 Gazette tables.
