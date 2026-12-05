# Scholarship rules for distance, open, online and part-time study (#2341)

## What it is
A pure, dependency-free service that records which scholarship schemes include, exclude or conditionally cover each study mode (regular, distance, open, online, part-time) and decides whether a rule may be shown as a fact. It holds **no scheme facts**. Rules are data entered by an editor with an official source and approved by a second person.

Code: `src/services/issue2341StudyModeRulesService.js`. Tests: `src/services/issue2341StudyModeRulesService.test.js` (run `npx vitest run src/services/issue2341StudyModeRulesService.test.js`).

## Current content
`src/data/studyModeScholarshipRulesData.js` holds 40 researched records: 10 scheme guidelines times the four non-regular modes (distance, open, online, part-time). Each record carries the official source URL, document title, clause locator, a short quotation, academic year, publication date (with how it was established), and a last-verified date of 2026-12-05.

| Scheme (document, period) | Distance | Open | Online | Part-time |
|---|---|---|---|---|
| Post-Matric SC (MoSJE guideline, Mar 2021, 2020-21 to 2025-26), paras 5.6 and 7.1 Note 2 | conditional | not stated | conditional | not stated |
| Post-Matric OBC/EBC/DNT (PM YASASVI part B, 2021-22 to 2025-26), 5(ix) and 7.1 | conditional | not stated | conditional | not stated |
| Post-Matric ST (MoTA, from 01-04-2022), para 3.2 | not stated | not stated | not stated | not stated |
| Merit-cum-Means Minorities (2017-18 to 2019-20 guideline only) | not stated | not stated | not stated | not stated |
| INSPIRE SHE (post-offer guidelines; FAQ Q.2/Q.3) | not stated | not stated | not stated | not stated |
| Karnataka BCWD fee reimbursement, para 2.2 (no date on page) | excludes | excludes | not stated | not stated |
| PM-USP CSSS FAQ 2025-26, Q.1 | excludes | not stated | not stated | not stated |
| UGC National PG Scholarship (2021), para 5 | excludes | excludes | not stated | excludes |
| UGC PG Single Girl Child 2018-19, section 4 | excludes | not stated | not stated | not stated |
| AICTE Pragati Degree 2020-21, section 2.0 | not stated | not stated | not stated | not stated |

"not stated" means the document was read and has no clause naming that mode. It is not "included" and not "excluded". Where a clause says "regular" or "full-time" without naming a mode, only the named modes are recorded.

Publication dates: where a document prints no day, `publishedOnBasis` says whether the date is a printed month or year, a date in the official file name, or the PDF metadata stamp. The Karnataka page prints no date at all, so its date is `null` and the rule stays invalid.

Review: every record is `pending`. The researcher is the proposer, and `approveRule` needs a different reviewer, so the service reports these as "awaiting review" and never as facts until a maintainer approves them after checking the clauses.

Not covered: Saksham, the minority post-matric scheme, the current Merit-cum-Means guidelines, the central Post-Matric SC guideline on socialjustice.gov.in (the record uses a state-hosted copy), and state schemes other than the Karnataka fee page.

## Rule record
`id`, `schemeId` (a directory scheme id), `mode`, `treatment` (`includes`, `excludes`, `conditional`, `not_stated`), `condition` (required for `conditional`), `academicYear` (`2025-26`, `2021-22 to 2025-26` or `2022-23 onwards`), `clause`, `quote`, `publishedOnBasis`, `sourceUrl`, `publishedOn`, `lastVerifiedOn`, `reviewStatus`, `version`, `history`. Dates are `YYYY-MM-DD` in India Standard Time.

## When a rule may be shown as a fact
`evaluateRule` returns one status: `invalid` (missing, non-https or non-official source on gov.in, nic.in, ac.in or edu.in; bad, future or out-of-order dates; unknown mode or treatment; conditional without condition text), `unverified` (not approved), `stale` (last verified over 180 days ago, adjustable), otherwise `current`. Only `current` is a fact.

`resolveMode` then gives one answer per scheme and mode: the treatment with its source, or `not_stated`, `unverified`, `stale`, `invalid`, `other_year_only` (a rule for another academic year is not carried over) or `conflict` (current rules disagree, so no answer is given). A student in two modes gets two separate answers.

## Privacy
`indicativeCheck` accepts only `studyMode`, `schemeId` and `academicYear`. Any other field is refused and nothing is stored or sent. Its output is marked indicative, not an eligibility decision, with no promise of approval.

## Review workflow
`approveRule` needs a different reviewer from the proposer and a note, keeps a per-rule history, bumps the version and does not change the input list. `printableChecklist` prints sources only for current facts.

## Not done
No UI, so no accessibility, low-bandwidth or screen-reader work. No multilingual text. No research content: no real rules were added, and amounts, dates and helpdesk contacts are not covered. No source-freshness or official-notice change alerts; the alert engine is a separate change (#2356). No persistence.
