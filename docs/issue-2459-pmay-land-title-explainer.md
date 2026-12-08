# PMAY-Urban land-title and ownership document explainer: records and engine (#2459)

## What it is
Versioned, source-grounded records on which land and ownership papers the official PMAY-Urban documents mention for each pathway, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2459PmayLandTitleData.js`
- Engine: `src/services/issue2459PmayLandTitleService.js`
- Tests: `src/services/issue2459PmayLandTitleService.test.js` (`npx vitest run src/services/issue2459PmayLandTitleService.test.js`)

## Records (read from official sources on 2026-12-07)
Sources: PMAY-U 2.0 Scheme Guidelines (cover "September 2024", pmaymis.gov.in), the PMAY-U 2.0 portal FAQ page (pmaymis.gov.in, no date printed) and the PMAY-U scheme guidelines file linked from pmay-urban.gov.in (cover "January, 2021", legacy).

| Record | What is recorded |
| --- | --- |
| BLC land title (PMAY-U 2.0) | own-land requirement (5.1.1), ownership proof at application (5.1.5), FAQ document list, landless patta option (5.1.2), ULB verification (5.1.6-5.1.7), valid land titles for sanction (5.1.9, 9.7.1), tenable slums (5.1.14), State cut-off date (1.6), five-year lock-in (4.10). |
| House owner name (all verticals) | female head or joint name rule (1.8), legal heir, adding a female name to a deed (1.9), family and no-pucca-house rule (1.3). |
| AHP public projects | encumbrance-free land with ownership documents and clear title attached to the DPR (5.2.16 A, 9.8.1); the agency, not the household, shows them. |
| AHP private projects | developer's own encumbrance-free land, purchase through a housing voucher, RERA registration. |
| ARH | entities implement on their own vacant land; no tenant land document stated. |
| ISS | loan for purchase or construction; no land document written into the ISS clauses, the lender's own checks are unverified; land plus construction loan limits from the FAQ. |
| PMAY-U January 2021 edition (legacy) | mission period to 31.03.2022 as printed, older land documentation wording; flagged legacy, never current. |

Each fact has `value`, `sourceUrl`, `publishedOn` (null when only a month is printed, with `publishedBasis`), `locator` (clause and PDF page, counted from the first PDF page), a short verbatim `quote` and `lastVerifiedOn`. Quotes were machine-checked against the extracted PDF page text and the FAQ HTML when the records were written.

## Gaps kept as unverified, not answered
Co-owned land, inherited land and mutation, lease or other tenure papers, the accepted document types (for example sale deed or record of rights), State-specific land rules and where to obtain certified records. The guidelines and FAQ read do not address these, and State revenue or registration sources were not read, so the engine tells the citizen to ask the Urban Local Body and never says "accepted" or "not accepted".

## Rules in the engine
- Source must be https on `gov.in` or `nic.in` (exact host or subdomain; look-alikes, shorteners and IP links refused).
- A fact needs a clause locator and a quote of at most 125 characters, or it is withheld as unverified.
- A fact older than 90 days since verification is withheld as stale. Verification dates in the future are refused.
- A window is `open` only with both dates, an official notice link, an approved review, fresh verification and today inside it. Legacy and not-applicable records are never open. No researched record has a dated window, so none is shown as open.
- `landDocumentGuidance` accepts only `pathway` and `landSituation`, rejects identifier-like input and never returns an eligibility or acceptance decision.
- `diffRecords`, `findIntegrityProblems` and `printableGuide` support review and a plain-text checklist with provenance.

## Update workflow
1. Open the official source, copy only stated facts with clause and page, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry, run `diffRecords`, have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
UI (mobile, screen reader, keyboard views), multilingual explanations, persistence, State-specific land rules and certified-record offices, PMAY-Gramin land rules, and the accepted-document list per State. Official State pages were not read. The grievance route is out of scope here (see #2460).
