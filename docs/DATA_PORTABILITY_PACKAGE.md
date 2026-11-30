# Citizen data portability package

Route: `/data-portability` (signed-in accounts only)

## How it fits

Records are collected by `buildPrivacyExportData` from the existing privacy export service, so the
ownership check and the removal of secret-looking fields are shared. This page adds a manifest, a
JSON schema, a check of the package against its manifest, and a link that expires.

## Format

`{ manifest, data }`. The manifest records the schema version, creation time, each section's record
count and SHA-256, and what is excluded. The schema can be downloaded from the page. The checksum
shows accidental change; it is not a signature and does not prove where a file came from.

## Assumptions and limits

- Data is read from this browser only. There is no server copy in this flow.
- The link is an in-memory object URL, revoked after five minutes, when discarded, when the choice of
  sections changes, and on leaving the page or switching account. A saved file does not expire.
- Profile details and vault data are left to the Privacy export centre.
- Exporting deletes nothing. Deletion is done from the Privacy page.

## Accessibility

Native checkboxes, buttons and links in reading order; a captioned table for the contents; status
and error messages are announced.
