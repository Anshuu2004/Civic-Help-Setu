# Citizen appointment booking for civic counters (#2844)

Route: `/counter-appointments`. API: `/api/counter-appointments`.

Citizens pick a counter and date, choose a free slot, receive a confirmation code, and can cancel or
reschedule. Administrators control the daily capacity and closed dates of each counter.

An appointment holds no name or phone number. It is tied to an opaque holder id (the signed-in user
id, or a random id kept on the device for guests) and a short purpose text.

This is separate from the older visit-token booking in the location modal, which has no slot
capacity, rescheduling or administration, and from the waitlist service, which only offers freed slots.

## Setup

No new dependency or environment variable is needed.

- Front end: open `/counter-appointments`. Data is kept in `localStorage` under
  `civicbridge_counter_appointments_v1`. If nothing is saved, two clearly synthetic sample counters
  appear (source kind `synthetic_fixture`). They are not real offices.
- API: registered in `api/[...path].js`. The store is in memory (`api/_lib/counterAppointmentStore.js`)
  and resets when the serverless instance restarts. A database-backed store needs the same four
  methods: `getState`, `setState`, `appendAuditLog`, `listAuditLog`.
- Administrator rights use the existing Clerk `publicMetadata.role = "admin"` check. An optional
  `publicMetadata.jurisdiction` limits an operator to one jurisdiction.
- Times are counter local time. The API uses UTC+05:30 (`DEFAULT_UTC_OFFSET_MINUTES`).

The page edits the on-device copy and is not yet connected to the API.

## Data fields

| Field | Meaning |
| --- | --- |
| `name`, `jurisdiction` | Counter name (3 to 80 chars) and city or district. Together they form the unique id. |
| `open`, `close`, `slotMinutes` | Opening hours as `HH:MM` and slot length (10, 15, 20, 30 or 60). Slots that do not fit before closing are not offered. |
| `capacityPerSlot` | People per slot, 1 to 20. |
| `dailyCapacity` | Default total per day, 1 to 500. |
| `capacityOverrides` | `{ "YYYY-MM-DD": number }` for a date with reduced or increased capacity. 0 closes the day. |
| `openDays`, `closedDates` | Weekdays the counter works, plus specific closed dates. |
| `bookingWindowDays` | How far ahead booking opens, 1 to 60 (default 14). |
| `cancelCutoffHours` | Citizens cannot cancel or move a booking inside this many hours (0 to 48, default 2). |
| `source`, `lastVerifiedAt` | Official source name and kind, and the ISO time it was last checked. Required. |
| `history[]` | Newest first, at most 100 entries: time, actor id, action, changed fields, summary. |

Booking fields: `bookingId`, `code` (`APT-000001`, sequential), `counterId`, `date`, `time`, `purpose`,
`status` (`confirmed` or `cancelled`), `reschedules`, timestamps and a history.

## Rules

- A slot is bookable when it is in the future, not full, and the day's total capacity is not used up.
- One confirmed booking per holder per counter per date. A second attempt is refused with the
  existing code, so the person can reschedule instead.
- Cancelling frees the slot at once. The record stays with status `cancelled`.
- A rescheduled booking keeps its code. Citizens may reschedule at most 2 times.
- Inside the cut-off window citizens cannot change a booking; administrators can.
- Administrators cannot lower capacity, close a date or shorten the slot grid below the bookings that
  already exist on future dates. They must cancel or move those bookings first.
- A holder asking about someone else's booking gets "not found", so ids cannot be probed.

## Errors

Every problem in an input is reported together. API status codes: `400` invalid input, `401` not
signed in, `403` wrong role or jurisdiction, `404` not found, `409` duplicate, full slot, too late,
conflict or nothing to change, `429` rate limit or storage full, `503` store unavailable.

## Moderation and administration

Only administrators create counters, edit settings, set per-date capacity and cancel other people's
bookings. Each change appends a history entry listing the changed fields and a note, and the API
writes an audit log. Public responses omit actor ids and holder ids.

## Tests

```bash
npx vitest run src/services/counterAppointmentService.test.js
npx vitest run tests/counter-appointments.test.js
npx vitest run src/pages/CounterAppointmentWorkspace.test.jsx
```
