# Eligibility rules workflow (#2754)

Connects the versioned eligibility rules engine from #2734 / #2878
(`src/services/versionedEligibilityPolicyService.js`, see
[versioned-eligibility-policy-engine.md](versioned-eligibility-policy-engine.md)) to the app:
stored policies and versions, an API with sign-in, a citizen page, a staff page, human
decisions, corrections and appeals. The engine is reused, not copied. Its only change is
an additive `restore` option on `createPolicyRegistry`; its own tests run unchanged.

The engine's output is advice. It never approves or refuses anything: only an officer
records a decision, and a different officer answers an appeal. Missing or unknown answers
stay `needs_information`; they are never read as "no".

## Files

| Part | File |
| --- | --- |
| Official rule sets | `src/data/eligibilityPolicyOfficialRuleSets.js` |
| Workflow (pure, store and clock injected) | `src/services/eligibilityPolicyWorkflowService.js` |
| In-memory store (tests, local development, demo mode) | `src/services/eligibilityPolicyMemoryStore.js` |
| Firestore store and store selection | `api/_lib/eligibilityPolicyStore.js` |
| API handler | `api/_lib/handlers/eligibility-policies.js` (registered in `api/[...path].js`) |
| Browser client (live and demo) | `src/services/eligibilityPolicyClient.js` |
| Citizen page `/eligibility/rules-check` | `src/pages/EligibilityRulesCheckWorkspace.jsx` |
| Staff page `/eligibility/policy-workspace` | `src/pages/EligibilityPolicyStaffWorkspace.jsx` |
| Page parts | `src/components/eligibilityPolicy/` |
| Interface text (en, hi, bn, ta) | `src/data/eligibilityPolicyStrings.js` |

The pages have no navbar link (like the other workspace pages). The existing
`/eligibility` page links to the citizen page.

## Data flow

```
official scheme records (#2490, #2514, #2499, #2540)
   -> official rule packages (ruleSet + provenance), every condition cited
   -> author imports or drafts -> fixtures must pass -> in review
   -> approver (not the author or last editor) checks each source, approves
      (engine: different person, conflicts block approval)
   -> approver publishes -> the version in effect today is shown to citizens

citizen answers (only the fields the rules read)
   -> quick check: engine evaluation, explanation tree, missing information and
      documents; nothing stored, nothing audited
   -> request: stored with the answers, the engine's advice and the rule version
   -> officer: approve / do not approve / ask for more information (reason required)
   -> citizen: correct answers (re-evaluated with the rules in effect) or ask for review
   -> a different officer upholds or overturns
```

Every step writes the record, the service summary, notifications and audit entries in one
transaction. The audit entries form one SHA-256 chain in the engine's format, so the
engine's `verifyAuditLog` checks it.

## Official rule sets

Three rule sets are converted from source-grounded records already in the repo. Each
condition, document and note copies the source URL, page or paragraph, a short verbatim
quote, the date basis and the last-read date from the record's fact object when the module
loads (`citeFact`), so a citation cannot drift from its record. No condition was added that
the records do not state.

| Service | Built from | Conditions | End date |
| --- | --- | --- | --- |
| `pm-vishwakarma` | #2490, #2514 | age 18+, one of the 18 listed trades, self-employed in the unorganised sector, no similar credit loan (or a MUDRA / SVANidhi loan repaid), one member per family, no one in government service in the family | none printed (guidelines say "up to 2027-28") |
| `pm-kusum-component-b` | #2499 | applicant type, for irrigation, no grid pump on the land, not installed yet, then a new pump outside a dark zone or a diesel replacement (outside a dark zone, or in one with micro-irrigation) | 2027-04-01 (scheme period in the cited Lok Sabha answer) |
| `sbm-urban-household-toilet` | #2540 | household situation in the target group, no earlier toilet funds | none (Cabinet approval to 2025-26; no extension order was read) |

All three are national (`jurisdiction.level = national`), `verificationStatus:
needs_verification`, with `effectiveFrom` 2026-12-07: the records give no start date, so
the date the conditions were last read is used and `effectiveFromBasis` says so. Only
`gov.in`, `nic.in` and `sansad.in` hosts (and hosts a package declares with a reason, such
as `sbmurban.org` for SBM-Urban) count as official sources. A maintainer has to check every
condition against its source before approving: the review form requires the approver to
confirm that, and approval records who checked and when (`verified`, `verifiedOn`).

Each package has synthetic test applicants (fixtures) with expected outcomes; a draft cannot
be sent for review or approved while one fails. Synthetic packages (no citations) can be
drafted and tested but never published.

Questions are generated from the rule set: each field the rules read has a question
(number, yes/no or choice) and every question offers "I do not know". Hindi policy text is
included for all three schemes; Bengali and Tamil show English policy text and the page
says so.

## API

Base `/api/eligibility-policies`. JSON in and out, `Cache-Control: no-store`.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | health, storage kind, engine and workflow versions |
| `GET /policies` | anyone | published rules in effect today |
| `GET /policies/:service` | anyone | one published policy: rules, questions, sources, documents, notes |
| `POST /check` | anyone | advice for answers; nothing stored |
| `GET /me` | signed in | role, area, storage |
| `GET /cases`, `POST /cases` | signed in | own requests; ask an officer (idempotent with `requestId`) |
| `GET /cases/:id` | owner, officer of that State | one request with its explanation tree |
| `POST /cases/:id/correction`, `/appeal`, `/delete` | owner | correct, appeal a decision, delete |
| `GET /notifications`, `POST /notifications/:id/read` | signed in | in-app notifications |
| `GET /staff/policies` | staff | services and versions in the caller's area |
| `POST /staff/policies/import-official` | author | add the official rule sets as drafts |
| `POST /staff/policies/:service/versions` | author | new draft (`package`) or copy (`copyFrom`) |
| `GET`/`POST /staff/policies/:service/versions/:v` | staff / author | read; edit a draft (`expectedUpdatedAtMs` against lost updates) |
| `GET .../:v/simulation` | staff | fixtures, change against the published version, conflicts, citation count |
| `POST .../:v/submit` | author | send for review |
| `POST .../:v/review` | approver | `approve` (with `sourcesChecked`) or `request_changes`, with a reason |
| `POST .../:v/publish`, `.../:v/withdraw` | approver | publish; withdraw with a reason |
| `POST /staff/policies/:service/rollback` | approver | new version copying an earlier one from a date |
| `GET /staff/cases?status=` | officer | requests in the officer's State |
| `POST /staff/cases/:id/decision` | officer | `approved`, `denied`, `more_information`, with a reason |
| `POST /staff/cases/:id/appeal-resolution` | officer (not the one who decided) | `upheld` or `overturned`, with a reason |
| `GET /staff/audit`, `POST /staff/retention/run` | approver | audit log with chain check; delete expired records |

Errors carry a `code` (for example `self_review` 403, `sources_not_checked` 409,
`policy_not_for_area` 409, `personal_data_rejected` 400). Through the app's dispatcher the
shared error contract replaces the body with a generic code; the pages then work from the
status.

## Roles and areas

Sign-in is the Clerk session token. The role and area are read on the server from Clerk
`publicMetadata`:

- `eligibilityPolicyRole`: `author`, `approver` or `officer`. An app admin without one is
  an approver. Everyone else is a resident (citizen).
- `eligibilityPolicyJurisdiction` (else `jurisdiction`): `"*"` for all of India or a State
  or Union Territory name. National policies need `"*"`; a State policy needs that State.
  Officers see and decide requests from their State only.

Separation of duties: the author or last editor of a version cannot review it (checked by
the workflow and again by the engine); an officer cannot decide their own request; the
officer who decided cannot answer the appeal. Refusals of these kinds are written to the
audit log.

## Storage

Firestore collections (server only, see [FIREBASE_RULES.md](FIREBASE_RULES.md)):
`eligibilityPolicyServices` (summary per service), `eligibilityPolicyVersions`
(`<service>__v<n>`), `eligibilityPolicyCases`, `eligibilityPolicyNotifications`,
`eligibilityPolicyAudit` (zero-padded sequence ids) and `eligibilityPolicyMeta`
(`auditHead`). Rule sets, provenance and case details are stored as JSON text so rule trees
never hit Firestore's nesting limits; fields used in queries stay top-level. Composite
indexes are in `firebase/firestore.indexes.json`; a test checks that every multi-field
query the workflow runs has one.

Without `FIREBASE_SERVICE_ACCOUNT`, production and preview answer 503 and save nothing;
local development and tests use one in-memory store per process (lost on restart, shown as
"temporary storage" on the pages).

## Privacy and retention

- Clerk ids are never stored. Records hold `act-` + a salted SHA-256 reference.
  `ELIGIBILITY_POLICY_ACTOR_SALT` (16+ characters) is required in production and preview;
  without it every signed-in route answers 503.
- Only the fields the rules read are accepted. Names, phone numbers, e-mail, Aadhaar,
  PAN, bank, address and similar keys are refused, and free-text reasons and notes are
  checked for phone, e-mail, Aadhaar-like and PAN-like text. Documents are ticked, never
  uploaded or numbered.
- The audit log holds step names, roles, references, ids, versions and outcomes, never
  answers.
- Quick checks store nothing.
- Retention: requests without a decision 90 days, decided requests 365 days,
  notifications 90 days. Expired records are hidden at once and deleted by
  `POST /staff/retention/run` (approver). It is not scheduled; run it from the staff page
  or a scheduled job.
- A resident can delete a request: without a decision it is removed; with one, the
  answers and evaluation details are removed and only the decision record stays until its
  retention date.

## Pages

Both pages work in English, Hindi, Bengali and Tamil (`LanguageContext`, with fallback to
English), set `lang`, use labels, fieldsets, headings and live regions, show status in
words (not colour alone), use 44px targets and work on narrow screens. When the live
service cannot be reached they offer a demo mode that runs the same workflow in the tab:
the demo approves and publishes the official rule sets with demo users only to show the
steps, which the page states is not a real source check.

- Citizen page: pick a scheme; see its area, version, dates, verification status and
  source date; answer the generated questions; tick documents; quick check or ask an
  officer; read the explanation tree with the source of every condition, missing
  information, missing documents, notes and how to disagree; follow, correct, appeal and
  delete requests; notifications. Age and State can be filled from a saved applicant
  profile with one click (never from the built-in example profile).
- Staff page: services and versions with status, dates, verification and who acted;
  import, copy, JSON draft editor, test cases and conflicts, submit, review with the
  source check, publish, withdraw, roll back; officer queue with answers, documents,
  advice and explanation, decisions and appeal answers; audit log with chain check;
  retention run; notifications.

Notifications are in-app only. Nothing is sent by SMS or e-mail.

## Limits

Package 60,000 characters (API body 70,000 for staff package writes, 8,000 otherwise),
100 versions per service, 200 services, 10 evaluations per request, 20 open requests per
person, reasons 5 to 500 characters, quotes at most 40 words. Rate limits: 120 requests a
minute per address, 30 checks a minute per address, 30 changes a minute per person.

## Setup

1. Set `FIREBASE_SERVICE_ACCOUNT` and `ELIGIBILITY_POLICY_ACTOR_SALT` on the server.
2. Deploy `firebase/firestore.rules` and `firebase/firestore.indexes.json`.
3. Give staff accounts `eligibilityPolicyRole` and `eligibilityPolicyJurisdiction` in Clerk.
4. An author imports the official rule sets; an approver checks every source, approves and
   publishes.

## Not verified

- The official rule sets need a maintainer to check each condition against its source;
  the conditions, the SBM-Urban mission period and the start dates are as read on
  2026-12-07 and were not re-checked against the live sites.
- Firestore is tested with an in-repo test double and the rules case in
  `firebase/emulator/firestore-rules.test.mjs`; the emulator was not run for this change.
- Clerk verification is mocked in the tests.
- Hindi, Bengali and Tamil text has not been reviewed by native speakers.
