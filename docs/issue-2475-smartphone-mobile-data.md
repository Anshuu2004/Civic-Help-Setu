# Smartphone and mobile-data assistance: records and engine (#2475)

## What it is
Versioned, source-grounded records for smartphone, tablet and mobile-data assistance, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, freshness and version diffs are reused from the #2346 and #2535 engines.

- Data: `src/data/issue2475SmartphoneMobileDataData.js`
- Engine: `src/services/issue2475SmartphoneMobileDataService.js`
- Tests: `src/services/issue2475SmartphoneMobileDataService.test.js` (`npx vitest run src/services/issue2475SmartphoneMobileDataService.test.js`)

There is no assumed national free-phone scheme. The national items are PIB fact-checks of fake claims and two infrastructure programmes.

## Records (read from official pages on 2026-12-07)
10 records, 29 sourced facts (plus one reporting-portal fact). Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a short verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote and every printed date was checked by script against the fetched text.

| Record | Type | Main source | Status shown on 2026-12-07 |
| --- | --- | --- | --- |
| Viral "free recharge for school children" video | fake claim | AIR report of PIB fact check, 30 Apr 2026 | Warning |
| Viral "free three-month recharge" video | fake claim | AIR report of PIB fact check, 18 Aug 2026 | Warning |
| Viral "free gold, mobile phones, vehicles" video | fake claim | AIR report of PIB fact check, 4 Jan 2026 | Warning |
| PM-WANI public Wi-Fi | infrastructure | PIB releases 11 Dec 2024 and 12 Aug 2026 | Described as running; not a benefit to apply for |
| BharatNet Gram Panchayat connectivity | infrastructure | PIB releases 11 Dec 2024, 23 Jul 2025, 12 Aug 2026 | Same |
| West Bengal Taruner Swapna | cash grant, Rs. 10,000 to buy a tablet or smartphone | State budget speeches 11 Mar 2022 and 5 Feb 2026 | Ongoing per the Feb 2026 source; applications not announced |
| Gujarat NAMO e-Tablet | concession, Rs 1000 token | Knowledge Consortium of Gujarat page (last updated 29-06-2018) | Historical; the Digital Gujarat page says "under construction" |
| Rajasthan Mukhyamantri Digital Seva / Indira Gandhi Smartphone Yojana | in-kind smartphone plus 3-year data | 2022 RISL tender; Jan Aadhaar scheme list | Source undated; not confirmed as running |
| Kerala K-FON free internet | service, economically backward households | K-FON FAQ (no date printed) | Source undated; not confirmed as running |
| Smartphones for Anganwadi Workers | worker-only tool | PIB 18 Mar 2026 | Not open to the public |

Already covered elsewhere and not repeated: Uttar Pradesh DigiShakti tablets and smartphones (#2461, `up-digishakti-tablet-smartphone-2021-22`), ADIP aids including smartphones (#2439, `adip-aids-and-appliances`), and the "free laptop" fake claim (#2439, #2461).

## Rules in the engine
- A fact is shown only with an https official source (`gov.in`, `nic.in`, `ac.in`, `edu.in`), a locator, a quote of at most 25 words, valid dates (not in the future, verified not before published), a publication date or an explicit basis, and verification within 90 days. Otherwise it is withheld as `unverified` or `stale`.
- Record status: no shown fact means `unverified`; any stale fact means `stale`; a fact-check record is a `warning`; a record marked historical is `historical`; otherwise the date of the latest official source decides: none means `source_undated_status_unconfirmed`, older than 365 days means `source_old_status_unconfirmed`, else `ongoing_per_source`. Only `ongoing_per_source` is shown as running, and it never says that applications are open.
- No application window is invented. Every record states `not_announced` or `not_applicable` for applications, because no dated window was found for any of them.
- Benefit type is one of cash-dbt, in-kind, concession, service, infrastructure, warning or official-tool, each with a plain meaning so a cash grant, a token-price tablet and a free phone are not confused.
- `indicativeMatches` takes only `need` and `region` from fixed lists, rejects anything else, never says "eligible", flags fake-claim records as warnings and never offers worker-only items to the public.
- The warnings tell people not to pay agents or share OTPs, and that Aadhaar, bank details and original documents are not collected here.

## Update workflow
1. Open the official page, copy only stated facts with a verbatim quote and locator, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry, run `diffRecords` and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days. When a state announces a window, record it with its printed opening and closing dates and the notice link.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual explanations, persistence, a reviewer audit log, and any registration or status-tracking link beyond the labelled discovery and reporting links in `OFFICIAL_LINKS`. Not read: the West Bengal Chief Minister's Office page and undertaking portal for Taruner Swapna (host unreachable, so family income limit and application steps are absent); Rajasthan eligibility lists, camps and current status; any Chhattisgarh or Punjab official page (only news reports exist, which are not official sources); Gujarat Social Justice tablet pages (host unreachable). Grievance contacts are not recorded except the K-FON toll-free number as printed on its FAQ.
