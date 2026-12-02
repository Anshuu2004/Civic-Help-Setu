# Public health service directory

Route: `/health-services`

## Adding a service

Records live in `src/data/healthServices.js`, which starts empty. Each needs `id`, `name`, `type`
(see `SERVICE_TYPES`), `location`, `hours`, `contact`, an https `sourceUrl` on `.gov.in` or
`.nic.in`, and `checkedOn` (`YYYY-MM-DD`).

An optional `availability` has `note`, `reportedAt` and `validUntil`, with time zones. It may cover
at most 72 hours.

## Behaviour

- Incomplete or invalid records are hidden and counted. Records sharing an `id` are all withheld.
- A record checked more than 180 days ago is marked for a recheck.
- Availability appears only inside its window. Otherwise the page says it is unknown.
- The emergency notice is always shown. Check the numbers for your state.

## Permissions and data handling

- The directory is public and read-only in the browser. Changes go through a code review.
- A correction is a text draft held in page memory. It is not sent or stored and does not edit the
  directory. The page asks for no personal or health information but cannot enforce that.
- Time is read once when the page opens; reload to recheck expiry.
