# Municipal asset digital twin with condition and repair history (#2772)

Engine: `src/services/municipalAssetTwinService.js`. Tests: `src/services/municipalAssetTwinService.test.js`.

A pure, in-process library with no storage, network or UI. Nothing imports it yet. The clock and the actors are passed in. Wiring it to a database, a map page and the work-order system is a follow-up (see "Not in this change").

## What exists already and how this fits

- `assetMaintenancePassportService.js` (#2822) is about the physical tag: QR/NFC payloads, HMAC-signed staff entries from offline devices, and a public scan view. It deliberately forbids owner and contact fields and has no geometry, cost or condition index.
- `publicAssetDamageService.js` (#2729) handles a citizen's damage report and matches it to a registry. It reads an asset registry; it does not define one.
- `civicWorkflowDigitalTwinService.js` simulates application workflows, not physical assets.

This module is the registry layer those would sit beside: geometry, owning department, versioned attributes, costs, photo hashes, a condition estimate and ownership transfer. It does not re-implement tag signing or offline sync; a deployment could feed passport entries in as `source: { kind: 'import' }`.

## Data model

Asset: `id`, `type` (one of `ASSET_TYPES`), `ward`, `ownerDeptId`, `geometry` (GeoJSON `Point` or `LineString`, at most 200 points, rounded to 6 decimals), optional `geometryAccuracyM`, `installedOn`, `status` (`active` or `decommissioned`). Any other field is rejected, so no owner names or contact details can enter.

Each asset has an append-only history. Entry kinds: `registered`, `attribute_change` (before and after values plus a mandatory reason), `inspection` (date, grade 1 good to 5 failed, defect codes, redacted photo hashes, `crossDepartment` flag), `repair` (date, work type, cost with `estimate` or `actual` basis in INR minor units, contractor reference), `correction`, and the transfer kinds. Every entry has a source (`field_inspection`, `work_order`, `import`, `desk_entry`), the recording time, the actor id and a SHA-256 link to the previous entry, so `verifyAsset` can detect an edited or removed entry.

Photos are never stored: only a SHA-256 hash and a `redacted: true` attestation (anything else is refused). Faces and number plates must be redacted before hashing, upstream of this module.

## Ownership rules

| Action | Who |
| --- | --- |
| register | the owning department (admin for any) |
| edit attributes, record repairs, correct history | the owning department or admin |
| add an inspection | the owner, or a field inspector assigned to the asset's ward (flagged `crossDepartment`) |
| change owner | owner requests, the receiving department accepts; an admin may force it with a reason of at least 10 characters. `updateAsset` refuses owner changes. |
| view cost and contractor | department editors, auditors, admin |
| read audit log, verify chains, snapshot | auditor and admin |

Ward officers and inspectors see assets in their wards only. The public view has type, ward, owning department, geometry, status, condition band, last inspection date and freshness, with an advisory note.

## Condition index (rule based, `twin-rules-1`)

Index (0 to 100) = `inspectionWeight` x grade score + (1 - weight) x age score, minus 5 points per repair in the last 365 days (capped at 15). With no inspection it falls back to age alone and says so. Bands: good at 75 or more, fair at 50, poor at 25, critical below. Service life and inspection interval are configurable per type.

Confidence (0 to 1) rises with recent, repeated inspections; it is 0.2 with age only and 0 with nothing. Caveats are listed in plain codes: `never_inspected`, `inspection_overdue`, `few_inspections`, `repair_after_last_inspection`, `install_date_unknown`, `location_uncertain`, `decommissioned`. Each result lists the evidence entries it used.

## Forecast and evaluation

`forecastGrade` fits a least-squares trend over inspection grades and returns the predicted grade a year out with a t-based prediction interval; with fewer than three inspections on two distinct days it falls back to persistence (last grade). `evaluateForecast` does a holdout (fit on all but the last inspection, predict it) and compares mean absolute error with the persistence baseline, with a seeded bootstrap interval for the difference and the interval coverage. The tests use synthetic wear curves, so they prove the harness and the maths; real accuracy needs real inspection history.

## Threat model

| Threat | Control |
| --- | --- |
| Another department edits an asset or logs repairs | ownership check, denial is audited |
| Silent history rewrite | hash chain per asset, snapshot hash, corrections append instead of editing |
| Personal data via free text or photos | strict field allow-list, defect codes only, photo hashes with a redaction attestation |
| Cost or contractor leak | cost visible only to roles with `view_cost`; public view has neither |
| Bad import | per-row results, schema validation, capacity limits, atomic snapshot load |
| CSV formula injection | leading `=`, `+`, `-`, `@` are neutralised |
| Duplicate field submissions | `clientRef` makes inspection and repair writes idempotent |

## Failure handling

`importBatch` reports each rejected row and still registers the good ones. `loadSnapshot` verifies the snapshot hash and every chain before replacing anything; a bad snapshot leaves the current state untouched. Forecasts fall back to persistence, and the condition index to age only, rather than guessing.

## Privacy and retention

No personal data is accepted. Retention is not implemented here; suggested defaults for a deployment: keep the asset history for the asset's life plus 7 years, keep audit entries 36 months, keep photo hashes only as long as the original media is kept.

## Accessibility

There is no UI in this change. `query` and `exportReport` return plain rows with text bands and freshness labels, so a table-first page can show them without relying on colour.

## Limits

In-memory. Defaults: 50,000 assets, 2,000 history entries per asset, 200 geometry points. Spatial queries scan assets linearly, which suits tens of thousands; a spatial index is needed beyond that.

## Rollout and rollback

Read-only first for ward officers, then field inspector entry, then department editing. Rollback is switching the flag off; the module holds no state of its own, and a verified snapshot restores a previous state.

## Not in this change

- A map or table page, API routes, persistence, authentication and role assignment (the module trusts the actor it is given).
- Real asset data, a real inspection history, a learned model, and any link to the work-order or finance systems.
- A legal and records-retention review.
