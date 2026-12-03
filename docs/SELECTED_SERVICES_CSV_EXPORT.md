# Export Selected Public Service Records as CSV (`#1975`)

## Overview
Allows residents and community partners to export a small set of selected public civic service records (`MAX_SELECTED_CSV_EXPORT = 25`) for offline reference, including source URLs and review dates.

## Permissions & Data Handling
- **Public Content Only**: `buildSelectedPublicServicesCsv` allowlists only public fields (`id`, `name`, `category`, `department`, `jurisdiction`, `fees`, `processingTime`, `sourceUrls`, `reviewDate`). User profiles, `privateNotes`, `internalNotes`, hidden fields, and archived/retired records are excluded.
- **CSV Formula Injection Protection**: `escapeCsvCell` prefixes values starting with `=`, `+`, `-`, `@`, tab, or carriage return with `'` and escapes quotes per RFC 4180.
- **No Server Persistence**: CSV generation runs entirely in memory in the browser; no export logs or user identifiers are sent to any server.

## Limitations & Failure Recovery
- Exports are capped at `25` records per download to keep offline reference sheets manageable.
- If browser `Blob` / `URL.createObjectURL` download is blocked or unavailable, `triggerCsvDownload` returns `{ ok: false, fallbackRequired: true, csv }` and the UI displays a read-only `<textarea>` so users can copy the CSV manually.
