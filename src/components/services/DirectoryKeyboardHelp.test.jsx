// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import DirectoryKeyboardHelp from './DirectoryKeyboardHelp';
import FilterToolbar from './FilterToolbar';
import { DIRECTORY_KEYBOARD_GROUPS } from '../../data/serviceDirectoryKeyboardControls';
import { HELP_PREFS_KEY } from '../../services/directoryKeyboardHelpService';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;

const mount = (ui) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(ui));
};
const unmount = () => {
  act(() => root.unmount());
  host.remove();
  root = null;
};
const pressKey = (target, key, extra = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
  });
// useModalKeyboard moves focus after a short timer.
const flushFocus = () => act(() => vi.advanceTimersByTime(60));
const dialog = () => document.querySelector('[role="dialog"]');
const trigger = () => host.querySelector('.kbd-help-trigger');

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  if (root) unmount();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('DirectoryKeyboardHelp', () => {
  it('opens from the button as a labelled modal dialog listing the documented keys', () => {
    mount(<DirectoryKeyboardHelp />);
    expect(dialog()).toBeNull();
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');

    act(() => trigger().click());
    flushFocus();
    const box = dialog();
    expect(box.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(box.getAttribute('aria-labelledby')).textContent).toBe(
      'Keyboard help for the service directory'
    );
    const headings = [...box.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual(DIRECTORY_KEYBOARD_GROUPS.map((g) => g.title));
    expect(box.textContent).toContain('Search for the highlighted suggestion');
    expect(box.contains(document.activeElement)).toBe(true);
  });

  it('opens with ? outside text fields but not while typing or with modifiers', () => {
    mount(
      <>
        <input aria-label="Search public services" />
        <DirectoryKeyboardHelp />
      </>
    );
    const input = host.querySelector('input');
    input.focus();
    pressKey(input, '?', { shiftKey: true });
    expect(dialog()).toBeNull();

    pressKey(document.body, '?', { ctrlKey: true });
    pressKey(document.body, '?', { altKey: true });
    expect(dialog()).toBeNull();

    pressKey(document.body, '?', { shiftKey: true });
    expect(dialog()).not.toBeNull();
  });

  it('closes with Escape, returns focus to the button and can be reopened', () => {
    mount(<DirectoryKeyboardHelp />);
    trigger().focus();
    act(() => trigger().click());
    flushFocus();
    pressKey(document.activeElement, 'Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());

    act(() => trigger().click());
    flushFocus();
    act(() => [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Close').click());
    expect(dialog()).toBeNull();
    pressKey(document.body, '?');
    expect(dialog()).not.toBeNull();
  });

  it('leaves ? alone while another dialog is open', () => {
    mount(
      <>
        <div role="dialog" aria-modal="true" aria-label="Compare services" />
        <DirectoryKeyboardHelp />
      </>
    );
    pressKey(document.body, '?');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('lets the person turn the ? key off, remembers it, and turn it back on', () => {
    mount(<DirectoryKeyboardHelp />);
    act(() => trigger().click());
    flushFocus();
    const box = dialog();
    act(() => box.querySelector('input[type="checkbox"]').click());
    expect(localStorage.getItem(HELP_PREFS_KEY)).toBe('{"shortcutEnabled":false}');
    expect(box.querySelector('[role="status"]').textContent).toContain('The ? key is off');
    expect(box.textContent).toContain('Turned off. Use the Keyboard help button');

    pressKey(document.activeElement, 'Escape');
    pressKey(document.body, '?');
    expect(dialog()).toBeNull();
    expect(trigger().querySelector('kbd')).toBeNull();

    // A fresh visit keeps the choice, and the button still opens the help.
    unmount();
    mount(<DirectoryKeyboardHelp />);
    pressKey(document.body, '?');
    expect(dialog()).toBeNull();
    act(() => trigger().click());
    flushFocus();
    const checkbox = dialog().querySelector('input[type="checkbox"]');
    expect(checkbox.checked).toBe(false);
    act(() => checkbox.click());
    expect(localStorage.getItem(HELP_PREFS_KEY)).toBeNull();
  });

  it('still works for the visit when the browser refuses to save', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    mount(<DirectoryKeyboardHelp />);
    act(() => trigger().click());
    flushFocus();
    act(() => dialog().querySelector('input[type="checkbox"]').click());
    expect(dialog().querySelector('[role="status"]').textContent).toContain('did not save');
    pressKey(document.activeElement, 'Escape');
    pressKey(document.body, '?');
    expect(dialog()).toBeNull();
  });

  it('skips broken rows and falls back to the default when the stored value is junk', () => {
    localStorage.setItem(HELP_PREFS_KEY, 'not json');
    mount(
      <DirectoryKeyboardHelp
        groups={[
          { id: 'ok', title: 'Valid group', controls: [{ keys: [['Tab']], action: 'Next item' }, { action: 'No keys' }] },
          { id: 'bad', title: 'Broken group', controls: 'nope' },
        ]}
      />
    );
    pressKey(document.body, '?');
    const box = dialog();
    expect(box.textContent).toContain('Next item');
    expect(box.textContent).not.toContain('No keys');
    expect(box.textContent).not.toContain('Broken group');
  });
});

// The help must only list keys that really work. These presses run against the real FilterToolbar,
// so changing its key handling without updating the list fails here.
describe('documented search box keys match FilterToolbar', () => {
  const searchGroup = DIRECTORY_KEYBOARD_GROUPS.find((g) => g.id === 'search');

  it('lists exactly the keys FilterToolbar handles', () => {
    expect(searchGroup.controls.map((c) => c.keys.map((combo) => combo.join('+')).join(' or '))).toEqual([
      'Down Arrow',
      'Up Arrow',
      'Enter',
      'Escape',
    ]);
  });

  it('behaves as documented', () => {
    const onSearchChange = vi.fn();
    mount(
      <FilterToolbar
        searchQuery="aa"
        onSearchChange={onSearchChange}
        searchSuggestions={[
          { label: 'Aadhaar update', kind: 'Service' },
          { label: 'Aadhaar card', kind: 'Document' },
        ]}
        selectedMode="All"
        onModeChange={() => {}}
        selectedDifficulty="All"
        onDifficultyChange={() => {}}
        sortBy="relevance"
        onSortChange={() => {}}
        totalResults={2}
        onResetFilters={() => {}}
        hasActiveFilters
      />
    );
    const input = host.querySelector('input[role="combobox"]');
    input.focus();
    const active = () => input.getAttribute('aria-activedescendant');

    pressKey(input, 'ArrowDown');
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    expect(active()).toBe('service-suggestion-0');
    pressKey(input, 'ArrowDown');
    expect(active()).toBe('service-suggestion-1');
    pressKey(input, 'ArrowUp');
    expect(active()).toBe('service-suggestion-0');

    pressKey(input, 'Escape');
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(onSearchChange).not.toHaveBeenCalled();

    pressKey(input, 'ArrowDown');
    pressKey(input, 'Enter');
    expect(onSearchChange).toHaveBeenCalledWith('Aadhaar update');
  });
});
