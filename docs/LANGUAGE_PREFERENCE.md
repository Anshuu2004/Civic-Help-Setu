# Civic Service Language Preference Persistence (`#1968`)

## Behavior
- **Persisted Interface Language**: Selected interface language (`en`, `hi`, `bn`, `ta`) is stored locally under `civicbridge_lang` in `localStorage` via `saveLanguage` and restored on return via `loadLanguage`.
- **Visible Change & Reset Control**: `LanguageSwitcher` provides an accessible dropdown (`aria-expanded`, `Escape` key dismissal with focus return, `role="status"` `aria-live="polite"` announcements) and a visible **Reset to English (Default)** button whenever a non-default language is active.
- **Cross-Tab Synchronization**: `LanguageContext` listens for `storage` events on `civicbridge_lang` so changes or resets in one tab update open tabs.
- **Safe Fallback**: Unsupported, empty, or malformed values normalize to `SOURCE_LANGUAGE` (`en`). If `localStorage` is blocked or throws (`SecurityError`, `QuotaExceededError`), the selected language still applies in memory without crashing.

## Official Content & Privacy Rules
- **No Unverified Translation of Legal/Eligibility Text**: Only interface labels are translated. Official service descriptions, legal rules, and eligibility requirements remain in English (`UntranslatedBadge` + `FALLBACK_NOTE`) unless a verified translation source exists.
- **Privacy**: Language preference is stored strictly in local browser storage and is never appended to shareable URLs or transmitted to external servers.

## Limitations
- Clearing browser site data resets the saved language to English (`en`).
- In private/incognito sessions where `localStorage` is restricted, language selection persists only for the current session in memory.
