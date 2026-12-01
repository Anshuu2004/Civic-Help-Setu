# Records request tracker

Route: `/records-requests` (#1907)

Code: `src/pages/RecordsRequestTrackerPage.jsx`, `src/services/recordsRequestService.js`. Statutory day
counts and section summaries come from `src/data/rtiStatutoryTimelineData.js`, the same file the RTI
first appeal planner uses.

## What it stores

One localStorage key, `civic_records_requests_v1`, holding a list of requests. Each request keeps:

- public authority (required) and reference or registration number (optional)
- an optional short label so the resident can tell requests apart
- date filed, and optionally the reply date and first appeal date
- whether the request concerns life or liberty
- the reminder lead time (1, 3, 7 or 14 days), or `null` when reminders are off

The page never asks for the text of the request, the applicant's name, address or phone number.
`validateRequest` copies only the fields above, so anything else in the input, a saved entry or an
import file is dropped. The label and authority are rejected when they look like an email address,
phone, Aadhaar, PAN or similar number (`redactPersonalData` from `src/utils/dataMinimization.js`).

The key is registered in `USER_DATA_STORES` (category "Tracking records"), so **Clear my data**
deletes it, and in `DEVICE_ONLY_STORES` in `cloudRecords.js`, so a future sync layer will not upload it.
Deleting the last request removes the key instead of leaving an empty list.

## Dates

| Date | Rule | Source |
|---|---|---|
| Reply due | filed + 30 days, or + 48 hours (2 days) for life or liberty | Section 7(1) |
| Last day for a first appeal | reply date (or reply due date when there is no reply) + 30 days | Section 19(1) |
| First appeal decision expected | appeal date + 30 days (45 with written reasons) | Section 19(6) |

Dates are whole calendar days counted in UTC from the dates the resident typed, so the result does not
shift with the device time zone. "Today" is the device's local date.

Every date is shown as an estimate. The page lists what can move it (when the office actually received
the request, time waiting for an extra fee, a transfer under Section 6(3), condonation of a late
appeal) and tells the resident to confirm dates with the PIO or First Appellate Authority, or on RTI
Online for requests filed there. It is not legal advice.

## Reminders

Reminders only show in the Reminders section when the page is open. Nothing asks for notification
permission, sends email or writes a calendar entry. A reminder lists open dates within the chosen
number of days. A date stops showing once it is marked done (reply or appeal date entered) or has
passed. "Turn reminder off" sets the stored lead time to `null`; deleting a request removes it entirely.

## Export, restore and delete

- **Export as a file** downloads `records-requests-<date>.json` with the stored fields only. The file
  is not encrypted.
- **Restore from an export file** adds valid entries and skips invalid ones and ones already tracked
  (same id, or same authority and reference). Files from another tool or a newer format are refused.
- **Delete** (one request) and **Delete all** ask for confirmation first.
- If the saved value cannot be parsed, the page says so and offers to delete it. Saved entries that
  fail validation are left out and counted. If the browser refuses to save, the page shows an error
  and keeps the previous list.

## Permissions and server side

The tracker has no server part and no admin side: data never leaves the device, so there is nothing
for an API to validate or authorise. All validation runs in `recordsRequestService.js` on every save,
load and import. The route is public because nothing is stored for an account.

## Limitations

- Second appeals to the Information Commission, fee payment and transfers are not tracked.
- State rules made under the Act (fees, forms) are not modelled; the day counts are from the Act.
- Reminders do not work when the page is closed.
- Up to 200 requests per browser.

## Maintenance

The RTI day counts and section summaries live in `src/data/rtiStatutoryTimelineData.js`. If the Act
or its interpretation changes, update that file (it also feeds `rtiAppealPlannerService.js`) and the
table above, then run:

```bash
npx vitest run src/services/recordsRequestService.test.js src/pages/RecordsRequestTrackerPage.test.jsx
```
