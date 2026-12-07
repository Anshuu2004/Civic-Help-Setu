# Assam student bicycle distribution: source-grounded record and engine (#2482)

## What it is
One source-grounded record plus a thin engine over the shared #2492/#2346/#2535 checks. Nothing is collected or sent anywhere.

- Data: `src/data/issue2482AssamBicycleData.js`
- Engine: `src/services/issue2482AssamBicycleService.js`
- Tests: `src/services/issue2482AssamBicycleService.test.js` (`npx vitest run src/services/issue2482AssamBicycleService.test.js`)

## What was read (2026-12-07)
Two pages of the Assam Secondary Education Department site (education.assam.gov.in): "Distribution of Ladies Bicycle" and "Significant Schemes". 7 facts, each with source URL, an explicit date basis (the pages print the update stamp "Last Updated on: October 27, 2026", not a publication date), locator, a verbatim quote of 25 words or fewer (machine-checked) and last-verified date.

| Fact | As printed |
| --- | --- |
| Benefit | Free bicycles to school-going girls up to Class X in Government and provincialised High/Higher Secondary Schools (in-kind, no contribution stated) |
| Route | Beneficiaries selected by the Inspector of Schools each financial year and forwarded to the Directorate of Secondary Education (Kahilipara); funds released for distribution through the Inspectors of Schools; no student application |
| Figures | Year-wise table ends at 2016-17 (154,199); no later year |
| Conflict | The "Significant Schemes" page says "BPL Girls students"; the other page has no BPL qualifier. Not settled. |

## What is NOT known
No current academic-year order, current class or school criteria beyond "up to Class X", boys' coverage, beneficiary data submission format or dates, documents, or district education contact for the scheme was found (`NOT_FOUND`). The page stamp is recent but the figures are years old, so the record is shown as "not confirmed for this year" and never as running or open. News reports of a December 2025 Class IX drive and of a Class V promise are in `UNVERIFIED_CLAIMS`. Older Assam page addresses and the Higher Education guideline PDFs returned "not found"; a Sribhumi district page said "Content to be updated soon".

## Rules in the engine
Reuses the #2492 rules (official https source, locator, 25-word quote, 90-day freshness, dated window with notice link, approved review for "open", historical never available). Adds the `page_updated_figures_old` stage, which turns "ongoing per source" into "not confirmed for this year", plus the citizen view: journey, documents, source conflicts and the not-found list.

## Not done
UI, multilingual text, persistence, reviewer audit log, any registration link, documents list, district contacts, current-year rules.
