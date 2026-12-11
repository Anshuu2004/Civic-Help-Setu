# Election candidate affidavit: field explainer and comparison (#3182)

Route: `/learn/workspaces/candidate-affidavit-comparison`. Definition: `src/data/recordWorkspaces/candidate-affidavit-comparison.js`. Tests: `src/data/recordWorkspaceTests/candidate-affidavit-comparison.test.jsx`.

## Neutrality
Everything in an affidavit is self-declared by the candidate. The workspace shows the declared figures and arithmetic only, says so on every comparison, and makes no statement about any candidate's conduct, credibility or suitability. Tests check every finding of the example and the whole definition for loaded words.

## Records
- **Affidavit**: a candidate key chosen by the person (the same key is used only after confirming two affidavits are of the same person), the name, election, constituency and party as printed, the date, version (original, revised or additional), document title and the pages the figures come from; movable and immovable assets for the candidate, spouse and dependants and the totals printed; liabilities; income in the last return shown; pending cases declared as a count; education as printed. Every money field can be declared, left blank, not applicable or unreadable. Sources: the ECI affidavit portal, a Chief Electoral Officer or Returning Officer copy, or a copy from someone else marked as not yet checked.
- **Document mismatch report**: what is wrong with the document (summary differs from the scan, pages missing or unreadable, a figure misread from a scan), where it was sent and the reply, with a private note.

## What it works out
- Column sums for movable and immovable assets, counting "not applicable" as nil but never reading a blank, unreadable or unknown column as nil. A sum that differs from the printed total is shown as a possible reading or typing slip, with the calculation.
- Year-to-year comparison of affidavits under the same candidate key, using the latest affidavit for each election: each figure as "later - earlier = change", the days between them, and the fields that could not be compared and why.
- Identity: candidate keys that share a printed name are kept apart; a key whose affidavits print the name differently is flagged for confirmation.
- Source authenticity: a copy from someone else is flagged, and comparisons involving it say so.
- Days since a mismatch report was sent, or until a reply came.

## Sources (checked 2026-12-11)
- ECI candidate affidavit portal (`https://affidavit.eci.gov.in/`).
- Election Commission of India (`https://www.eci.gov.in/`).
- India Code (`https://indiacode.gov.in/`): the Representation of the People Act, 1951.

## Limits
Form versions and column layouts were not checked field by field, and the workspace cannot read PDFs or scans; figures are typed by the person. It does not verify any declaration. A qualified person has not reviewed the workspace.
