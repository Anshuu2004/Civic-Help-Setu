# Service directory share links (#1964)

Builds on the shareable directory URL from #1944. The public directory at `/services` keeps its
search, filters and sort in the address bar, and **Copy Shareable Link** copies a clean link that
someone else can open to see the same view.

## What a shared link contains

`buildShareableDirectoryUrl` in `src/utils/searchParams.js` writes only these allowlisted keys, and
only when they differ from the default:

| Key | Meaning | Kept when |
| --- | --- | --- |
| `q` | search text | it does not look like personal details (see below) |
| `cat`, `dept` | category, department | the value exists in the catalogue |
| `mode`, `diff`, `fee`, `speed` | application mode, complexity, fee, speed | the value is one of `FILTER_OPTIONS` |
| `sort` | sort order | the value is one of `SORT_KEYS` |
| `state`, `district` | jurisdiction | it does not look like personal details |

Never included: the eligibility text (`elig`, it can describe the person's own situation), any
other query parameter, saved services, comparison lists or anything from the account.

Opening a link is safe with any input: unknown keys are ignored and unknown values fall back to the
defaults (`parseServiceFilters`, tested in `src/pages/ServicesUrlParams.test.jsx`).

## What the page shows

- **Copied:** a visible message, "Link copied. It opens the directory with the same search, filters
  and sort." The message is in a polite live region, so screen readers hear it too.
- **Clipboard blocked or missing** (no permission, insecure context, older browser): a read-only
  field with the full link. It gets focus with the link selected, ready for Ctrl+C or a long-press.
- **Something left out:** "Not included in the link: …" names the eligibility text, or the search
  text when it looks like personal details, so the person knows the other side will not see exactly
  the same view.
- The result hides itself as soon as a filter changes, so an out-of-date link is never on screen.
  **Dismiss** closes it and returns focus to the button.

## Personal details are kept out of the address bar

The search and eligibility boxes write into the address bar, which ends up in browser history, in
bookmarks and in any link copied from the address bar. When the text typed or pasted into either
box looks like personal details, the page does not write it there. The box keeps its previous text,
and a notice explains that the directory does not need the information.

`isSensitiveShareText` treats these as personal details:

- Aadhaar-like 12-digit numbers (with or without spaces or dashes), PAN, email addresses, Indian
  mobile numbers (also written 5 + 5 digits), and any number of 8 or more digits, also with single
  spaces or dashes between them;
- bearer tokens and JWTs;
- `token`, `session`, `auth`, `password`, `otp` followed by a value that contains a digit
  (`otp 482913`, `token=ab12cd34`);
- a case, application, reference, acknowledgement, complaint, grievance or registration number
  (`case #4455`, `application no. 2024/17`, `complaint id CMP77`).

Service names are ordinary searches and stay shareable: `Aadhaar update`, `PAN card`,
`password reset`, `OTP not received`, `application number` (without a number) and PIN codes.
Before #1964 the words "aadhaar" and "pan" on their own made the share link silently drop the search,
so a link to the Aadhaar or PAN services opened an unfiltered directory.

## Configuration

None. The allowlist is `SHAREABLE_FILTER_KEYS`, the patterns are `SENSITIVE_SHARE_PATTERNS` (both in
`src/utils/searchParams.js`) and the wording is in `src/services/directoryShareLinkService.js`.

## Data handling

Nothing is stored or sent. The link is built in the browser from the current address and copied with
the Clipboard API, or shown for the person to copy.

## Limitations

- Pattern matching cannot recognise every kind of personal detail. A name, an address or a short
  number is not detected, and a number typed one digit at a time reaches the address bar until it has
  8 digits (so at most its first 7 digits).
- A link opened from somewhere else with personal details already in it is not rewritten. The copied
  share link still leaves them out.
- The older token-based view at `/shared-directory/:token` (#475) is separate and unchanged.

## Tests

```bash
npx vitest run src/utils/searchParams.shareable.test.js src/services/directoryShareLinkService.test.js \
  src/components/services/DirectoryShareLink.test.jsx src/pages/ServicesShareLink.test.jsx
```
