# Local roadwork schedule and diversion noticeboard (#2841)

Page: `/roadworks` (`src/pages/RoadworkNoticeboard.jsx`). API: `/api/roadwork-notices`
(`api/_lib/handlers/roadwork-notices.js`). Logic: `src/services/roadworkNoticeService.js`.

This is a public noticeboard for planned roadworks and temporary diversions. It is separate from the
road-cut reinstatement monitor (`upRoadCutService.js`, a regulatory SLA tool) and from the civic
works board (`civicWorksBoardService.js`, citizen reports of damage).

## Setup

- No new dependency. The page is lazy loaded and routed in `src/App.jsx`; the API handler is
  registered in `api/[...path].js`.
- The store is in memory and starts from synthetic notices (`src/data/roadworkNoticeSeed.js`).
  A deployment replaces `api/_lib/roadworkNoticeStore.js` with a database-backed store that has the
  same methods: `listNotices`, `getNotice`, `saveNotice`, `appendAudit`.
- Writes need a signed-in user. With `CLERK_SECRET_KEY` set, the handler verifies the Clerk session
  and reads the role (`admin` or `citizen`) and an optional `jurisdiction` (a ward name) from public
  metadata. Without the key, outside production only, it accepts `x-user-role`, `x-user-id` and
  `x-user-jurisdiction` headers so the page can be tried with the demo sign-in. In production with no
  Clerk key, writes answer 503.

## Data fields

| Field | Meaning |
| --- | --- |
| `title`, `ward` | Short title (5 to 100 characters) and the ward the notice applies to |
| `segments` | 1 to 10 affected roads, each `{ road, from, to }` |
| `diversion` | What traffic and pedestrians should do (10 to 400 characters) |
| `startDate`, `endDate` | Calendar dates `YYYY-MM-DD`; end not before start; at most 730 days |
| `department` | `{ name, phone, email }`; the road-owning department's office contact, phone or email required |
| `officialSource` | `{ name, url (https), referenceDate }`; required to publish or correct |
| `lastVerifiedAt` | Set by a moderator action |
| `reviewStatus` | `pending`, `published`, `closed` or `rejected`; only `published` is public |
| `history` | Append-only list of actions with time, actor role, reason and changed fields |

Free text may not contain `<` or `>`, personal phone numbers, email addresses or Aadhaar-like numbers.
The department contact has its own fields so an office line is allowed there. Public responses never
include actor ids.

## Status and expiry

"Today" is read in India time. A published notice is `upcoming` before its start date, `active` from
the start date to the end date inclusive, and `expired` after it. The default board shows upcoming and
active notices. An expired published notice is flagged "needs review": it is hidden from the default
board, shown with a warning under "Ended, awaiting review" or "All", and listed in the moderator queue
until a moderator extends it (correct the end date) or closes it.

## Duplicate handling

A notice is refused (409) when another open notice for the same ward shares a road name and has
overlapping dates. The answer names the existing notice. A correction that would create such an
overlap is refused too.

## Moderation process

Only the `admin` role may moderate; a moderator with a `jurisdiction` is limited to that ward.

1. Open the queue (`GET /moderation/queue`): pending suggestions and expired notices, with all details.
2. Pending suggestion: `confirm` publishes it (needs an official source and a reason of at least 10
   characters), or `reject`.
3. Published notice: `confirm` re-verifies it, `correct` changes title, ward, segments, diversion,
   dates or department (needs source and reason; old values stay in the history entry), `close` ends it.
4. Closed and rejected notices cannot be changed again.

Every action adds a history entry and an audit record with the actor role.

## Endpoints

| Method and path | Who |
| --- | --- |
| `GET /notices?ward=&q=&status=current\|active\|upcoming\|expired\|all` | everyone |
| `GET /notices/:id` | everyone (published only) |
| `POST /notices` | signed in; creates a pending suggestion |
| `GET /moderation/queue` | admin |
| `POST /notices/:id/moderation` `{ action, reason, officialSource, changes }` | admin |

## Limits

Notices are not a legal traffic order; users must check the official source. Data is synthetic until
a department supplies notices. The in-memory store resets when the function instance restarts. There is
no map of the affected segments and no email or push alerts.
