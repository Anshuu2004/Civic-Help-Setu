# Document authenticity guidance

Route: `/document-authenticity`

## Channels

`src/data/documentChannels.js` lists one official site per document with the date its link was
reviewed. On 2026-12-01 each link loaded on the government domain shown. That check covers the
address only, not any particular feature of the site, so the page asks the resident to look for the
verification option there or to ask the issuing office.

A link is shown only when every record for a document is complete, uses https on a `.gov.in` or
`.nic.in` domain and all records agree on the site. A review older than 180 days is marked as needing
a recheck.

Driving licences are not listed: the transport portal did not respond during the review.

## Scam reports

The page builds a text draft the resident copies into <https://cybercrime.gov.in/> and mentions the
1930 helpline. The draft stays in page memory. Descriptions containing ten or more digits, a PAN, or
a written-out OTP, PIN or password are refused. The filter cannot catch every sensitive detail, such
as a name or address.

## Assumptions

- Dates are UTC calendar days.
- The page gives no verdict on whether a document is genuine.
