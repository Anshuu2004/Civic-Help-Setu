# Civic service accessibility conformance test runner (#2836)

Module: `src/services/accessibilityConformanceRunnerService.js`. Tests: `src/services/accessibilityConformanceRunnerService.test.js`.

The runner audits page HTML and translation bundles for a set of WCAG 2.2 failures, produces actionable issue reports, and provides a regression gate for CI with a human-approved waiver workflow. It is static and deterministic: no browser, no network, no dependency. A CI job renders each citizen workflow to HTML and passes it in.

It adds no UI or CI workflow and changes no existing code. Wiring it into `pr-quality.yml` and an HTML render step is a follow-up.

## What it checks (ruleset `2026.12.08`)
| Area | Rules |
| --- | --- |
| Language and direction | `lang-missing`, `lang-invalid` (also page versus expected locale and sub-document `lang`), `dir-missing` for right-to-left languages |
| Page structure | `title-missing`, `h1-count`, `heading-order`, `landmark-main`, `duplicate-id`, `table-headers`, `viewport-zoom` |
| Names and labels | `img-alt`, `input-label`, `button-name`, `link-name`, `iframe-title`, using a simplified accessible-name computation |
| ARIA | `aria-role-invalid`, `aria-ref-missing`, `aria-hidden-focusable` |
| Keyboard smoke | `tabindex-positive`, `click-no-keyboard` (click handler on a non-interactive element), `focus-outline-removed` (needs review); a tab-order list per page |
| Screen-reader smoke | an announcement list per page: role and accessible name of every control, so a person can read it as a script |
| Colour | `color-contrast` for inline colours (4.5:1, 3:1 for large text) |
| Media | `autoplay-media` |
| Multilingual | `i18n-missing-key`, `i18n-extra-key`, `i18n-empty`, `i18n-placeholder`, plus review hints `i18n-untranslated` and `i18n-script` |

Each issue has a stable `fingerprint` (rule, page and element path, not page text), `impact` (`critical|serious|moderate|minor`), WCAG criterion, `confidence` (`automatic` or `needs_review`), a safe snippet, a message and a fix hint. `formatIssueReport` renders one issue as Markdown for a tracker. Nothing is posted anywhere by the module.

## What it does not check
It does not run scripts, apply external CSS, drive a real keyboard or screen reader, test zoom and reflow, judge translation quality or check time limits. Every run returns `MANUAL_CHECKLIST` for those. A run with no findings means "no automatic finding", not "conformant", and the report says so.

## Architecture
- `parseHtml` is a small tolerant parser (comments, raw `script` and `style`, void elements, quoted attributes, unclosed tags, size and node caps).
- `auditHtml(html, { pageId, locale })` applies the rules and returns issues, announcements and tab order.
- `checkLocaleBundles(bundles, sourceLocale)` compares translation bundles with the source.
- `createConformanceRunner({ now })` runs suites, evaluates the gate, manages waivers and keeps the audit chain.

## Suites, retries and fallback
`runSuite` takes pages `{ id, locale, load }` where `load` returns or resolves to HTML. Each load has a timeout and `retries` extra attempts. A page that still fails, returns nothing or hangs is `not_tested` and adds a `page-not-tested` issue. It is never counted as a pass, and the gate fails on it unless `allowNotTested` is set. Page ids must be safe strings (no `..`), unique, at most 500 per run.

## Regression gate
`gate(actor, run, policy)`:
- fails if any issue at or above `failOn` (default `serious`) is not covered by an active waiver;
- fails if a page was not tested;
- with `ratchet: true` and `baselineFingerprints`, also fails if any issue is new compared with the baseline, whatever its impact.

The result lists blocking issues, new issues, waived fingerprints and expired waivers. The gate controls CI only; it is not a conformance statement.

## Human oversight, correction and appeal
A developer can request a waiver for an issue as a `false_positive` or `accepted_risk`, with a rationale of at least 15 characters and a limited number of days (default maximum 90). An `a11y_lead` who is not the requester approves or rejects it with a rationale. Approved waivers expire and then stop suppressing the issue; rejected waivers suppress nothing. This is the correction route for a wrong automatic finding.

## Roles
| Role | Can |
| --- | --- |
| `ci` | run suites, evaluate the gate |
| `developer` | request waivers |
| `a11y_lead` | decide waivers, purge expired ones |
| `auditor` | export the audit history |

Denied calls are written to the audit chain.

## Data model
Report (schema `a11y-report/1`): `runId`, `rulesetVersion`, `at`, `pages[]` (id, status, attempts, issue count), `issues[]`, `summary` (counts by impact, not tested), `announcements`, `tabOrder`, `manualChecklist`, `limitations`, `advisory: true`. Waiver: `id`, `fingerprint`, `kind`, `rationale`, `days`, `requestedBy`, `decidedBy`, `status`, `expiresAt`.

## Threat model
- **Hostile page content.** HTML is parsed as text and never executed; scripts are skipped; sizes and node counts are capped; snippets are limited to 120 characters and email, phone and id-number patterns are redacted.
- **Gate bypass.** Waivers need a second person, a rationale and an expiry; fingerprints are tied to rule, page and element path; unreachable pages fail the gate.
- **Privilege misuse.** Role checks on every call; denials audited.
- **Tampering.** Hash-chained audit events with `verifyChain()`. The digest is a non-cryptographic checksum.
- **Resource abuse.** Page count, HTML size, parse nodes and load time are bounded.

## Retention and deletion
Reports are returned to the caller and not stored here; the CI system decides how long to keep them. Fingerprints and snippets contain no page text beyond element names and short attribute values. `purgeExpiredWaivers` removes rejected and expired waivers. The audit chain stores ids and codes only.

## Accessibility of the output
The reports are plain text and Markdown. The announcement list is intended to be read aloud by a reviewer. Issue reports avoid colour-only meaning.

## Evaluation and limits
Tests cover each rule with a passing and a failing fixture, hostile markup, a size cap, retries and timeouts, gate thresholds, ratcheting and waiver expiry, and a 100-page run. They do not measure agreement with a full tool such as axe-core on real pages. Known limits: inline styles only for contrast, simplified accessible-name rules, no shadow DOM or script-rendered content, and a heuristic script check for translations.

## Operational runbook
1. Render each citizen workflow (including each supported language) to HTML in CI and call `runSuite` with the bundles.
2. Start with the gate at `failOn: 'serious'`, record a baseline and turn `ratchet` on.
3. Triage by impact; use waivers only with a lead's approval and a short expiry.
4. A rise in `not_tested` means a render problem, not an accessibility pass; fix the fetch first.
5. Rollback: stop calling the module or relax `failOn`; it holds no state that needs undoing.

## Not covered here
A CI workflow and page renderer, real keyboard and screen-reader automation, zoom and reflow checks, translation quality review, a stored report history, and a UI for waivers. The module is a core that these can call.
