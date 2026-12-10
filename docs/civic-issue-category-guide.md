# Civic issue category guide (#2849)

A searchable guide that explains each complaint category, gives examples, lists the details a complete report needs and names the usually responsible department, so residents submit complete reports.

Page: `/issue-category-guide` (alias `/complaint-categories`).
API: `/api/civic-issue-category-guide` (`api/_lib/handlers/civic-issue-category-guide.js`).
Rules and storage: `src/services/civicIssueCategoryGuideService.js`.

## Related existing code (not changed)

- `src/data/wardIssueHeatmapContract.js` (#763) lists issue categories for the heatmap intake. This guide is the explanatory layer for residents; it does not replace that contract.
- `grievanceCompletenessCoachService.js` (#1444) checks a written draft. The guide helps before writing.

## Resident workflow

1. Search by problem word (all words must match title, summary, examples, details or keywords).
2. Read the examples and the usual department.
3. Tick "Details to have ready". A live message says how many are ready. Ticks are kept only on the page, nothing is stored or sent.
4. States: loading, empty (with a clear-search button), and error with retry when saved data cannot be read.

## Status model

| Status | Meaning | Visible to residents |
|---|---|---|
| draft | being written | no |
| submitted | waiting for a second admin | no |
| official | approved by a different admin than the submitter | yes, labelled "Official" |

Transitions: draft to submitted (`submit`), submitted to official (`approve`), submitted to draft (`return`, reason required), official to draft (`withdraw`, reason required). Only drafts can be edited or deleted. Approval needs an official source name and link and is refused for the admin who submitted the entry.

## Data fields

`title`, `summary`, `examples` (1 to 8), `requiredDetails` (1 to 8), `department`, `keywords` (up to 10), `sourceName`, `sourceUrl` (http or https), plus system fields `status`, `version`, `audit`.

The starter entries are general guidance, shown as "Official: general starter guidance". Departments are generic roles because the responsible body differs by city and state. Admins replace them with local, sourced entries.

## Permissions and audit

- Only the exact role `admin` may create, edit, change status or delete. Citizens and signed-out visitors are refused in the service and the API.
- The API takes the actor and role from the verified Clerk token, never from the request body.
- Every change appends an audit entry (date, admin, action, detail), the last 60 kept per entry; deleted drafts are recorded in `deletions`. Residents never see audit data or editor names.
- Writes accept `expectedVersion`; a stale version returns 409.

## Setup

No new environment variables or dependencies. The browser stores data in `localStorage` key `civicbridge_issue_category_guide_v1`. The API default store is in memory per serverless instance and needs `CLERK_SECRET_KEY` for writes. See Limits.

## Limits

- Browser storage is editable from developer tools, so approval in the browser is a workflow aid; the API enforces the two-person rule server side.
- The page uses the browser store and does not fetch from the API; wiring both to a durable shared store is future work.
- The guide does not file complaints and does not check that a department exists in a given city.

## Tests

```bash
npx vitest run src/services/civicIssueCategoryGuideService.test.js src/pages/CivicIssueCategoryGuidePage.test.jsx tests/civic-issue-category-guide.test.js
```
