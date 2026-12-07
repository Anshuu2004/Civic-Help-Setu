# PMAY-U 2.0 document checklists by vertical: records and engine (#2446)

## What it is
One separate, source-grounded document checklist for each PMAY-U 2.0 vertical (BLC, AHP, ARH, ISS), plus a pure, dependency-free engine that decides what may be shown, a local self-check and a print-friendly list. Nothing is collected or sent anywhere.

- Data: `src/data/issue2446PmayU2DocumentsData.js`
- Engine: `src/services/issue2446PmayU2DocumentsService.js`
- Tests: `src/services/issue2446PmayU2DocumentsService.test.js` (`npx vitest run src/services/issue2446PmayU2DocumentsService.test.js`)

The scheme overview, benefit amounts and eligibility are in the separate #2441 work; this change holds only documents and checklists. The older `src/data/publicHousingSchemeData.js` has no document lists and is not changed.

## Records (read from official documents on 2026-12-07)
Sources: the PMAY-U 2.0 Scheme Guidelines (MoHUA, cover "September 2024", pmaymis.gov.in copy; locators give paragraph, printed page and PDF page, printed = PDF minus 14) and the PMAY-U 2.0 MIS FAQ page (shows no publication date).

| Checklist | Named by an official source | Conditional / "may include" | Local | Unverified |
| --- | --- | --- | --- | --- |
| BLC | undertaking (Annexure-2A), identity, address, income certificate, land ownership, no-pucca-house affidavit, bank account (DBT), Aadhaar/Virtual ID | landless patta, building/layout plan, priority-group proof | ULB survey form fields (Annexure-3), other State/ULB documents | none |
| AHP | undertaking (Annexure-2B) | portal application for private projects, Aadhaar and bank details (general FAQ answer), agreement with the agency, priority-group proof | booking amount receipt, other documents | income proof, allotment papers |
| ARH | rent agreement | rental stock details | other documents | identity, address, income, occupation proof |
| ISS | undertaking (Annexure-2C), income self-certificate/affidavit, demand registered on the portal with a lender, loan records (on or after 01.09.2024, within limits) | identity (Aadhaar, PAN), address, income certificate, layout plan, caste self-declaration, co-borrower details, priority-group proof is not listed for ISS | other documents | property documents |

34 sourced items and 7 unverified items across 4 checklists. Each sourced item has `value`, a short `quote`, a `locator`, `sourceUrl`, `publishedOn` (`2024-09` for the guidelines, `null` with an explained basis for the FAQ), and `lastVerifiedOn`. Items the sources read do not state are `unverified` and are never shown as required or optional. Every record is `pending_review`.

## Where the official sources disagree or are silent
- ISS income: the FAQ says documents "may include" an income certificate; the guidelines (para 5.4.2) say an individual loan applicant submits a self-certificate/affidavit. Both are listed and not reconciled.
- The FAQ document answer is general; it is attached to AHP as conditional and is not claimed for ARH.
- No applicant document list is published for ARH tenants or for AHP income proof and allotment papers in the sources read.
- The official undertaking formats and the survey form contain Aadhaar and bank fields. They are described, never collected.

## Application status
No application window, deadline or "applications open" notice appears in the sources read, so every checklist reports `not_announced`. No checklist implies applications are open.

## Rules in the engine
- Source must be https on an official host (`gov.in`, `nic.in`; look-alikes, shorteners and IP links refused).
- An item is shown only with value, quote, locator, official source and a valid last-verified date; older than 90 days it is withheld as stale.
- `selfCheck` accepts only checklist item ids. Anything that looks like an Aadhaar, phone, account number, email, OTP or password, and any unknown id, is rejected. It returns which named items are still not marked; it never says eligible, approved or ready for sanction.
- `diffRecords` lists changed items, kinds, quotes and windows for human review. `printableChecklist` gives a plain-text sheet with checkboxes, locators and the fraud warning.

## Update workflow
1. Open the official document or page, copy only stated items, set `lastVerifiedOn` to the day checked, leave `publishedOn` null if no date is shown.
2. Bump `version`, add a `history` entry, run `diffRecords`, have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days and re-check the application window on the portal each time.

## Not done
UI (mobile layout, screen reader and keyboard use, low-bandwidth view, print stylesheet), multilingual text, a persisted reviewer audit log, State- and lender-specific lists, the portal user manuals' step details, and exact documents for AHP and ARH applicants where no source states them.
