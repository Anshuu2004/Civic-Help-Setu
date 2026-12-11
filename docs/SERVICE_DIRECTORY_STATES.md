# Service directory empty, loading and error states (#1965)

Builds on #1945, which added `DirectoryStatePanel` and `DirectoryEmptyState` to the public directory
at `/services`. This page describes the states and the recovery paths.

## The states

| State | When | What the person sees | Actions |
| --- | --- | --- | --- |
| Results | at least one guide matches | the guide cards | – |
| Empty: search | no guide matches the search text | "No Search Results Found" (or "No Matching Services Found" with filters), tips, and a note that zero results does not mean the service does not exist | Clear search; Reset all filters when filters are active |
| Empty: filters | filters, without search text, leave nothing | "No Services Match Selected Filters", tips, the same note | Reset filters |
| Empty: catalogue | the directory has no guides at all | "No Civic Services Available" | – |
| Loading | an asynchronous source is being read | "Loading Civic Service Directory" (`aria-busy`) | – |
| Error | reading the directory failed | "Service Directory Data Temporarily Unavailable": a data-loading problem, not proof that no service exists; next steps | Retry Loading Directory; Reset Filters when filters are active |

All of them sit inside one region, "Service directory results", so a screen reader can jump to it.
The empty states are polite status messages and the error state is an alert.

## Recovery

- **Retry** reads the directory again (`loadDirectoryServices` in
  `src/services/directoryLoadService.js`), with no automatic or repeated retries.
- **Success:** the cards come back, the page announces "Loaded N civic services." and focus moves to
  the results region, because the Retry button that had focus no longer exists. Before #1965 focus
  fell back to the top of the page.
- **Failure again:** the error state stays and focus stays on Retry. Each failed retry is announced
  with its number ("retry 2"), so a screen reader does not go silent when the same text would repeat.
- **Reset filters / Clear search** in an empty state clear the address-bar filters, and the page
  announces "All directory filters reset."

## Error text and data handling

The page never shows the text of the exception. A message such as "Unexpected token < in JSON" means
nothing to a resident and can contain details from data saved in the browser. The error state uses
the fixed wording of `DirectoryStatePanel`, and the error goes to `logDiagnostic`
(`src/utils/diagnostics.js`), which passes on only safe fields and today sends nothing out of the
browser. Nothing new is stored.

## Configuration

None. The directory is the built-in guides plus the guides an admin saved in this browser
(`getAllServices` in `src/services/serviceCatalog.js`).

## Limitations

- The catalogue is read synchronously from bundled data and `localStorage`, so the loading state does
  not appear on `/services` today. It is ready for an asynchronous source.
- `getAllServices` already recovers from damaged saved guides by falling back to the built-in ones, so
  the error state appears only for an unexpected failure.
- The empty state cannot tell whether a service exists elsewhere; it says so and suggests checking
  the local civic office. The error state points to official state and national portals.

## Tests

```bash
npx vitest run src/services/directoryLoadService.test.js src/pages/ServicesDirectoryStates.test.jsx \
  src/components/services/DirectoryStatePanel.test.jsx src/components/services/DirectoryEmptyState.test.jsx
```
