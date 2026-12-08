/**
 * Keys that work on the service directory (/services) today. Every entry points at code that
 * already exists, so the help never promises a key the page does not handle:
 * - search box: handleSearchKeyDown in src/components/services/FilterToolbar.jsx
 * - compare and RTI builder dialogs: src/hooks/useModalKeyboard.js (ServiceComparisonModal, RtiBuilderModal)
 * - voice panel: handleKeyDown and the transcript input in src/components/common/VoiceSearchPanel.jsx
 * - "moving around": native buttons, links, checkboxes and selects, handled by the browser
 *
 * `keys` is a list of alternatives, each a list of keys pressed together:
 * [['Enter'], ['Space']] reads "Enter or Space", [['Shift', 'Tab']] reads "Shift + Tab".
 * `shortcut: true` marks the ? key, which the person can turn off.
 */
export const DIRECTORY_KEYBOARD_GROUPS = [
  {
    id: 'moving',
    title: 'Moving around the directory',
    note: 'Standard browser keys. They work on the category buttons, filters, service cards and Compare boxes.',
    controls: [
      { keys: [['Tab']], action: 'Go to the next button, filter, link or box' },
      { keys: [['Shift', 'Tab']], action: 'Go back to the previous one' },
      { keys: [['Enter']], action: 'Open the focused service guide card' },
      {
        keys: [['Enter'], ['Space']],
        action: 'Press the focused button, such as a category, quick filter, Mode, Difficulty, fee or speed option',
      },
      { keys: [['Space']], action: 'Tick or untick the focused Compare box' },
      {
        keys: [['Up Arrow'], ['Down Arrow']],
        action: 'Change the choice in a focused dropdown (Department, State, District, Sort). Some browsers open the list first.',
      },
    ],
  },
  {
    id: 'search',
    title: 'Search box',
    note: 'Results update as you type. Suggestions show after you type 2 or more characters.',
    controls: [
      { keys: [['Down Arrow']], action: 'Open the suggestions and move to the next one' },
      { keys: [['Up Arrow']], action: 'Move to the previous suggestion' },
      { keys: [['Enter']], action: 'Search for the highlighted suggestion' },
      { keys: [['Escape']], action: 'Close the suggestions and keep what you typed' },
    ],
  },
  {
    id: 'dialogs',
    title: 'Compare services and RTI request builder dialogs',
    controls: [
      { keys: [['Escape']], action: 'Close the dialog and go back to where you were' },
      { keys: [['Tab'], ['Shift', 'Tab']], action: 'Move between its controls. Focus stays inside the dialog while it is open.' },
    ],
  },
  {
    id: 'voice',
    title: 'Voice search panel',
    controls: [
      { keys: [['Escape']], action: 'Stop listening, or close the panel when it is not listening' },
      { keys: [['Enter']], action: 'In the transcript box, use the text as your search' },
    ],
  },
  {
    id: 'help',
    title: 'This help',
    controls: [
      { keys: [['?']], action: 'Open this help when you are not typing in a field', shortcut: true },
      { keys: [['Escape']], action: 'Close this help' },
    ],
  },
];
