# Madhya Pradesh Class XII laptop incentive: guide records and engine (#2451)

## What it is
Source-grounded records and a pure, dependency-free engine for the MP scheme the issue calls the "Laptop Supply Scheme". Official MP documents name it "Pratibhashali Vidyarthi Protsahan Yojana" (Meritorious Student Incentive Scheme) of the School Education Department. Fact checks come from the #2535 engine (imported, not copied).

- Data: `src/data/issue2451MpLaptopData.js`
- Engine: `src/services/issue2451MpLaptopService.js`
- Tests: `src/services/issue2451MpLaptopService.test.js` (`npx vitest run src/services/issue2451MpLaptopService.test.js`)

## Records (read on 2026-12-07, last verified 2026-12-07)
6 records, 21 quoted facts (Hindi and English quotes, machine-matched against the fetched text), all `pending_review`.

| Record | Source | What it holds |
| --- | --- | --- |
| `mp-pvpy-cmhelpline-scheme-detail` | MP CM Helpline "Know Your Entitlement" page, scheme update date 15-05-2025 | Scheme name, start 2022-23, objective, 75 per cent in the first attempt of the MP Board Class 12 exam, all categories, no separate student application, list from the Board, no fixed date, Rs 25,000 by bank transfer, fee nil, appeal nil, designated officer |
| `mp-pvpy-newsonair-2026-08` | All India Radio, 31 Aug 2026 | 75 per cent and Rs 25,000 to buy laptops; transfer announced for 1 Sep 2026; about 1.22 lakh students, over Rs 305 crore |
| `mp-pvpy-newsonair-2025-07` | All India Radio (Hindi), 4 Jul 2025 | The money is used to buy a laptop; 2023-24 round: 89,710 students, Rs 224.275 crore |
| `mp-pvpy-newsonair-2025-02` | All India Radio (Hindi), 19 Feb 2025 | 2023-24 exam round announced for 21 Feb 2025; students already in higher education |
| `mp-cm-helpline-grievance` | MP CM Helpline home page | CM Helpline 181 |
| `mp-laptop-claims-unverified` | none | Placeholder with no facts |

## Differences from the issue text
- The issue says 80 per cent; every official source read says 75 per cent in the first attempt. 80 per cent is kept as an unverified claim.
- The issue says a bank/Aadhaar/marksheet claim route; the official page describes no student application and lists no documents.
- The issue says "government or MP Board-affiliated schools"; the page says only "MP Board Class 12" for all categories.
- A news report says the cash may be replaced by a supplied laptop from the next year. No official source read says so; it is an unverified claim.

## Engine
- `schemeStatus`: `list_based_transfer` (needs the threshold and amount facts shown), `stale` or `unverified`. `showAsOpen` is always false: no window is described.
- `markRuleCheck(percent, firstAttempt)`: compares a number with the published rule. Never an eligibility decision.
- `paymentTimeline`: the announced payout events with dates; never marked as completed payments.
- `moneyPath`, `grievanceRoute`: built only from shown facts; the steps no source describes are returned as gaps.
- `claimsToConfirm`, `eligibilityConditions` (says income limit, category and school type are not stated).
- Stale (over 90 days), unofficial, over-25-word or unquoted facts are withheld.

## Not done
User interface, multilingual text, persistence, status tracking. The government order was not read. The online link printed on the CM Helpline page (educationportal.mp.gov.in) did not accept a connection from the checking machine; the MP Jansampark and myScheme pages returned no text. No per-year percentage, eligibility list or payment date is public in any source read.
