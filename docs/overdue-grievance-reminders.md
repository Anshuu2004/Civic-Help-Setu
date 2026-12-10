# Admin dashboard for overdue grievance reminders (#2858)

## What it is

A staff dashboard that shows open cases approaching or past their configured response target and lets authorised staff record a reminder to the responsible department. Recording a reminder never closes or otherwise changes a case.

- Page: `src/pages/OverdueGrievanceRemindersWorkspace.jsx`, route `/admin/overdue-reminders`.
- Logic and storage: `src/services/overdueGrievanceReminderService.js`.
- Tests: `src/services/overdueGrievanceReminderService.test.js`, `src/pages/OverdueGrievanceRemindersWorkspace.test.jsx`.

## Status words

| Where | Value | Meaning |
| --- | --- | --- |
| Case (official) | `open`, `in_progress`, `closed` | Shown as "Official status". Reminders never change it. Closed cases are not listed. |
| Due state (computed) | `on_track`, `approaching`, `overdue` | Filing date plus the category target. `approaching` means due within `dueSoonWindowDays` (default 2); `overdue` means strictly past the due moment. |
| Reminder | draft, then recorded | "Preview reminder" shows the text and saves nothing. "Record reminder" writes it to the log. |

A category with no configured target gets no due state and is not listed, instead of being guessed.

## Rules

- View: `reviewer`, `supervisor`, `admin`. Preview and record: `supervisor`, `admin`. Change settings or reset demo data: `admin`. Anyone else gets 403, no actor gets 401.
- Reminders are allowed only for `approaching` and `overdue` open cases.
- Cooldown (default 24 hours): a second reminder for the same case inside the window returns 429 `cooldown_active` with the time it ends, and the button is disabled with an explanation.
- Optional note (default limit 300 characters): emails, phone numbers, 12-digit ID numbers, PAN-like codes and `otp` / `password` pairs are rejected.
- Settings: per-category target days (1-365), approaching window (1-14 days), cooldown (1-168 hours), note limit (50-1000). Each change is validated and logged with old and new values.
- Audit log: reminders and settings changes with time, role and opaque id; note text is never stored in it.
- Delivery is simulated. A recorded reminder is a log entry marked `recorded_only`; no email, SMS or push message is sent.

## States in the interface

Empty list, no-access (citizen), error with Retry, success, field errors and a cooldown explanation are shown. Errors use `role="alert"`, success a polite status region, all fields have labels, controls are at least 44 px high, and cases render as a single-column list that works at 390 px.

## Setup and use

No new dependency or environment variable. Open `/admin/overdue-reminders`, choose who to act as, and try:

1. As a supervisor, filter to Overdue, press "Prepare reminder" on `GRV-3004`, add a note, preview, then record.
2. Check the case still shows its official status, the button is disabled for the cooldown, and the audit log has an entry.
3. As an administrator, change a target or the cooldown and see the dashboard update.

Cases are synthetic (`GRV-` ids, relative to the first visit). Data is stored in this browser under `civicbridge_overdue_reminders_v1`; "Reset demo data" (admin) clears it.

```
npx vitest run src/services/overdueGrievanceReminderService.test.js src/pages/OverdueGrievanceRemindersWorkspace.test.jsx
```

## Limits

- Storage is local to the browser; there is no server-side store or API for this workflow yet.
- The "Acting as" selector stands in for sign-in. Role checks in the service are real, but a production deployment must derive the actor from the authenticated session on a server.
- The dashboard works on its own synthetic cases and is not connected to the live grievance records or to real notification channels.
