# Water service notices

Route: `/water-notices`

## Adding a notice

Add an object to `src/data/waterNotices.js`:

| Field | Meaning |
| --- | --- |
| `id` | Unique identifier |
| `area` | Affected area, as the source names it |
| `kind` | `outage`, `restoration` or `quality` |
| `message` | The wording of the notice, copied from the source |
| `sourceName`, `sourceUrl` | Issuing office and an https `.gov.in` or `.nic.in` link |
| `issuedAt`, `expiresAt` | ISO 8601 with a time zone, for example `2026-12-01T08:00:00+05:30` |
| `corrects` | Optional `id` of the notice this one replaces |

To correct a notice, add a new one with `corrects`. Do not edit or delete the earlier record.

## Behaviour

- A notice moves to the archive when it expires or when it is corrected.
- A current notice more than 48 hours old is marked as not re-issued recently.
- A conflict is shown when different source links report an interruption and a restoration for the
  same area, or give different quality wording for it.
- Records with a missing or invalid source, area or time are hidden and counted.

## Assumptions and limits

- Areas are matched by name, ignoring case and extra spaces. Overlapping areas with different names
  are not detected.
- `addNotice` checks that a correction comes from the same site and is newer. Data added by hand is
  checked by review and by the data file test.
- The page never states that water is safe or unsafe in its own words.
- The data file ships empty. Nothing is fetched from external services and no personal data is used.
