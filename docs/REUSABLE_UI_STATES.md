# Reusable Loading, Empty, Error, and Retry States (#1586)

## Architecture
- **Shared UI Components** (`src/components/common/AsyncStatePanel.jsx` & `AsyncStatePanel.css`):
  - `LoadingState`: accessible `role="status"` / `aria-busy="true"` loading panel.
  - `EmptyState`: clear empty guidance with optional `provenanceNote` and action button.
  - `ErrorState`: `role="alert"` / `aria-live="assertive"` error display with PII-sanitized message, bounded retry button (`retryCount` / `maxRetries`), and optional offline fallback slot.
  - `AsyncStateContainer`: declarative wrapper for `'loading' | 'empty' | 'error' | 'ready'`.
- **Retry & Error Sanitization Service** (`src/services/asyncRetryPolicyService.js`):
  - `sanitizeErrorMessage`: redacts Aadhaar numbers, PANs, emails, and Bearer tokens before display or logging.
  - `executeWithRetry`: bounded exponential-backoff retry helper (`maxRetries` capped at 5).

## Data Handling & Limitations
- Error messages are sanitized client-side so accidental PII or auth tokens in thrown exceptions are never rendered to the DOM.
- Existing workspace state components (such as `CaseCollaborationStates.jsx`) remain untouched for backward compatibility.

## Maintenance
- Prefer importing `AsyncStateContainer` / `ErrorState` from `src/components/common/AsyncStatePanel.jsx` in new workspaces to keep loading, empty, error, and retry semantics consistent across Civic Help Setu.
