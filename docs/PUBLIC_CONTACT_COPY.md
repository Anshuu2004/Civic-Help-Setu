# Copy Official Service Contact Details (`#1971`)

## Behavior
- **Eligible Public Contacts Only**: `extractEligiblePublicContacts` allowlists public phone numbers (`publicHelpline`, `helpline`, `publicPhone`), public support emails (`publicEmail`, `supportEmail`), official URLs (`officialLink`, `portalUrl`), and public `officialSources` / `publicContacts` entries.
- **Accessible Copy & Feedback**: `PublicContactCopyCard` provides per-field Copy buttons (`aria-label="Copy <label> (<type>)"`), `role="status"` `aria-live="polite"` status announcements, and selectable (`select-all`) text.
- **Clipboard Fallback**: When `navigator.clipboard.writeText` is unavailable or permission is denied, `copyPublicContactValue` returns `{ ok: false, fallbackRequired: true }` and the UI displays manual `Ctrl+C` / `Cmd+C` selection guidance.

## Privacy & Limitations
- Entries marked `isPrivate: true`, `hidden: true`, or `visibility` in `['private', 'internal', 'hidden', 'staff-only']` are never extracted or displayed.
- Does not transmit copied values or analytics to any server.
