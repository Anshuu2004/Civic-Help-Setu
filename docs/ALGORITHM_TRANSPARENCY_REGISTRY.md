# Algorithm transparency registry

Route: `/algorithm-registry`

## What an entry records

Tool name, owning team, purpose, inputs, known limitations, data categories, impact level, next review
date and, optionally, claims. A high impact tool (one that can affect access to a service, money,
rights or safety) also records who checks its results, how a person can overrule it and how a
resident can challenge a result.

## Performance claims

Absolute wording such as "guaranteed", "error-free" or "unbiased" is rejected unless negated. A
percentage is rejected in descriptive fields and accepted only as a claim with an https evidence link
and the date it was measured. The check is a word and number filter. It will miss claims worded other
ways and it cannot judge whether evidence supports a claim, so a reviewer still has to read both.

## Permissions and publishing

Anyone can read the registry and check a draft. `publishVersion` accepts only the `reviewer` role,
needs a change note and appends a version without editing earlier ones. The role check is not a
security boundary: the page offers no publish action, published entries live in
`src/data/algorithmRegistry.js`, and they change only through a reviewed pull request.

## Privacy

Drafts stay in page memory. Email addresses and long numbers are rejected in descriptive fields.

## Assumptions

- A tool is current through its review date, "due soon" in the last 30 days and overdue afterwards.
- Dates are compared as UTC calendar days.
- The registry starts with one entry. It does not claim to list every automated tool in the app.
