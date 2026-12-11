# Appointment preparation reminder (#1961)

Builds on the reminder added for #1941. A resident can keep a private note of an appointment for a
service, with the date, an optional time and what to prepare, next to the service checklist.

## Where it appears

- On every service guide (`/services/:id`), in the checklist section
  (`src/pages/ServiceDetails.jsx`).
- On the appointment preparation page `/appointment-prep` (`src/pages/AppointmentPrepChecklistPage.jsx`).

Component: `src/components/services/AppointmentPrepReminder.jsx`.
Data and validation: `src/services/appointmentPrepReminderService.js`.

## What a person can do

| Action | Result |
| --- | --- |
| Save reminder | Date (required), time (optional), timezone and preparation notes are checked and saved in this browser. The form clears and the status line says "Reminder saved locally for …". |
| Include checklist items | Copies the service checklist into the notes, as a starting point to edit. |
| Edit | Fills the form with the reminder and moves focus to the date. **Save changes** updates it in place; **Cancel edit** returns focus to that reminder's Edit button. |
| Delete | Asks first. Focus moves to **Cancel**, the safe choice, and the status line asks "Delete the reminder on …?". **Yes, delete** removes it and moves focus to the "Saved local reminders" heading; **Cancel** keeps it and returns focus to Delete. Both confirmation buttons name the reminder's date for screen readers. |

## Validation and failure states

- Date is required, must be a real calendar date and cannot be in the past. Time is optional and must
  be `HH:MM`. Timezone must be a valid IANA zone. Notes are plain text, at most 500 characters.
- Invalid input lists every problem in an alert, marks each field with `aria-invalid` and its own
  message, and moves focus to the alert. Nothing is saved until the problems are fixed.
- **Storage full or blocked:** the save is refused with a message in the alert, focus moves to it, and
  the form keeps what was typed so the person can try again.
- **Unreadable saved data:** a separate alert offers **Retry loading** and **Clear unreadable data**.
  It has its own id, so a failed save still moves focus to the save message, not to this one.
- At most 100 reminders per browser; the 101st is refused with a message.
- Another tab changing the reminders updates this one (`storage` event).

## Data handling

- Saved only in this browser's `localStorage` under `civic_appointment_prep_reminders_v1`
  (listed in `docs/DATA_RETENTION.md`). Clearing site data removes the reminders.
- Nothing is sent over the network, and the page says so.
- The notes are for preparation. The hint under the notes says "Avoid entering ID numbers or
  passwords."; the page asks for no identity details.

## Configuration

None. Limits are constants in `appointmentPrepReminderService.js` (`MAX_REMINDER_NOTES_LENGTH`,
`MAX_REMINDERS_PER_BROWSER`, `DEFAULT_TIMEZONE`, `COMMON_TIMEZONES`).

## Limitations

- **No notifications.** The reminder is a saved note, not an alarm: no push, email or SMS is sent, and
  the page says so. A person has to open the page to see it.
- Reminders stay on one device and one browser; they are not synced to an account.
- Dates are shown with the browser's locale formatting, so the exact text can differ between browsers.

## Tests

```bash
npx vitest run src/components/services/AppointmentPrepReminder.interaction.test.jsx \
  src/components/services/AppointmentPrepReminder.test.jsx src/services/appointmentPrepReminderService.test.js
```

The interaction tests cover saving, copying checklist items, validation and recovery, editing,
cancelling an edit, the delete confirmation, a storage failure on save, and clearing unreadable data,
including where focus goes after each step.
