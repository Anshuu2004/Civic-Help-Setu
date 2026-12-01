# Keyboard help for the service directory (#1976)

Route: `/services`. A **Keyboard help** button sits with the other tools under the page heading. It
opens a dialog that lists the keys the directory supports today. The button is always there, so the
help can be reopened at any time.

## What it lists

The list is `src/data/serviceDirectoryKeyboardControls.js`. Every row matches code that exists:

| Group | Where the behaviour lives |
|---|---|
| Moving around the directory | Native buttons, links, checkboxes and dropdowns (browser behaviour) |
| Search box | `handleSearchKeyDown` in `src/components/services/FilterToolbar.jsx` |
| Compare services and RTI request builder dialogs | `src/hooks/useModalKeyboard.js`, used by `ServiceComparisonModal` and `RtiBuilderModal` |
| Voice search panel | `handleKeyDown` and the transcript input in `src/components/common/VoiceSearchPanel.jsx` |
| This help | `src/components/services/DirectoryKeyboardHelp.jsx` |

`DirectoryKeyboardHelp.test.jsx` presses the documented search box keys on the real `FilterToolbar`,
so changing that key handling without updating the list fails the test. When you add, change or
remove a key in the directory, update the list in the same pull request.

Left out on purpose:

- The grievance router dialog does not close with Escape or keep focus inside today, so the help
  does not say it does.
- The site-wide skip shortcuts in `SkipToContent` are not specific to this page.

## The ? key

- Opens the help only when focus is not in a text field, dropdown or editable area, no Ctrl, Alt or
  Meta (Cmd) key is held, no other dialog is open and no other handler has already used the key.
- No Ctrl, Alt or Meta combination is taken, so browser and screen reader shortcuts keep working.
  Screen readers in browse mode normally handle keys before the page sees them.
- Single-character shortcuts must be possible to turn off (WCAG 2.1.4). The dialog has an
  "Open this help with the ? key" checkbox. The button keeps working either way.

## Data handling and permissions

- Public page, no sign-in or role needed. Nothing is sent to a server.
- The only stored value is `civicbridge_directory_keyboard_help_v1` in localStorage, holding
  `{"shortcutEnabled":false}`. It is written only when the person turns the ? key off, and removed
  when they turn it back on. No personal data or search text is stored.
- A missing, broken or unreadable value falls back to the default (? key on). If the browser
  refuses to save, the dialog says so and the choice lasts until the person leaves the page.
- Like the other display preferences it is kept by "Clear my data" (see `docs/DATA_RETENTION.md`).
  Clearing the site data in the browser removes it.

## Limitations

- On keyboard layouts where ? needs AltGr, browsers on Windows report Ctrl and Alt as held, so the
  key is ignored there. The button still works.
- The list is written by hand. Only the search box keys are checked against the component by a
  test; the other rows need a manual check when those components change.
