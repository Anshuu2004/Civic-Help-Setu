# Waste collection disruption notices

Route: `/waste-collection`

## Adding a notice

Records live in `src/data/wasteNotices.js`, which starts empty. Each record needs `id`, `area`,
`kind` (`delayed`, `cancelled`, `rescheduled` or `resumed`), `message`, `sourceName`, an https
`sourceUrl` on `.gov.in` or `.nic.in`, and `issuedAt` and `expiresAt` with a time zone. Add
`alternative` only when the notice itself states one.

## Behaviour

- A record with a missing or invalid field is hidden and counted.
- A notice moves to the expired list at `expiresAt`, and its alternative is no longer shown.
- A current notice older than 72 hours is flagged for checking.
- Current notices for one area with different kinds or different alternatives are flagged as
  disagreeing. Area names are compared ignoring case and repeated spaces.

## Assumptions and data handling

- The page gives no disposal advice.
- Time is read once when the page opens; reload to recheck expiry.
- The mismatch report stays in page memory. Text with ten or more digits is refused. The filter
  cannot catch every personal detail, such as a name or address.
