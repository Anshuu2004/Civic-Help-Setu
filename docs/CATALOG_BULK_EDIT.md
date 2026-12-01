# Catalogue bulk edits

Changing one field on many service guides at once is useful (a category renamed, a document added after a
circular) and risky: one wrong value lands on every selected guide. This adds a bulk edit with a preview, validation,
a second admin for risky batches, an audit trail and rollback.

- Service: `src/services/catalogBulkEditService.js`
- Screen: Admin, **Bulk Edit** tab, or the admin-only route `/admin/bulk-edit`
  (`src/components/admin/CatalogBulkEditPanel.jsx`)

Single-guide editing, drafts, the two-person review of drafts, archive/restore and imports are unchanged.

## What can be changed

One field per batch, at most 50 guides. Archived guides are skipped (restore them first).

| Field | Operations |
| --- | --- |
| Category, Difficulty | set to a value from the existing lists |
| Processing time, Fees | set to a text, or replace an exact piece of text (case-sensitive) |
| Required documents, Eligibility | add a list item, or remove one (matched ignoring case and spacing) |

Values are plain text up to 500 characters. Markup and control characters are refused, not stripped.

## Steps

```
preview ──▶ propose (reason, source) ──▶ [approve by a second admin] ──▶ apply (confirm) ──▶ rollback (confirm)
                                         └─ return ─▶ returned (discard and propose again)
```

1. **Preview** writes nothing. For every selected guide it shows the result and the exact before and after: *will change*,
   *no change needed*, *would fail validation* (with the reason, e.g. a document list that would become empty), *archived* or
   *no longer exists*. Only the chosen field is validated, so a guide's older problems elsewhere do not block it.
2. **Propose** runs the preview again from storage and refuses if it no longer matches what the admin saw. It needs a
   reason. Fees, documents and eligibility (the high-impact fields in `src/data/reviewPolicy.js`) also need the official
   notice, circular or page the change comes from.
3. **Approval** is needed when the field is high impact or the batch changes more than 10 guides. The reviewer needs
   `services.review`, cannot be the person who proposed it, and gives a reason. The approval covers that exact batch (same
   guides, field, operation and value, against the same stored versions) for 24 hours. A guide that changed after the
   proposal makes approval impossible.
4. **Apply** needs `confirm: true` (the screen asks). It runs the preview again and writes nothing if any guide changed after
   the proposal (another tab, another admin, an earlier batch). Otherwise it writes the catalogue once, reads it back, then
   saves the rollback record. If either write fails, the catalogue is put back as it was. Skipped guides are never touched.
5. **Rollback** puts back each guide's saved copy from before the edit (or removes the copy of a built-in guide, so its
   built-in text shows again). A guide edited after the bulk edit is never overwritten: the rollback stops and lists those
   guides, and the admin can choose to roll back only the others.

Every step adds an entry to the admin audit trail: `SERVICES_BULK_EDIT_PROPOSED`, `_APPROVED`, `_RETURNED`,
`SERVICES_BULK_EDITED`, `SERVICES_BULK_EDIT_ROLLED_BACK` and `_DISCARDED`.

## Civic facts

The tool does not check facts against official sources and never changes `lastVerified`. The screen says so, high-impact
batches must name a source, and a second admin checks the change against it before it can be applied. A guide with an open
draft is flagged in the preview; publishing that draft later shows the bulk edit as a newer change.

## Permissions

`services.bulkEdit` (admin) covers preview, propose, apply, rollback and discard. `services.review` (admin) covers approving
or returning. Both are checked in the service, before anything is read or written, so a direct call is refused too. Citizens
and signed-out visitors see a short notice and no controls.

## Data handling

Batches are stored in `civicbridge_catalog_bulk_edits_v1` (localStorage). A batch holds the edit, the per-guide before and
after of the edited field, the saved copies of the changed guides (for rollback), the reason and source, and the display
names of the admins who proposed, approved, applied or rolled it back. No citizen data. The newest 20 batches are kept; when
the list is full, the oldest finished batch (applied, rolled back or returned) is dropped, which ends its rollback. Batches
waiting for approval or apply are never dropped. Unapplied batches can be discarded.

## Configuration

Constants at the top of the service: `MAX_BULK_RECORDS` (50), `LARGE_BATCH_SIZE` (10), `APPROVAL_TTL_HOURS` (24),
`MAX_STORED_BATCHES` (20), `VALUE_MAX` (500) and `BULK_FIELDS`. A new field must also be in `DIFF_FIELDS`
(`serviceDrafts.js`) so its before and after can be shown. High-impact fields and `REVIEW_ALL_CHANGES` come from
`src/data/reviewPolicy.js`.

## Limits

- The catalogue lives in this browser's localStorage, so a batch, its approval and its rollback apply to this browser
  profile only, and developer tools can still edit storage (see `ACCESS_CONTROL.md`). Real cross-device approval needs a
  shared store and the same checks on a server.
- localStorage has no lock. Changes are detected by comparing record fingerprints at approval and apply time; two writes in
  the same instant from two tabs can still race.
- Adding or removing a document does not update `documentRequirements` notes for that document.
- Replace matches the exact text only. Spacing differences in the stored text mean no match (the preview shows "no change").

## Ownership

Catalogue maintainers (admins) own the batches and approvals. Code changes follow the normal review; tests are in
`src/services/catalogBulkEditService.test.js` and `src/components/admin/CatalogBulkEditPanel.test.jsx`.
