# Civic learning games (NSoC'26 level-2 and level-3 game issues)

## What it is
Practice games at `/learn/games` (index) and `/learn/games/<slug>` (one game). Each game is a short run of rounds built on invented people and invented offices. They teach the habit of checking the rules for your own service and State. They are not government applications and send nothing anywhere.

Code: `src/services/civicLearningGameService.js` (validation, scoring, shuffling), `src/pages/CivicLearningGamePage.jsx` (the page), and one data file per game in `src/data/civicGames/`. Tests: `npx vitest run src/services/civicLearningGameService.test.js src/pages/CivicLearningGamePage.test.jsx`.

## Round types
| Type | Player does | Non-mouse way |
| --- | --- | --- |
| `choose` | reads a situation and picks one option | radio buttons |
| `match` | puts each item in a category | one labelled dropdown per item; dragging onto a category box also works |
| `order` | puts steps in order | Move up / Move down buttons |

Feedback is read out by screen readers (`role="status"`), focus moves to the round heading on each new round, and nothing needs images, audio or a large download.

## Rules every game must meet (checked by `validatePack`, run on every pack in CI)
- Invented people and cases; a "fictional" line, and a "Practice only" note on screen.
- A jurisdiction line, and at least one source on an official `gov.in` or `nic.in` https site with a last-verified date (`YYYY-MM-DD`). The page shows both.
- No claim that a paper or rule applies everywhere ("universally accepted", "always required" and similar are refused).
- At least 5 rounds, with at least one `match` or `order` round, and a "why it matters" line on every round.
- Order rounds carry an `orderNote` saying the order can differ by State or office.
- Plain text only (no angle brackets). The player never types anything, and nothing is stored or counted: progress lives in page state.

## Adding a game
Add `src/data/civicGames/<slug>.js` with a default export in the same shape as `document-detective.js`. The page and the tests find it by themselves (`import.meta.glob`), and the shared test file validates it.

## Source checks
Sources were opened on the date shown. Some government sites do not answer from outside India, so only links that answered on the day are used. Re-check them when you update a game and change the date.

## Other practice tools on the same registry
All learning tools are served under `/learn` (index at `/learn`). Each tool adds one file in `src/learn/routes/` listing its paths, so `src/App.jsx` needs only the single `/learn/*` route.

Each tool arrives in its own pull request. A path below is live only once the pull request for that tool has been merged; until then `/learn` lists only the tools that are present.

| Tool | Path | Code |
| --- | --- | --- |
| Games | `/learn/games` | this document |
| Rights guides | `/learn/rights-guides` | `docs/rights-guides.md` |
| Case timeline | `/learn/case-timeline` | `docs/case-timeline.md` |
| Form-filling practice | `/learn/form-practice` | `src/services/civicFormPracticeService.js`, data in `src/data/civicForms/` |
| Adventure map | `/learn/adventure-map` | `src/services/civicAdventureService.js`, data in `src/data/civicAdventure/` |

The form practice sandbox asks the player to copy an invented persona's details into a pretend form, with feedback per field, a review step, and a pretend submit that sends nothing. The adventure map unlocks chapters by prerequisite and keeps only the list of finished chapter ids in the browser; there are no rewards.
