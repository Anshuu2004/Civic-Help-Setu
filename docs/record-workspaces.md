# Record workspaces (NSoC'26 level-3 issues)

## What it is
Workspaces at `/learn/workspaces` (list) and `/learn/workspaces/<slug>` (one workspace). Each one helps a person keep their own copies of one kind of civic paperwork in order (bills, notices, schedules, receipts, letters) and prepare a neutral packet for the office that decides. A workspace can have:

- record types with typed fields (text, reference, date, number, money, choice, yes/no), and for each field the states a document can show: a value, not known, left blank, not applicable or unreadable;
- an `analyse()` function that works out the arithmetic and points to check, always with the calculation shown;
- optional multiple-choice questions with a `route()` that names which route may apply and says when that is not settled;
- steps with who to approach, each citing an official source; document checklists; a glossary;
- optional photo evidence, cleaned of hidden details before it can be downloaded;
- a packet (copy, `.txt` download or print) with the chronology, records, calculations, evidence list, checklist, steps and sources.

Code: `src/services/recordWorkspaceService.js` (validation, parsing, storage, chronology, comparison, packet), `src/services/recordWorkspaceEvidence.js` (photo cleaning), `src/pages/RecordWorkspacePage.jsx`, `src/learn/routes/record-workspaces.js`, and one data file per workspace in `src/data/recordWorkspaces/`. Each workspace has its own notes in `docs/record-workspaces/<slug>.md`.

Tests: `npx vitest run src/services/recordWorkspace src/pages/RecordWorkspacePage.test.jsx src/data/recordWorkspaceTests`.

## Privacy by design
- Nothing is sent anywhere. There is no account, upload or network call.
- Saving is off by default. A workspace with `persistence: 'device'` offers a checkbox that keeps entries in this browser's `localStorage`; unticking it, or "Erase everything on this page", deletes the saved copy. A workspace with `persistence: 'none'` never saves, and can offer a quick exit that erases the page and leaves.
- Photos are never saved. They are cleaned in memory (EXIF and GPS, XMP, IPTC, comments, thumbnails, PNG text chunks and data after the image are removed), and the packet lists only their names, sizes and SHA-256 checksums. PDFs are refused, because their hidden content cannot be cleaned reliably in the browser.
- Text fields refuse Aadhaar numbers (12 digits passing the Verhoeff check), PAN, phone numbers, e-mail addresses and IFSC codes. Fields marked `private` stay on the page and are left out of the packet.

## Rules every workspace must meet (checked by `validateWorkspace` for every definition)
- The not-advice text, a `reviewNote` saying a qualified person has not reviewed it, and a jurisdiction line are on screen.
- At least two official sources on `gov.in` or `nic.in` over https, each with a last-checked date that is not in the future and a line on what it covers. Every step cites at least one of them.
- No accusing words (guilty, fraud, illegal, violation and the like) and no promised outcomes ("you will get", "guaranteed") anywhere in the definition or in the findings it produces for its example.
- Every question has an "unsure" option, and answering "unsure" to all of them gives an uncertain result.
- An invented `example` that loads without errors and gives at least one finding.

## Adding a workspace
Add `src/data/recordWorkspaces/<slug>.js` in the same shape as an existing one, with `slug` equal to the file name. `analyse(records, ctx)` gets `ctx.val`, `ctx.stateOf`, `ctx.findType` and `ctx.today` (the person's local date, used for deadlines, expiry and freshness); an example can set `today` so its findings do not change over time. Add a test file `src/data/recordWorkspaceTests/<slug>.test.jsx` for its calculations. The list, the route and `allWorkspaces.test.js` find it by themselves.

## Not covered, and needs a person
Review by a qualified person, State-by-State rules and forms, translation, reading values out of PDFs or photos, and testing with disabled users are not part of this data-driven design. Each workspace says so in its `reviewNote` and jurisdiction line.
