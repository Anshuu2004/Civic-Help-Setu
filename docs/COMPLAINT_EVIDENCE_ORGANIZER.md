# Complaint evidence organizer

Route: `/complaint-evidence`

## What it does

Lists notes and file references for one complaint, grouped by category, with the channel and date
each was submitted. Exports a numbered JSON manifest.

It complements the evidence manifest service (hashing and integrity checks), whose category list it
reuses. This page does not hash files.

## Data handling

- Stored in `localStorage` under `civic_complaint_evidence_organizer_v1`, in this browser only.
- File contents are never read, uploaded or stored; only name and size.
- Private notes are excluded from the export unless the box is ticked.
- Nothing expires automatically. "Delete everything" removes the stored list. Exported files are
  outside the app and must be deleted by the person.
- There are no accounts or roles here. Anyone using the same browser profile can see the list.
- Unreadable saved data is reported and left untouched.
