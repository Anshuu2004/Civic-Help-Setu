# Offline and CSC application assistance locator: model and lookup (#2467)

## What it is
A deterministic data model and lookup over verified-source records about Common Service Centre (CSC) assistance and one State counter helpdesk. It holds no office, address, phone number or hours of its own, collects no personal data, and never shows stale or unverified records as current.

- Data: `src/data/issue2467AssistanceLocatorData.js`
- Engine: `src/services/issue2467AssistanceLocatorService.js` (date, source and staleness helpers imported from the #2346 engine)
- Tests: `src/services/issue2467AssistanceLocatorService.test.js` (`npx vitest run src/services/issue2467AssistanceLocatorService.test.js`)

## Records (read from official pages on 2026-12-07)
| Record | Source | What is recorded |
| --- | --- | --- |
| CSC Locator | digitalseva.csc.gov.in (link) and locator.csccloud.in | link labelled "CSC Locator", the four search modes (State, VLE address, CSC ID, PIN), locator helpdesk e-mail and phone as printed on the page. |
| CSC helpdesk | csc.gov.in | 14599 (Citizen and VLE), 9:30 AM to 6:00 PM, Monday to Saturday; page footer says last updated 11-11-2026. |
| CSC Grievance Redressal Portal | csc.gov.in, digitalseva.csc.gov.in | footer link and "Log/Track Your Issue" link. The portal is hosted on cscprod.my.site.com, a third-party domain recorded as an extra host that a maintainer must confirm. |
| What a CSC is | csc.gov.in | one sentence on access points for G2C e-services. |
| CSC payment advisory | csc.gov.in | CSC's notice tells operators (VLEs) not to pay anyone for verification or activation. It is addressed to operators, not citizens. |
| Rajasthan e-Mitra technical support | emitra.rajasthan.gov.in helpdesk PDF | toll free 181, support e-mail and two Jaipur numbers. The document reads as a kiosk-side technical-support sheet, lists no kiosk addresses, and prints no date. |

Each fact has `sourceUrl`, `publishedOn`, `publishedBasis`, `locator`, a short verbatim `quote` and `lastVerifiedOn`. `publishedOn: null` means the source prints no date, and `publishedBasis` says why. Quotes were machine-checked against the fetched text. A phone number or e-mail is shown only if it appears in its quote.

## No centre list
No official downloadable dataset of centre addresses was found; the locator is an interactive search page. `OFFICIAL_CENTRES` is empty. A centre can be added only with provenance whose quote contains its address (and phone if given). Test centres are flagged `testData`, must be named "TEST DATA ...", and are never returned unless the caller passes `allowTestData`. All test data in the test file is clearly labelled.

## Engine rules
- Source must be https on an official host (`gov.in`, `nic.in`, `ac.in`, `edu.in`) or a documented extra host with a recorded reason.
- Verification older than 90 days is stale and the record's facts are withheld. A verification date in the future is unverified.
- Display states: `current` (approved review, fresh), `verified_awaiting_review`, `stale`, `unverified`. All real records are `pending_review`, so none shows as `current`.
- The lookup accepts only `state`, `route` and `need` from closed lists; identifiers, phone numbers and e-mail addresses are rejected.
- `gaps` states what is not known: no centre list, no State record for the chosen State, and routes for which no official page was read.

## Update workflow
1. Open the official page, copy only stated facts with a locator and short quote, set `lastVerifiedOn` to the day checked, and leave `publishedOn` null with a basis if no date is printed.
2. Bump `version`; have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
No UI (mobile, screen reader, keyboard, low-bandwidth), no multilingual text, no persistence or reviewer audit log. Online, school/college-mediated and Panchayat/ULB/department routes have no records because no official page was read for them. No accessibility-support source was read. Only one State (Rajasthan) has a counter record and its source is operator-facing. No physical centre addresses are held.
