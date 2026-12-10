# Public-service contact directory (#2848)

An editor-managed directory of official helplines, office contacts and escalation channels. Every entry carries an official source link, a last-verified date and a change history.

Page: `/contact-directory` (alias `/public-contact-directory`).
API: `/api/public-contact-directory` (`api/_lib/handlers/public-contact-directory.js`).
Rules and storage: `src/services/publicContactDirectoryService.js`.

## Existing related code

- `src/services/contactDirectoryService.js` (#266) validates contact channels stored on one service guide. This directory is separate: standalone entries for a city, district or state, edited by an admin, with history.
- `contact-verification-campaign` and `office-verification-campaigns` verify office records in batches. They are not changed.

## Setup

No new environment variables or dependencies.

- Browser: the page keeps data in `localStorage` under `civicbridge_public_contact_directory_v1` (the same device-local model as the other admin tools, see `docs/ACCESS_CONTROL.md`). The first load shows three clearly synthetic sample entries (reserved `example.org` addresses, labelled "Sample entry"). Replace them through the editor.
- API: the default store is in memory per serverless instance. Writes need `CLERK_SECRET_KEY` so the bearer token can be verified. Swap `getStore` for a durable store before relying on it in production.

## Data fields

| Field | Required | Notes |
|---|---|---|
| `name` | yes | up to 120 characters |
| `category` | yes | `helpline`, `office` or `escalation` |
| `department` | yes | responsible department |
| `jurisdiction` | yes | city, district or state served |
| `phone` / `email` / `website` | at least one | phone 3 to 15 digits; email format checked; website must be http or https |
| `hours` | no | free text |
| `sourceName`, `sourceUrl` | yes | where the contact was confirmed; http or https link |
| `lastVerifiedAt` | yes | `YYYY-MM-DD`, real date, not in the future |
| `note` | no | short note for citizens |
| `state` | system | `draft`, `published`, `withdrawn` |
| `version`, `history` | system | one history entry per change (last 50 kept) with field-by-field before and after |

Do not enter personal phone numbers or emails. Only official office, department or helpline contacts belong here.

## Moderation process

1. An admin adds an entry. It is saved as a **draft** and is not public.
2. Publishing needs every required field, an official source link and a verification date not older than 180 days.
3. Edits create a new version and a history entry (who, when, which fields changed). Two editors cannot overwrite each other: the API accepts `expectedVersion` and answers 409 on a stale one.
4. A published entry is **withdrawn** before it can be deleted. Withdrawn entries stay in the list so they are restored instead of re-added.
5. Published entries not re-verified for more than 180 days stay visible with a "Needs re-verification" notice.

## Validation and errors

- Duplicates: the same phone digits, email or website (host and path) in the same jurisdiction is refused with `ERR_DUPLICATE`, naming the existing entry.
- Errors are plain sentences shown next to the field. API codes: 400 validation, 401/403 auth, 404 missing, 409 duplicate/conflict/state, 422 stale verification, 429 rate limit, 503 store unavailable.
- Citizen views never expose drafts, withdrawn entries or history.

## Limits

- Browser data is editable from developer tools; the API role check is the real enforcement and requires a durable store for shared use.
- The page reads the browser store. It does not yet fetch from the API, so API edits and browser edits are separate until a durable store is wired in.
- Nothing here verifies that a phone number is live.

## Tests

```bash
npx vitest run src/services/publicContactDirectoryService.test.js src/pages/PublicContactDirectoryPage.test.jsx tests/public-contact-directory.test.js
```
