# Official application-link verification and broken-link monitor (#2463)

## What it is
Pure functions that decide whether a URL may be called official, plus a link-health record model with human review. Network checks go through an injected `fetcher`, so the module never touches the network and tests use mocks. Nothing is collected or sent anywhere.

- Service: `src/services/issue2463OfficialLinkService.js`
- Seed records: `src/data/issue2463OfficialLinkData.js`
- Tests: `src/services/issue2463OfficialLinkService.test.js` (`npx vitest run src/services/issue2463OfficialLinkService.test.js`)
- Reused from #2356 (imported): `parseDay`, `istDay`, `findSensitiveIdentifiers`, freshness constant.

## URL rules (`classifyUrl`)
- Official means `https` (http is flagged) on `gov.in` or `nic.in`, exact host or subdomain. Other hosts are `not_official`; a maintainer-listed `authorisedHosts` entry makes a host `authorised_pending` (a person must still confirm it), never `official`.
- Blocked: non-web schemes, invalid URLs, embedded user name or password, IP-address hosts, shorteners (bit.ly, tinyurl, t.co and others), punycode/non-ASCII hosts, secrets in the query (otp, password, pin, aadhaar), and look-alikes: `gov`/`nic` used as a left-hand label (`gov.in.evil.com`), hyphenated or digit-swapped forms (`scholarships-gov.in`, `g0v.in`) and hosts within two edits of a known official host. The look-alike check is a heuristic over a short seed list, not a registry.

## Redirect rules (`evaluateRedirectChain`, `checkLink`)
At most 5 redirects, no loop, no hop that leaves the official domains, no https-to-http downgrade, no shortener hop, and the chain must end in a 2xx. A permanent redirect (301/308) to an official URL is `moved`; 404/410 is `broken`; 403, 5xx or an error is `unverified`. `checkLink` follows hops itself from an injected `fetcher(url) -> { status, location? }` and does not fetch a blocked target.

## Link-health records
States `ok`, `broken`, `moved`, `unverified`; purposes include `registration_form`. A direct apply link is shown only for an approved, official, https, `ok`, recently checked (30 days), unexpired registration form; otherwise the result says to state that applications are office/institution-mediated or not open. One failed check is `unverified`; two in a row are `broken`. The monitor never approves a link or changes its URL: a moved link stores a proposed URL that a named person must approve, and it must be official. Reviews need a note, refuse sensitive text, and are written to a hash-chained audit log (`verifyLinkAudit`; a plain integrity check, not a signature).

## Seed records (requested on 2026-12-07)
Ten URLs, each fetched once: NSP home, myScheme, UGC, the NSP institute manual PDF and the ICSSR doctoral page loaded (`ok`, though ICSSR is off the gov.in allowlist); `nsp.gov.in/ViewMoreAnnouncement` and `/student-announcements` returned 404 once (recorded `unverified`, may be a fetch-tool artefact); digitalindia.gov.in, nic.in and india.gov.in returned 403 to the automated fetch (`unverified`). All are `pending_review`. No registration form is seeded because none was confirmed.

## Not done
No UI, no scheduler or real fetcher (only the injected interface), no persistence, no consent or notification wiring, no multilingual text, no signed audit log, no form-purpose detection from page content (the purpose is a human-entered field), no content check that a form is the genuine one.
