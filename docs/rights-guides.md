# Constitutional rights guides (NSoC'26 level-3 issues #2957 to #2971)

## What it is
Guides at `/learn/rights-guides` (list) and `/learn/rights-guides/<slug>` (one guide). A guide asks a few multiple-choice questions and ends in a result that lists provisions that MAY be relevant, what is still unknown, steps with who to approach and what to have ready, safe evidence practices, an escalation order, and how sure the guide is. Some results carry a letter template with [BRACKETED] blanks to fill in on your own copy. The person can copy or download plain-text preparation notes made only of the options they chose.

Code: `src/services/rightsGuideService.js` (validation, walking, brief), `src/pages/RightsGuidePage.jsx`, one data file per guide in `src/data/rightsGuides/`. Tests: `npx vitest run src/services/rightsGuideService.test.js src/pages/RightsGuidePage.test.jsx`.

## Privacy by design
No question accepts typed text, so no account of events, name, address or identity document is ever collected, stored or sent. Ticks on the "have ready" list are not saved. The notes hold only the chosen options.

## Rules every guide must meet (checked by `validateGuide` for every guide)
- Emergency help first (`urgentNote`, pointing to 112) and the not-legal-advice text on screen before the first question.
- A `reviewNote` saying the legal content has not been reviewed by a qualified legal reviewer and needs that before anyone relies on it.
- Official `gov.in` or `nic.in` https sources with a last-verified date, and a jurisdiction line.
- Every question has an "unsure" option, every node is reachable and there are no loops.
- Every result names its uncertainty, gives limits and exceptions for each provision, lists what is unknown, and never states that a right was violated, promises an outcome, or gives a limitation period.
- Provisions are tagged `fundamental`, `constitutional`, `directive`, `statutory` or `policy`, so a Directive Principle or a policy benefit is never presented as an enforceable right.

## Not covered, and needs a person
Human legal review, live directories (DLSA, commissions, grievance officers), State-by-State rule versioning, translation, accounts, and testing with disabled users are not part of this data-driven design. Each guide says so in its `reviewNote`, and the case timeline (`/learn/case-timeline`, see `docs/case-timeline.md`) covers private chronologies.

## Adding a guide
Add `src/data/rightsGuides/<slug>.js` in the same shape as `rights-claim-navigator.js`. The page and the tests find it by themselves.
