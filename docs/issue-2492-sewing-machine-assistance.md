# Sewing machine and tailoring equipment assistance: records and engine (#2492)

## What it is
Versioned, source-grounded records for sewing machine and tailoring equipment assistance, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, freshness and version diffs are reused from the #2346 and #2535 engines.

- Data: `src/data/issue2492SewingMachineAssistanceData.js`
- Engine: `src/services/issue2492SewingMachineAssistanceService.js`
- Tests: `src/services/issue2492SewingMachineAssistanceService.test.js` (`npx vitest run src/services/issue2492SewingMachineAssistanceService.test.js`)

No national "free silai machine" scheme was found in official sources. The central route is the PM Vishwakarma tailor trade.

## Records (read from official pages on 2026-12-07)
9 records, 35 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis` when none is printed), `locator`, a short verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote and every printed date was checked by script against the fetched text. Some quotes are Hindi or Marathi as printed.

| Record | Benefit type | Main source | Status shown on 2026-12-07 |
| --- | --- | --- | --- |
| PM Vishwakarma, Tailor (Darzi) trade | e-voucher toolkit up to Rs. 15,000, Rs. 500 per day training stipend; registration through CSCs only | PIB 20 Sep 2023 and 16 Sep 2026; portal contact page | Ongoing per a Sep 2026 source; applications not announced |
| Tamil Nadu: Free Supply of Sewing Machine (Social Welfare) | in-kind; family income up to Rs.1,20,000 | tnsocialwelfare.tn.gov.in (page stamp 24-11-2026) | Ongoing per source; application steps not on the page |
| Tamil Nadu (Krishnagiri page): Backward Classes sewing machines | in-kind; income limit Rs.72,000 on that page | krishnagiri.nic.in (last updated 21.06.2018) | Historical |
| Karnataka, Raichur 2025-26 | in-kind, free of charge | raichur.nic.in notice, 08/08/2025 to 08/09/2025 | Closed |
| Karnataka, Kalaburagi 2023-24 | in-kind, free of charge, 550 machines | kalaburagi.nic.in notice, 01/09/2023 to 30/09/2023 | Historical |
| Karnataka, Bangalore Rural 2026-27 | in-kind electric machines | bangalorerural.nic.in notice, 13/11/2026 to 30/11/2026 | Closed |
| Karnataka, Bidar 2026-27 | in-kind electric machines, self-employed | bidar.nic.in, 16/09/2026 to 09/10/2026 | Closed |
| Maharashtra, Zilla Parishad Jalna 2024-25 | in-kind, SC sub-plan women | zpjalna.maharashtra.gov.in, 01/07/2025 to 30/07/2025 | Closed |
| Haryana HBOCWW Board sewing machine scheme | grant, page lists Rs.4500; one year membership; once only | hrylabour.gov.in, saralharyana.gov.in (undated) | Source undated; not confirmed as running |

The general PM Vishwakarma toolkit record is in the #2439 directory (`pm-vishwakarma-toolkit`) and is cross-referenced, not repeated.

## Rules in the engine
- A fact is shown only with an https official source (`gov.in`, `nic.in`, `ac.in`, `edu.in`), a locator, a quote of at most 25 words, valid dates (not in the future, verified not before published), a publication date or an explicit basis, and verification within 90 days. Otherwise it is withheld as `unverified` or `stale`.
- Application window: only dates printed on an official notice, with a notice link. `open` needs an approved review; the same dates on an unreviewed record are `dates_in_range_pending_review`. A passed closing day is `closed`, a future start is `upcoming`, a malformed window makes the record `unverified`, and no window is `not_announced`. The engine never guesses a window or a later round.
- Record status order: no fact shown is `unverified` or `stale`; a historical record is `historical`; then the window decides; with no window the date of the latest official source decides (none: `source_undated_status_unconfirmed`; over 365 days: `source_old_status_unconfirmed`; otherwise `ongoing_per_source`, which never says that applications are open).
- Benefit type is one of in-kind, grant, e-voucher, concession, loan or service, with a plain meaning so a voucher, cash and a free machine are not confused.
- `indicativeMatches` takes only `region` and `audience` from fixed lists, rejects anything else and never says "eligible".
- The warnings tell people not to pay agents or share OTPs, and that Aadhaar, bank details and original documents are not collected here.

## Update workflow
1. Open the official page, copy only stated facts with a verbatim quote and locator, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry, run `diffRecords` and have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days, and whenever a district or department publishes a new round, recording its printed dates and notice link.

## Not done
UI (mobile, screen reader, keyboard, low-bandwidth views), multilingual explanations, persistence, a reviewer audit log, and any direct registration link (the labelled links in `OFFICIAL_LINKS` are information pages; the Karnataka online forms and PDF attachments were not opened). Not read because the host was unreachable or no official page was found: the Tamil Nadu Adi Dravidar and Tribal Welfare scheme, the Gujarat sewing classes assistance, the Haryana SC/BC tailoring course, any Rajasthan, Bihar or Delhi scheme, and the Haryana Labour Welfare Board item for factory workers. Grievance contacts are not recorded except the PM Vishwakarma helpline numbers as printed on its contact page.
