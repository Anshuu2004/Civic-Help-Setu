# Public-building accessibility audit workflow (#2751)

This connects the audit core from #2731 (`src/services/buildingAccessibilityWalkthroughService.js`, see [building-accessibility-walkthrough-audit.md](building-accessibility-walkthrough-audit.md)) to the app. The core is reused unchanged. Its rules stay in force: dimensions must be measured on site (photo estimates are rejected), a missing answer is `not_assessed` and never a pass, sign-off needs a different auditor, unresolved observations block sign-off, and no report is a certificate.

Page: `/building-accessibility-audits` (also `/public-building-accessibility-audit`). There is no navbar link.

## Important: no real standards pack is bundled

The only pack the app knows without configuration is the core's `SYNTHETIC-TEST-PACK`. Its numbers are invented. It is offered in the browser demo and in local development only; the API refuses it in production and preview (`syntheticPackAllowed: false` in the health response), and every screen, report and export of an audit made with it says it is synthetic.

A reviewed, jurisdiction-specific pack is still needed before real use. This change only provides the mechanism to configure one (below). No values from India's Harmonised Guidelines and Standards for Universal Accessibility in India 2021 or the Rights of Persons with Disabilities Act 2016 are included: the official guideline document could not be read while this was written, and values must not be copied from summaries. Whoever adds a pack must copy every value from the official document, cite clause and page for each check, and keep the pack `pending_review` until a qualified person has checked it.

## Parts

| Part | File |
| --- | --- |
| Standards pack configuration (statuses, sources, citations, validation) | `src/services/buildingAccessibilityStandardsConfig.js` |
| Bundled real packs (empty on purpose) | `src/data/buildingAccessibilityStandardPacks.js` |
| Workflow: roles, jurisdiction, guided steps, observations, submit, return, sign-off, reports, notifications, history, audit log | `src/services/buildingAccessibilityAuditWorkflow.js` |
| In-memory store (demo, local development, tests) | `src/services/buildingAccessibilityAuditMemoryStore.js` |
| Firestore store (production) | `api/_lib/buildingAccessibilityAuditStore.js` |
| HTTP API | `api/_lib/handlers/building-accessibility-audits.js`, registered in `api/[...path].js` |
| Browser client (live and demo) | `src/services/buildingAccessibilityAuditClient.js` |
| Page and components | `src/pages/BuildingAccessibilityAuditWorkspace.jsx`, `src/components/buildingAccessibilityAudit/` |
| Interface text (English, Hindi, Bengali, Tamil) | `src/data/buildingAccessibilityAuditStrings.js` |

## Data flow

```
surveyor: start audit (building + pack, pack fixed for the audit)
  -> guided steps: entrance, ramp, lift, accessible toilet, tactile path
       each check: measured (tape, laser, drawing) | yes / no | not assessed + reason | documented exception
       -> core validateAnswer per answer; invalid answers are refused per field
  -> manual observations (obstruction, damaged surface, ...): status "proposed"
auditor (not the surveyor, not the person who recorded it): confirm or reject each observation with a reason
surveyor: submit (refused while an observation is unresolved or nothing is recorded)
auditor: return to draft with a reason, or sign off
       sign-off: core signOff (four-eyes, credential reference, statement, no invalid answers,
       no unresolved observations) + workflow rule: the signer recorded nothing in this audit
report: core buildRemediationReport + renderReportText / renderReportHtml (the existing export),
        plus pack status, citations and confirmed observations
```

Core sessions live in memory, so each step rebuilds the session from the stored record through the core API (create, answers, observations, submit, sign-off with the stored statement and time). The rebuilt content hash is compared with the stored one: the detail view and report show `verified` or a `mismatch` warning.

## Roles

Roles come from Clerk `publicMetadata`, never from the browser.

| Metadata key | Meaning |
| --- | --- |
| `accessibilityAuditRole` | `surveyor`, `auditor` or `coordinator`. App admins are coordinators for all areas. |
| `jurisdiction` | Area key. `*` means all areas; give it only to coordinators. App admins without a key get `*`. Staff without a key see nothing. |
| `accessibilityAuditCredentialRef` | Auditor's registration or credential reference, stored with a sign-off. Without it an auditor cannot sign off. |

| Role | Can |
| --- | --- |
| surveyor | see own audits, start audits, record answers and observations, submit |
| auditor | everything a surveyor can, for all audits in the area; resolve observations; return; sign off; read the audit log |
| coordinator | read all audits, notifications and the audit log in the area (or all areas) |

Staff are stored as pseudonymous references: HMAC-SHA256 of the Clerk user id with `ACCESSIBILITY_AUDIT_ACTOR_PEPPER`, written in letters only (`stf-...`). The Clerk id is never stored.

## API

All routes are under `/api/building-accessibility-audits` and need a Clerk session token, except the health route. Mutations pass the CSRF and Origin checks of `api/[...path].js`. Limits: 60 requests a minute per client and instance, 16,000 characters per body, closed body keys, personal-data and media keys rejected.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /` | anyone | health: schema, elements, `standardsConfig`, `realPacks`, `syntheticPackAllowed`, `buildingsConfig`, `buildings` |
| `GET /me` | staff | role, area, permissions, whether a credential is set, storage mode |
| `GET /standards` | staff | packs usable in the caller's area, with status, sources and citations |
| `GET /buildings` | staff | buildings in the area with audit counts and the latest signed-off audit |
| `GET /buildings/:id/history` | staff | audits of one building |
| `GET /audits?status=&buildingId=&limit=` | staff | audits, newest change first (surveyors: own only) |
| `POST /audits` | surveyor, auditor | `{ auditId, buildingId, standardKey }` |
| `GET /audits/:id` | staff | record, evaluation, sign-off blockers, integrity |
| `POST /audits/:id/answers` | surveyor, auditor | `{ answers, revision }` (one guided step; stale revision gives 409) |
| `POST /audits/:id/observations` | surveyor, auditor | `{ observationId, element, kind, note }` |
| `POST /audits/:id/observations/:obsId/resolve` | auditor | `{ decision: confirm or reject, note }` |
| `POST /audits/:id/submit` | surveyor, auditor | `{ revision }` |
| `POST /audits/:id/return` | auditor | `{ reason }` |
| `POST /audits/:id/sign-off` | auditor | `{ statement }`; the credential comes from the account |
| `GET /audits/:id/report` | staff | report object plus the core text and HTML exports |
| `GET /notifications` | staff | in-app notifications for the caller's role, area or own audits |
| `GET /audit-log` | auditor, coordinator | latest entries and a hash-chain check |

## Configuration

| Variable | Required | Meaning |
| --- | --- | --- |
| `ACCESSIBILITY_AUDIT_ACTOR_PEPPER` | production and preview | At least 16 characters. Missing or shorter: every staff request returns 503 `pseudonymisation_not_configured`. Local development uses a fixed development pepper. |
| `ACCESSIBILITY_AUDIT_STANDARDS_JSON` | for real use | JSON array of pack configurations (format below). Invalid JSON or an invalid pack: 503 `standards_config_invalid`. |
| `ACCESSIBILITY_AUDIT_BUILDINGS_JSON` | for real use | JSON array of `{ id, label, jurisdiction }`. Production and preview list only these buildings; local development adds three synthetic demo buildings. Invalid: 503 `buildings_config_invalid`. |
| `FIREBASE_SERVICE_ACCOUNT` (existing) | production and preview | Without Firestore the API returns 503 there; local development uses memory. |
| `CLERK_SECRET_KEY` (existing) | yes | Session verification. |

Building labels are public building names; they must not contain names of people or contact details (checked).

### Standards pack format

Checked by `validatePackConfig()`:

```json
{
  "pack": {
    "id": "IN-EXAMPLE-PACK", "version": "0.1.0", "title": "...", "effectiveFrom": "YYYY-MM-DD",
    "checks": [{
      "id": "ent.door_width", "element": "entrance", "type": "min", "unit": "cm", "value": 0,
      "impact": "blocks_access", "remediation": "...", "label": "...",
      "citation": { "sourceId": "src-1", "clause": "...", "page": "..." }
    }]
  },
  "status": "pending_review",
  "appliesTo": ["*"],
  "jurisdictionLabel": "...",
  "sources": [{ "id": "src-1", "title": "...", "publisher": "...", "url": "https://...", "edition": "..." }],
  "review": null
}
```

- `status`: `synthetic` (id must contain `SYNTHETIC`; never allowed in production), `pending_review` (cites official sources, not yet checked by a qualified person) or `reviewed` (needs `review: { reviewedOn, reviewerRef, reference }`).
- Every check of a real pack needs a label and a citation to a listed source with a clause. Every source needs an `https` URL, publisher and edition.
- A pack id and version can only ever have one content. Changing a value means a new version; old audits keep the version they started with, and an audit whose pack content changed is reported as `standard_changed` instead of being re-evaluated silently.
- `appliesTo` limits the pack to area keys; `*` means every area.

## Storage

Firestore collections, server-only in `firebase/firestore.rules` (clients cannot read or write them):

| Collection | Content |
| --- | --- |
| `buildingAccessibilityAudits` | one document per audit: answers, observations, history, returns, submission, sign-off, content hash, summary |
| `buildingAccessibilityAuditNotifications` | in-app notifications (audience role, area or staff reference) |
| `buildingAccessibilityAuditLog` | hash-chained audit log in the core `createAuditLog` format, SHA-256 |
| `buildingAccessibilityAuditMeta` | `auditLogHead` document for the chain |

Every change runs in one Firestore transaction (audit, notifications and log entry together) with a revision check. Composite indexes are in `firebase/firestore.indexes.json`; a test checks that every query the store can make has an index.

No personal data is stored: staff are pseudonymous references, notes are checked for phone numbers, e-mail addresses, Aadhaar and PAN numbers, and photo or file fields are refused. Retention is not automated; agree it with the data owner before real use.

## Interface

- Guided steps with a step list (`aria-current="step"`), one fieldset per check with a nested radio group, labelled inputs, errors next to the field and linked with `aria-describedby`, and a polite live region for results.
- Focus moves to the audit heading when an audit opens. Tables have captions and header cells and scroll inside a focusable region on small screens. Touch targets are at least 44 px; colours are always paired with a text label; forced-colours mode is supported.
- Text in English, Hindi, Bengali and Tamil, following the app language setting. Building names, notes and the remediation text of a pack are data and are not translated. The downloadable text and HTML reports use the English wording of the core export.
- Without Clerk, or on request, a demo mode runs the same workflow in the browser on synthetic buildings and the synthetic pack, with four demo users to try independence rules. Nothing is sent or stored.
- Notifications are in-app only. No e-mail or SMS is sent.

## Tests

- `src/services/buildingAccessibilityAuditWorkflow.test.js`: workflow rules, independence, integrity, reports, pack configuration.
- `api/_lib/buildingAccessibilityAuditStore.test.js`: Firestore store against a fake with transaction rules, index coverage.
- `tests/building-accessibility-audits-api.test.js`: HTTP handler, dispatcher registration, CSRF, Clerk verification (mocked), fail-closed settings.
- `src/pages/BuildingAccessibilityAuditWorkspace.test.jsx`: page in jsdom: demo walkthrough to sign-off and report, independence, personal-data rejection, language switch, live-mode headers and access states, translation key parity.
- `firebase/emulator/firestore-rules.test.mjs`: the four collections are server-only (needs the emulator).

## Limits and not verified

- No reviewed or pending-review real standards pack is included.
- The Hindi, Bengali and Tamil text has not been reviewed by native speakers.
- The page has not been tested with a screen reader or other assistive technology; only automated checks in jsdom were run.
- The Firestore store was tested against a fake, not the emulator or a real project.
- Checks are simple min, max and yes / no rules from the core; conditional rules need a richer pack format.
- Rate limits are per server instance. The audit log is one chain for all areas.
- The building list is a configuration value, not a managed registry; there is no screen to edit it.
