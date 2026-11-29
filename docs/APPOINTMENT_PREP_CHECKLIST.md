# Appointment preparation checklist

Route: `/appointment-prep`

## What it does

Pick a service, set how many copies and photographs you want to carry, tick items as you pack them
and print the list. It does not book or change any appointment.

## Data and sources

- Document names, the official source link and the last verified date come from
  `src/data/services.js`. Only services that publish a document list are offered.
- List items are built with `generateVisitPackingChecklist` from the appointment readiness service.
- Copy and photograph counts are chosen by the visitor (0 to 10) and are not an office rule.

## Storage and operation

Ticks and counts are kept in `localStorage` under `civic_appointment_prep`. No names, ID numbers or
other personal details are asked for. Unreadable saved data is left in place and an error with a
retry button is shown. No configuration or network access is needed.
