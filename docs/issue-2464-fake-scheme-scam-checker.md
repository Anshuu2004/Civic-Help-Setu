# Fake free laptop / phone / scooty scheme and registration scam checker (#2464)

## What it is
A pure service and a researched data file. The data lists officially denied fake offers and fee-based registration scams, each with its source, publication date, locator, short quote and last-verified date. The service decides which of those may be shown as current, checks pasted message text and links against deterministic rules, and builds a report workflow and a printable guide.

Code: `src/services/issue2464FakeSchemeScamService.js`. Data: `src/data/issue2464FakeSchemeScamData.js`. Tests: `src/services/issue2464FakeSchemeScamService.test.js` (run `npx vitest run src/services/issue2464FakeSchemeScamService.test.js`).

The anti-fraud rules are the ones from #2356 and are imported, not copied: `assessFraudRisk` (fee, OTP/Aadhaar/bank, guaranteed award, too-good-to-be-true, pressure, chat-app and link rules), `findSensitiveIdentifiers`, `parseDay`, `istDay`, `DEFAULT_OFFICIAL_DOMAINS` and `MAX_VERIFICATION_AGE_DAYS`. This change adds `free_asset_offer`, `personal_details_request`, `forward_chain`, `fake_approval_letter`, `lookalike_government_domain` and `matches_officially_denied_scheme_name`.

## Researched records (12)
Read on 2026-12-07.

- 9 verified: five free-laptop denials (12 Jan, 14 Mar, 20 Apr, 27 Apr, 14 Jun 2026), a free-scooty video (8 Dec 2025), an AI video of gold/mobile/vehicle freebies (4 Jan 2026), an AI video of free school-children recharge (30 Apr 2026) and the PM-KUSUM Rs 8,000 registration-fee scam with a fake approval letter (8 Sep 2024).
- 3 not shown as fact: a 2023 Kerala fact-check page (read only through a translation, so no verbatim quote), and Karnataka and Mizoram notices that were only seen as search results and failed to load.
- 3 official channels: the PIB Fact Check contact line (factcheck.pib.gov.in), the I4C FAQ naming cybercrime.gov.in and National Helpline 1930 for financial fraud, and myscheme.gov.in.

Important about the sources: the verified items are articles on newsonair.gov.in (Prasar Bharati news service) that report a statement of the PIB Fact Check Unit. They are reports of the PIB statement, not the PIB post itself, and each record says so in `sourceType`. The articles are a few sentences long and have no paragraph or page numbers, so the locator is the whole article. The site-wide "Last Updated" footer on that site is not the article date and is not used.

## When a record may show as current
`evaluateRecord` returns `current`, `stale`, `unverified` or `invalid`. Only `current` has `showAsCurrent`.

| Status | Meaning |
| --- | --- |
| `unverified` | not read in full from its source (`unverified`, or `translation_only`) |
| `invalid` | missing/non-https/non-official source, no quote or locator, bad or future dates, or no publication date and no stated basis |
| `stale` | last verified more than 30 days ago |
| `current` | none of the above. An item published over a year ago keeps the reason `older_item` |

## Message checker
`checkMessage({ text, links })` returns `level` (`high`, `medium`, `none`), the flags with their origin, matched record ids, link hosts and whether each is official, privacy warnings and next steps. It never says a message is genuine; `none` carries the notice "No rule fired. That is not proof the message is genuine". The pasted text is not returned or kept. If it looks like it holds an Aadhaar, phone, e-mail, account number or OTP, the result tells the person not to share it.

A matched scheme name comes only from verified denial records. PM-KUSUM is a real scheme, so its name alone does not raise a flag.

## Report workflow and guide
`reportWorkflow` builds steps only from channels that are current: PIB Fact Check (WhatsApp and e-mail as printed on its page), cybercrime.gov.in with the 1930 helpline for financial fraud, and myscheme.gov.in. A stale channel is withheld, so no contact is shown without a fresh check. `printableGuide` gives a plain-text version.

## Not covered
- No page or form: no UI, mobile layout, screen-reader, multilingual or offline work. The checker and guide are functions and text.
- No persistence and no submission of reports anywhere; the workflow only tells a person where to go.
- The PIB posts and press notes themselves were not opened (PIB pages returned HTTP 403 to the fetch tool); the PIB statements are known through the News On AIR reports.
- The list is not complete. It does not cover state-run laptop or scooty schemes that are genuine, and it does not say which of those are open. Those need each state's own official notice.
- The PM-KUSUM article also names a ministry toll-free number; it was not confirmed on the ministry site, so it is not used.
- The checker is keyword and link matching. It will miss new wording and may flag a genuine warning that repeats scam words.
