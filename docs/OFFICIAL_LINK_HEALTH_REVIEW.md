# Official-Source Link Health and Maintainer Review (#1942)

## Purpose

Civic guidance loses reliability when linked government portals move, redirect, or return errors. The Official Link Health workflow gives maintainers a structured, auditable review status (`needs-review`, `verified`, or `unreviewed`), last-checked and last-reviewed timestamps, manual verification outcomes, and per-link review history without mutating the underlying service record's original source URL.

## Architecture & Implementation

- **Domain Service (`src/services/linkHealthService.js`)**:
  - Single-link, on-demand check (`checkLink`, `checkLinkWithRetry`) using a credential-free `GET` request (`credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, capped at `MAX_RETRY_ATTEMPTS = 3`).
  - Rejects non-HTTP(S) schemes (`javascript:`, `data:`, `ftp:`, embedded credentials, malformed values) as `invalid` without issuing network requests.
  - Tracks probe status (`reachable`, `redirected`, `unavailable`, `unverified`, `invalid`) separately from maintainer review status (`unreviewed`, `needs-review`, `verified`).
  - `markLinkReviewStatus` and `recordManualCheck` support transitioning between `needs-review` and `verified`, recording `manualOutcome` (`reachable`, `redirected`, `unavailable`), `lastCheckedAt`, `lastReviewedAt`, and optional non-PII verification notes.
  - Preserves `originalUrl` across redirects, checks, and status changes, and appends bounded chronological entries to `reviewHistory`.
  - `getServiceLinkReviewSummary` summarizes per-service link review status and latest check timestamp for directory listings.
- **Maintainer UI (`src/components/admin/LinkHealthPanel.jsx`, `src/components/admin/ServiceRecordList.jsx`, `src/pages/Admin.jsx`)**:
  - `ServiceRecordList` displays a compact link review indicator (`Links: verified`, `Links: needs-review`, or `Links: unreviewed` plus last checked date) alongside service records in the Admin directory.
  - `LinkHealthPanel` shows review status, probe status, timestamps, manual verification outcomes, preserved original URLs, collapsible review history, filters (`All`, `Needs review`, `Verified`, `Unreviewed`), and buttons to run a single check, record manual observations, or mark links `verified` / `needs-review`.

## Review Process

1. **On-demand check or manual open**: A maintainer triggers a single check (`Check link`) or opens the portal directly in a new tab (`Open portal`).
2. **Record what was observed**: If the portal blocks browser reads (CORS) or redirects, the maintainer opens the destination and records the manual outcome (`reachable`, `redirected`, or `unavailable`) plus an optional operational note (never personal data).
3. **Set review status**:
   - Mark **`verified`** only after confirming the destination is an official, working page matching the service guidance. Invalid (`invalid`) and `unavailable` links cannot be marked `verified`.
   - Mark **`needs-review`** whenever a link moves, fails, needs periodic re-checking, or has an invalid URL.
4. **Update the guide separately if needed**: Redirects and broken links never rewrite `officialSources[].url` automatically. The original source URL stays preserved in both the service record and `reviewHistory` until an editor explicitly updates the guide through the standard service review workflow.

## Limits & Safeguards

- **Responding does not prove authority**: An automatic HTTP `200` (`reachable`) result never promotes a link to `verified`. A page can return `200` while showing an error banner, parked domain, stale circular, or unrelated content; maintainer verification is always required.
- **No automated high-volume probing**: Checks run only on demand for individual links with `MAX_RETRY_ATTEMPTS = 3` (retrying only temporary `unverified` failures) so government portals are not subjected to bulk crawling or traffic spikes.
- **Browser CORS constraints**: Because this frontend runs in the browser without a proxy crawler, portals that omit CORS headers return `unverified` ("Unable to verify"). That indicates a browser inspection limit, not that the portal is down.
- **Client-side storage scope**: Link health and review history are stored in browser `localStorage` (`civicbridge_link_health_v1`) behind the `links.check` permission (`admin` role). Shared multi-maintainer persistence across browsers requires backing these storage calls with a server store.
