# Scam and impersonation report triage

Route: `/scam-reports`

## Publishing an advisory

Records live in `src/data/scamAdvisories.js`, which starts empty. Each needs `id`, `title`,
`advice`, `reviewedBy`, `reviewedOn`, `expiresOn` (`YYYY-MM-DD`) and an https `sourceUrl` on
`.gov.in` or `.nic.in`. Incomplete, future-dated or expired records are not shown, and neither are
records that share an `id` but differ in advice or source.

## Reports

- A report needs a type, date and description. No identity document or number is asked for.
- Text with ten or more digits, a PAN, or a written-out OTP, PIN, CVV or password is refused.
- Urgency hints come from English keywords: physical threats point to 112; blackmail, "digital
  arrest" and lost money point to 1930. A report with no hint may still be urgent.
- Drafts of one type sharing at least 60% of their words are grouped. Nothing is merged or deleted.

## Data handling

Drafts stay in page memory and disappear on reload. Nothing is sent, stored or reviewed by the app.
The filters cannot catch every personal detail, such as a name or address.
