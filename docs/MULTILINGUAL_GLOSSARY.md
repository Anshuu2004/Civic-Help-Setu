# Multilingual plain-language civic glossary

Route: `/glossary` (and global Civic Dictionary modal via the header toggle)

## What it does

- Search curated civic terms and acronyms by name, abbreviation, acronym full form, definition, or close spelling.
- Filter by functional category (`Identity & KYC`, `Property & Land`, `Certificates & Records`, `Finance & Banking`, `Welfare & Subsidies`, `Legal & Procedures`) and verification status (`Verified only`, `Needs verification`).
- Read concise explanations in English, Hindi, Bengali, or Tamil alongside illustrative examples and links to relevant service guidance (`/services/:id`).
- Displays full forms for acronyms, official source/review metadata (`Source`, `Last verified`, `Reviewed by`), and flags terms needing verification.
- Clearly states that glossary explanations and examples are **informational only and not legal advice**.

## Keyboard support

- Press `/` outside text inputs to jump to the glossary search box.
- Press `Escape` inside the search box to clear an active query while keeping focus on the input.
- Use `Tab`, `Enter`/`Space`, and `ArrowLeft`/`ArrowRight`/`Home`/`End` across category filter buttons.
- From any unmatched search state, press `Show all words` to reset all filters and return focus to search.

## Maintainer content workflow

Maintainers can add or update glossary entries through the project's existing content workflows:

1. **Admin Dashboard (`Glossary & Terms` tab, gated by `glossary.write`)**:
   - Add new entries or edit existing entries via `GlossaryContentPanel` (`saveMaintainerGlossaryEntry`), attaching category, acronym full forms, examples, service guidance links, official `https://` source metadata, review date, and verification status (`verified` or `needs-verification`).
   - Review pending contributor suggestions submitted into `civic_glossary_suggestions` (`approveGlossarySuggestion` / `dismissGlossarySuggestion`), promoting approved items with explicit verification status and audit logging.
2. **Curated repository data (`src/data/civicGlossary.js` + `src/data/civicGlossaryExamples.js`)**:
   - Add curated entries with `category`, `acronymFullForms`, `relatedServiceIds`, `reviewedSource: { name, url, reviewDate, reviewedBy }`, `verificationStatus`, and matching `en`/`hi` examples in `src/data/civicGlossaryExamples.js`.

## Privacy and operation

Public browsing on `/glossary` stores no personal data and makes no network calls. Maintainer-published glossary entries are stored under `civicbridge_custom_glossary_v1` in browser `localStorage` and retained across citizen "Clear my data" actions (see `DATA_RETENTION.md`).
