# Guided application checklist

Route: `/checklist-builder`

## What it does

Choose up to five applications, gather their documents as one list, follow each service's steps,
add your own reminders, print the result or start again.

## Data and sources

- Documents, steps, the official source link and the last verified date come from
  `src/data/services.js`.
- Documents are merged only when the wording matches apart from case and spacing. Different
  wording stays separate so nothing is silently dropped.
- Reminders are the visitor's own text and are shown apart from official items.

## Storage and operation

The draft is kept in `localStorage` under `civic_guided_checklist`. Reminders are limited to 20 of
120 characters, and text containing a twelve digit number is refused. Unreadable saved data shows
an error with a retry button. No configuration or network access is needed.
