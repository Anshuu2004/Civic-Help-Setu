# Civic glossary search

The `/glossary` page searches the curated `CIVIC_GLOSSARY` bundled with the application. Search accepts up to 80 characters and matches terms, abbreviations, definitions, context, and available Indic-script names. When ordinary matching finds nothing, typo tolerance checks only curated term names and abbreviations; it never generates definitions. Short acronyms require exact spelling to avoid misleading matches.

## User behavior

Users can search in any supported language view (English, Hindi, Bengali, or Tamil). Missing translations and examples fall back to English and are labeled. Empty results offer a way to show all entries again. Search errors can be retried. Search terms remain in page memory only; the glossary search does not store personal data or require sign-in.

## Editorial data and sources

Edit `src/data/civicGlossary.js` for official term records and `src/data/civicGlossaryExamples.js` for illustrative examples. Keep user suggestions separate from published entries; a suggestion is not an official fact. Each published rule should include a direct authoritative `reviewedSource` URL and ISO `reviewDate` (`YYYY-MM-DD`). If a source or review date is missing, the interface marks it unknown/unverified. Examples explain usage and must not be presented as legal wording. Verify the underlying jurisdiction and current official material before publishing a rule.

## Configuration and operations

No API, credentials, search index, or database migration is needed: the search operates against the existing bundled data and existing app route. `GLOSSARY_QUERY_MAX_LENGTH` is the single query length limit used by the interface and fuzzy-search helper. Deployment updates glossary content with the normal application build/release. If the data is moved to a remote service in the future, retain the same 80-character validation server-side and expose loading, empty, error, and retry states without persisting user queries by default.
