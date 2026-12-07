# Scheme benefit comparison: grant, subsidy, loan, loan-linked subsidy, reimbursement, in-kind (#2456)

## What it is
A standard label vocabulary and seven source-grounded comparison profiles that answer five questions per scheme: who pays whom, what you contribute, what is repaid, whether a vendor is restricted, and the conditions. It exists so a loan or a subsidy is not mistaken for a free asset. Nothing is collected or sent anywhere.

- Data: `src/data/issue2456BenefitFormComparisonData.js`
- Engine: `src/services/issue2456BenefitFormComparisonService.js` (reuses the fact checks of `issue2460PmayGrievanceService.js`)
- Tests: `src/services/issue2456BenefitFormComparisonService.test.js`

## Profiles (read on 2026-12-07; 27 sourced facts)
| Profile | Label | Source |
| --- | --- | --- |
| PMAY-U 2.0 Interest Subsidy Scheme | loan-linked subsidy (loan still repaid) | PMAY-U 2.0 portal FAQ |
| PMAY-U 2.0 BLC central assistance | grant, cost shared with State and beneficiary | PMAY-U 2.0 portal FAQ |
| PM Vishwakarma toolkit incentive | grant (vendor/payment form not stated) | PM Vishwakarma FAQ |
| PM Vishwakarma Enterprise Development Loan | loan (beneficiary pays 5%, Government pays 8% to banks) | PM Vishwakarma FAQ |
| PM Surya Ghar | subsidy (registered vendor only) | PIB feature, 01 Mar 2024 |
| ADIP | in-kind (100% or 50% subsidy by income band, via Implementing Agencies) | DEPwD ADIP page |
| Handicrafts NHDP interest subvention and margin money | loan-linked subsidy; printed period 2021-22 to 2025-26, so not shown as current after 31 Mar 2026 | DC (Handicrafts) NHDP guidelines |

Each fact has `sourceUrl`, `publishedOn`/`publishedBasis`, `locator`, a short verbatim `quote` (machine-checked against the fetched text) and `lastVerifiedOn`. All profiles are `pending_review`. No profile carries an application window.

## Rules in the engine
- The label shows only while its backing fact is verified; a question the source does not answer is "not stated", never guessed.
- `freeCheck` never answers "free": `repayable`, `partly_paid_by_you` or `not_confirmed_free`.
- A profile whose printed period has ended is listed apart as not current.
- No profile pays a citizen back for an item already bought; "reimbursed" in the sources read refers to banks or organisations, and `explainLabel('reimbursement')` says so.

## Gaps kept as unverified
Vishwakarma toolkit payment form and vendor rule; Surya Ghar: who pays the vendor before the subsidy arrives; ISS and BLC vendor rules; NHDP continuation after March 2026; grievance routes and processing times for most profiles. Schemes not read here are not compared.

## Not done
UI, multilingual text, persistence, more schemes and State schemes. Asset-level records for some of these schemes are in the asset-benefit directory (#2439); this adds only the comparison dimensions.
