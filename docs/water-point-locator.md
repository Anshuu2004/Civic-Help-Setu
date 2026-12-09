# Ward-wise drinking-water point locator (#2839)

Page: `/water-points` (`src/pages/WaterPointLocator.jsx`). API: `/api/water-point-locator`
(`api/_lib/handlers/water-point-locator.js`). Logic: `src/services/waterPointLocatorService.js`.

The older `drinkingWaterPointService.js` holds read-only status helpers. This feature reuses its
`getOperationalStatus` and `distanceMetres` and adds the writable registry, duplicate handling,
moderation and change history.

## Setup

- No new dependency. The page is lazy loaded and routed in `src/App.jsx`; the API handler is
  registered in `api/[...path].js`.
- The store is in memory and starts from synthetic fixtures (`src/data/waterPointLocatorSeed.js`).
  A deployment replaces `api/_lib/waterPointLocatorStore.js` with a database-backed store that has
  the same methods: `listPoints`, `getPoint`, `savePoint`, `appendAudit`.
- Writes need a signed-in user. With `CLERK_SECRET_KEY` set, the handler verifies the Clerk session
  and reads the role (`admin` or `citizen`) and an optional `jurisdiction` from public metadata.
  Without the key, outside production only, it accepts `x-user-role`, `x-user-id` and
  `x-user-jurisdiction` headers so the page can be tried with the demo sign-in. In production with no
  Clerk key, writes answer 503.

## Data fields

| Field | Meaning |
| --- | --- |
| `name`, `ward`, `locality` | Display name and the ward the point belongs to |
| `lat`, `lng` | Position, rounded to 6 decimals |
| `sourceType` | `tap`, `kiosk`, `handpump`, `tank` or `dispenser` |
| `hours` | `{ allDay: true }` or `{ open: 'HH:MM', close: 'HH:MM' }`, read in India time |
| `accessibilityNotes` | Free text, up to 300 characters |
| `officialSource` | `{ name, url (https), referenceDate }`; required to publish or correct |
| `lastVerifiedAt` | Set by a moderator action; older than 90 days shows as "Verification is old" |
| `reviewStatus` | `pending`, `published` or `rejected`; only `published` points are public |
| `statusReports` | Citizen reports: `working`, `broken` or `no_supply`, each `pending`, `approved` or `rejected` |
| `history` | Append-only list of actions with time, actor role, reason and changed fields |

Free text may not contain `<` or `>`, phone numbers, email addresses or Aadhaar-like numbers.
Public responses never include reporter keys or actor ids.

## Citizen workflow

Search by ward, text, type, "open now" and "has access notes". Pick a point on the schematic map or
in the list (the list carries the same information). Send a report, or suggest a missing point.
A report stays pending and does not change the public status until a moderator approves it; two
agreeing approved reports within 48 hours set the status (the existing rule).

## Duplicate handling

- A new point is refused (409) when a point in the same ward has the same normalised name, or a point
  of the same type is within 30 m. The answer names the matching point.
- One reporter cannot file a second non-rejected report on the same point within 6 hours (409).
- A correction that would make a point match another one is refused.

## Moderation process

Only the `admin` role may use these actions; a moderator with a `jurisdiction` is limited to that ward.

1. Open the moderation queue (`GET /moderation/queue`): pending suggestions and pending reports.
2. Reports: approve or reject. Rejected reports are kept but ignored.
3. Suggested points: publish (needs an official source name and a reason of at least 10 characters) or reject.
4. Published points: `confirm` (sets last-verified to now) or `correct` (changes name, ward, locality,
   position, type, hours or access notes; needs an official source and a reason). Old values stay in
   the history entry.

Every action adds a history entry and an audit record with the actor role.

## Endpoints

| Method and path | Who |
| --- | --- |
| `GET /points?ward=&q=&type=&openNow=1&accessible=1&lat=&lng=` | everyone |
| `GET /points/:id` | everyone (published only) |
| `POST /points` | signed in; creates a pending suggestion |
| `POST /points/:id/reports` | signed in |
| `GET /moderation/queue` | admin |
| `POST /points/:id/moderation` `{ action, reason, officialSource, changes }` | admin |
| `POST /points/:id/reports/:reportId/moderation` `{ decision, reason }` | admin |

## Limits

Status is not a water-quality statement. The map is a schematic plot, not a tile map. Data is
synthetic until a department supplies a register. The in-memory store resets when the function
instance restarts.
