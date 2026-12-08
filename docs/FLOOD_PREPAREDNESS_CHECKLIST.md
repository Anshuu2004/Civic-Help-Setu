# Flood preparedness checklist

Route: `/flood-checklist`

## Sources

Items are shortened from NDMA's "Floods: Do's & Don'ts" page (https://ndma.gov.in/hi/node/143, body
in English), page last updated 13/12/2025, checked 2026-11-30. After 180 days without a new check
the page says so. To refresh, compare each item with the source and change `checkedOn`.

## Behaviour

- Emergency actions are shown separately and cannot be ticked.
- The list can be printed or saved as PDF from the browser's print dialog.
- No location is requested. Only ticked item ids are stored, under `civic_flood_checklist_v1`.
- `reviewItems` reports invalid, unsourced, stale and conflicting entries.
