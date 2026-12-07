# Cattle insurance claim guide: records and engine (#2525)

## What it is
Source-grounded records for the claim side of Livestock Insurance under the National Livestock Mission, plus a pure, dependency-free engine. It is the claim-journey companion to the premium-rules work (#2505) and carries its own small copy of the few premium facts it needs so that it stands alone. Nothing is collected or sent anywhere; the date calculator takes dates only. Fact checks and programme status are reused from the #2535 engine (which reuses #2346).

- Data: `src/data/issue2525CattleInsuranceClaimGuideData.js`
- Engine: `src/services/issue2525CattleInsuranceClaimGuideService.js`
- Tests: `src/services/issue2525CattleInsuranceClaimGuideService.test.js` (`npx vitest run src/services/issue2525CattleInsuranceClaimGuideService.test.js`)

## Records (read from official documents on 2026-12-07)
5 records, 24 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a short verbatim `quote` and `lastVerifiedOn`. Quotes were checked by script against the fetched text.

| Record | Main source |
| --- | --- |
| Before you claim: cover start, valuation, tag and photographs, tag care, transfer on sale, local-language forms | NLM guidelines (January 2025), Appendix VI |
| The four claim documents, 21-day waiting period, settlement time (the text prints both 15 days and 21 to 25 days), 12% late interest, rejection must be justified, vet honorarium | NLM guidelines, Appendix VI |
| Delayed or rejected claim: IRDA, District Monitoring Committee, DAHD | NLM guidelines, Appendix VI note |
| Premium support in brief (15% farmer share, 10 cattle units) | PIB 6 Aug 2024; Lok Sabha answer 4 Aug 2026 |
| Puducherry: 85% Centre / 15% farmer, direct payment to the insurer | Gazette of Puducherry, 15 Apr 2026 |

## Engine
- `claimTimeline({ policyIssuedOn, lossOn, documentsSubmittedOn })`: earliest claim date (issue + 21 days) and both printed settlement targets (+15 days; +21 to +25 days).
- `checkClaimDocuments(have)`: compares ids from a fixed list with the four named documents.
- `claimJourney()`: eight numbered steps, each tied to a record or marked not read.
- `stateGuide(state, now)`, `indicativeMatches` (fixed needs), `evaluateRecord`, `printableGuide`.

## Rules enforced
- Facts shown only with an official https source, locator, short quote, date or basis, and a last-verified date within 90 days.
- No output says a claim is payable or will be settled. A loss inside the 21-day period is flagged, not decided.
- No record shows an open window; no public claim portal link is given because none was confirmed.

## Not covered
UI, multilingual text, persistence. Not read: insurer policy wording (exclusions, exact claim form), any live DAHD claim portal, phone numbers or web forms for the insurer or committees, State claim rules other than Puducherry's premium notification. `sansad.in` is added as an accepted host for the Lok Sabha answer and needs maintainer confirmation.
