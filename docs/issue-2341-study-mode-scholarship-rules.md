# Scholarship rules for distance, open, online and part-time study (#2341)

## What it is
A pure, dependency-free service that records which scholarship schemes include, exclude or conditionally cover each study mode (regular, distance, open, online, part-time) and decides whether a rule may be shown as a fact. It holds **no scheme facts**. Rules are data entered by an editor with an official source and approved by a second person.

Code: `src/services/issue2341StudyModeRulesService.js`. Tests: `src/services/issue2341StudyModeRulesService.test.js` (run `npx vitest run src/services/issue2341StudyModeRulesService.test.js`).

## Current content
None. The scheme records in `src/data/scholarshipDirectoryData.js` do not state any rule about distance, open, online or part-time study, so every scheme shows **not stated / not verified** for every mode. Nothing was inferred from course lists or from other modes. Real rules should be added only from official notices (for example gov.in or nic.in guideline pages), each with source URL, publication date and last-verified date.

## Rule record
`id`, `schemeId` (a directory scheme id), `mode`, `treatment` (`includes`, `excludes`, `conditional`), `condition` (required for `conditional`), `academicYear`, `sourceUrl`, `publishedOn`, `lastVerifiedOn`, `reviewStatus`, `version`, `history`. Dates are `YYYY-MM-DD` in India Standard Time.

## When a rule may be shown as a fact
`evaluateRule` returns one status: `invalid` (missing, non-https or non-official source on gov.in, nic.in, ac.in or edu.in; bad, future or out-of-order dates; unknown mode or treatment; conditional without condition text), `unverified` (not approved), `stale` (last verified over 180 days ago, adjustable), otherwise `current`. Only `current` is a fact.

`resolveMode` then gives one answer per scheme and mode: the treatment with its source, or `not_stated`, `unverified`, `stale`, `invalid`, `other_year_only` (a rule for another academic year is not carried over) or `conflict` (current rules disagree, so no answer is given). A student in two modes gets two separate answers.

## Privacy
`indicativeCheck` accepts only `studyMode`, `schemeId` and `academicYear`. Any other field is refused and nothing is stored or sent. Its output is marked indicative, not an eligibility decision, with no promise of approval.

## Review workflow
`approveRule` needs a different reviewer from the proposer and a note, keeps a per-rule history, bumps the version and does not change the input list. `printableChecklist` prints sources only for current facts.

## Not done
No UI, so no accessibility, low-bandwidth or screen-reader work. No multilingual text. No research content: no real rules were added, and amounts, dates and helpdesk contacts are not covered. No source-freshness or official-notice change alerts; the alert engine is a separate change (#2356). No persistence.
