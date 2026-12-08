# Odisha Class IX bicycle incentive: source-checked record and guide logic (#2483)

## What it is
One source-grounded record and a small pure engine for the Odisha Chief Minister's Free Bicycle Distribution scheme (a Rs 2,600 incentive for Class IX students to buy a bicycle). Nothing is collected or sent anywhere. Fact checks, freshness, route status, integrity and quote checks are reused by import from the disability-device engine (#2477, built on #2439).

- Data: `src/data/issue2483OdishaBicycleData.js`
- Engine: `src/services/issue2483OdishaBicycleService.js`
- Tests: `src/services/issue2483OdishaBicycleService.test.js` (`npx vitest run src/services/issue2483OdishaBicycleService.test.js`)

## Record (read from official sources on 2026-12-07)
12 facts, each with source URL, locator, quote of 25 words or fewer (machine-checked, case-sensitive, against the fetched text), a date or explicit basis and last-verified 2026-12-07. Sizes and SHA-256 of the fetched files are in `FETCH_EVIDENCE`.

Main source: Chapter 8 "Student's Entitlements" of the CAG performance audit on school education in Odisha (it audits 2018-23 and cites a Department reply of October 2024; no publication date is printed). It gives the entitlement (Rs 2,600 for Class IX, School and Mass Education circulars of 29 December 2017 and 1 October 2021), the history (Class X in 2011, Class IX from 2016-17), the money flow (Director of Secondary Education to District Education Officers to students' bank accounts as recommended by the school), the headmaster's role, coverage numbers (28.95 lakh eligible, 27.22 lakh paid, 1.73 lakh deprived), the Department's reply, the reasons students were left out and a 2022-23 student feedback sample. The Department's scheme list is cited only to say its "Free Bicycle Scheme" PDF is an unreadable Odia-font scan and is used for no rule.

The incentive is a cash payment into a bank account to buy a bicycle, not a bicycle handed over. The record is school-mediated and shown as `audit_period_current_year_unconfirmed`, never open. No form is linked because none exists in the sources read.

## Rules in the engine
- `bicycleStatus`: audit-period status with the current year unconfirmed; `showAsOpen` is always false.
- `auditShares`: the audit's shares worked from its counts and checked against the percentages it prints (6%, 4%, 11%), labelled as 2018-23 figures.
- `readinessCheck`: fixed answers (Class IX, school type, bank account state, particulars given, late admission, purchase bill) compared with the failure points the audit names; no account number or free text is accepted; it never says a student will be paid.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not found on an official page: any 2025-26 or 2026-27 circular, amount, calendar or beneficiary list; the 2017 and 2021 circulars; an application form, lookup or status tool; a grievance contact. The ST and SC Development Department's 2026-27 budget document read has no bicycle entry.
