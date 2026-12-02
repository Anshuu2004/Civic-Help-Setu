# Print-Friendly Civic Document Checklist (`#1963`)

## Overview
Provides a clean, print-ready public document checklist view for residents preparing for an office visit or working offline, displaying only selected public guidance (service name, jurisdiction, department, selected requirements, official source URLs, and review date).

## Configuration & Routes
- Routes: `/checklist-print` and `/services/:id/checklist-print` (also accepts `?service=<id>` and `?items=<label1||label2>` query parameters).
- Print Stylesheet: `src/pages/DocumentChecklistPrintView.css` hides site navigation, footer, accessibility toolbar, and interactive print controls under `@media print` and enforces `break-inside: avoid` on checklist items and source blocks.

## Data Handling & Privacy
- **Public Guidance Allowlist**: `buildSanitizedPrintChecklist` in `src/services/documentChecklistPrintService.js` strictly projects public service metadata and selected document labels.
- **No Personal or Account Data**: Account IDs, emails, phone numbers, user-entered notes, and saved personal ticks are never included in the printout or URLs.

## Known Limitations & Failure Recovery
- If `window.print()` is unavailable or blocked by the browser environment, `DocumentChecklistPrintView` catches the failure and displays an accessible `role="status"` fallback message guiding the user to press `Ctrl+P` / `Cmd+P`.
- Requirements shown are a static snapshot of the catalog at print time; users are reminded to verify current requirements with the linked official source before visiting.
