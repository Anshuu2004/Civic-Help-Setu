# Document expiry calendar

Route: `/document-expiry-calendar`

A citizen notes when documents expire, picks reminder lead times (1 to 180 days), sees them grouped
by month and downloads an `.ics` file with one alarm per chosen lead time.

This complements the vault renewal digest, which applies fixed rules to documents already in the
vault. Here the citizen controls the reminders and does not need to store a document.

## Rules

- Days are counted between calendar dates, so time of day and time zone do not shift the result.
- A document is "due" once the longest chosen lead time has started and "expired" the day after
  its expiry date.
- Expiry dates are entered by the citizen. No statutory validity period is assumed.

## Storage and privacy

Data is kept in `localStorage` under `civic_document_expiry_v1` and is never sent to a server.
Names containing long runs of digits are rejected so identity numbers are not collected. If saved
data cannot be read, nothing is overwritten. No endpoint, configuration or migration is needed.
