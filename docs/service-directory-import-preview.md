# Service Directory Data Import Preview and Validation

## Purpose
Provides a pre-flight preview, validation, and confirmation step before structured service records are saved to the civic service directory, preventing malformed, incomplete, duplicate, or unsafe records from entering the catalog.

## Supported Import Formats and Limits
- **Admin Service Import Panel (`ServiceImportPanel.jsx` / `serviceImportService.js`)**:
  - **Formats**: RFC 4180 CSV (`.csv`) and JSON (`.json`, either a top-level array `[...]` or `{ "services": [...] }`, or `{ "contractVersion": "1.0.0", "services": [...] }`).
  - **File size limit**: `1024 KB` (`1 MiB`, `MAX_IMPORT_BYTES = 1024 * 1024`).
  - **Row limit**: `500` records per file (`MAX_IMPORT_ROWS = 500`).
- **Staged Import Console (`ImportConsole.jsx` / `importValidationService.js`)**:
  - **Formats**: CSV (`.csv`) and JSON (`.json`).
  - **File size limit**: `5 MB` (`MAX_IMPORT_BYTES = 5 * 1024 * 1024`).
  - **Row limit**: `5000` records per file (`MAX_IMPORT_ROWS = 5000`).

## Documented Schema, Required Fields, Data Types, and Allowed URLs
- **Required fields** (checked per row in `serviceImportService.js`):
  - `name` (non-empty text)
  - `shortDescription` (non-empty text)
  - `category` (one of `SERVICE_CATEGORIES`, matched case-insensitively)
  - At least one official source URL (`officialSourceUrl` in CSV, or `officialSources: [{ name, url }]` in JSON)
- **Allowed URLs**:
  - `officialSourceUrl`, `officialSources[].url`, and optional `sourceUrl` must be valid `http://` or `https://` URLs with a hostname (`https://` is recommended; `http://` emits a warning; `javascript:`, `data:`, `ftp:`, and malformed URLs are rejected).
  - Imported official sources start with `verified: false` until reviewed by an authorized maintainer.
- **Data types and optional fields**:
  - `id`: lowercase slug matching `^[a-z0-9]+(-[a-z0-9]+)*$` (auto-generated from `name` if omitted).
  - `type`: `Online`, `Offline`, or `Online / Offline`.
  - `difficulty`: `Easy`, `Medium`, or `Hard`.
  - `feeType`: `free` or `paid`.
  - `speedDays`: positive integer (`> 0`).
  - `popularityScore` (JSON only): number from `0` to `100`.
  - `lastVerified` / `retrievalTimestamp`: valid calendar date in `YYYY-MM-DD` format (`lastVerified` cannot be in the future).
  - `department`, `fees`, `processingTime`, `attribution`, `sourceTerms`, `eligibilityRuleKey`: plain text.
  - `license`: one of `CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `PDDL-1.0`, `Public Domain`, `Custom`.
  - `eligibility`, `documents`, `warnings`: pipe-separated (`|`) lists in CSV, or arrays of non-empty strings in JSON.
  - `steps` (JSON only): array of `{ title, description }` objects.

## Preview, Error Reporting, and Confirmation Workflow
1. **Dry-run preview**: Uploading a file parses and validates every row without writing to catalog storage.
2. **No silently dropped rows**: Every parsed record lands in `valid`, `invalid`, or `duplicates`, and `ImportReviewTable` displays row numbers, fields, actionable error messages, and suggested fixes (even when zero rows are valid). Extra non-empty CSV columns beyond the header are flagged as row errors instead of being silently ignored.
3. **Duplicate detection**: Detects duplicate `id` or normalized `name` values both within the uploaded file and against existing catalog services.
4. **Explicit confirmation**: Maintainers must review the summary and explicitly confirm before valid records are applied.

## Access Control
- Import actions are gated by the `services.import` permission (`admin` role only) across:
  - UI controls (`Admin.jsx`, `ServiceImportPanel.jsx`, `ImportConsole.jsx`),
  - Client data layer (`adminService.js`, `importValidationService.js`, `importBatchService.js`, `importRollbackService.js`), and
  - Server API (`api/_lib/import-batches.js`, returning `401` when unauthenticated and `403` when unauthorized).
