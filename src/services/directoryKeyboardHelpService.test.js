// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { DIRECTORY_KEYBOARD_GROUPS } from '../data/serviceDirectoryKeyboardControls';
import {
  HELP_PREFS_KEY,
  getControlGroups,
  isTypingTarget,
  loadHelpPrefs,
  sanitizeHelpPrefs,
  saveHelpPrefs,
  shouldOpenHelp,
} from './directoryKeyboardHelpService';

const memoryStorage = (initial = {}, { failWrites = false, failReads = false } = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => {
      if (failReads) throw new Error('SecurityError');
      return data.has(k) ? data.get(k) : null;
    },
    setItem: (k, v) => {
      if (failWrites) throw new Error('QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k) => {
      if (failWrites) throw new Error('QuotaExceededError');
      data.delete(k);
    },
  };
};

const el = (html) => {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.append(wrap);
  return wrap.firstElementChild;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('getControlGroups', () => {
  it('keeps every entry of the real controls list', () => {
    const groups = getControlGroups(DIRECTORY_KEYBOARD_GROUPS);
    expect(groups.map((g) => g.id)).toEqual(['moving', 'search', 'dialogs', 'voice', 'help']);
    const count = (list) => list.reduce((n, g) => n + g.controls.length, 0);
    expect(count(groups)).toBe(count(DIRECTORY_KEYBOARD_GROUPS));
  });

  it('drops malformed rows and groups instead of throwing', () => {
    const groups = getControlGroups([
      {
        id: 'ok',
        title: 'Fine',
        controls: [
          { keys: [['Enter']], action: 'Valid' },
          { keys: [['Enter']], action: '' },
          { keys: [], action: 'No keys' },
          { keys: [['Ctrl', 42]], action: 'Bad key' },
          { keys: 'Enter', action: 'Keys not a list' },
          null,
        ],
      },
      { id: 'empty', title: 'Nothing valid', controls: [{ action: 'No keys at all' }] },
      { title: 'No id', controls: [{ keys: [['Tab']], action: 'x' }] },
      null,
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].controls).toEqual([{ keys: [['Enter']], action: 'Valid' }]);
    expect(getControlGroups(undefined)).toEqual([]);
    expect(getControlGroups({ id: 'not-a-list' })).toEqual([]);
  });
});

describe('help preferences', () => {
  it('only an explicit false turns the shortcut off', () => {
    expect(sanitizeHelpPrefs({ shortcutEnabled: false })).toEqual({ shortcutEnabled: false });
    for (const raw of [null, undefined, 'false', 0, [], {}, { shortcutEnabled: 'false' }, { shortcutEnabled: true }]) {
      expect(sanitizeHelpPrefs(raw)).toEqual({ shortcutEnabled: true });
    }
  });

  it('loads the default when nothing, broken JSON or unreadable storage is there', () => {
    expect(loadHelpPrefs(memoryStorage())).toEqual({ shortcutEnabled: true });
    expect(loadHelpPrefs(memoryStorage({ [HELP_PREFS_KEY]: '{oops' }))).toEqual({ shortcutEnabled: true });
    expect(loadHelpPrefs(memoryStorage({}, { failReads: true }))).toEqual({ shortcutEnabled: true });
    expect(loadHelpPrefs(null)).toEqual({ shortcutEnabled: true });
  });

  it('round-trips the off setting and removes the key when turned back on', () => {
    const storage = memoryStorage();
    expect(saveHelpPrefs({ shortcutEnabled: false }, storage)).toBe(true);
    expect(storage.data.get(HELP_PREFS_KEY)).toBe('{"shortcutEnabled":false}');
    expect(loadHelpPrefs(storage)).toEqual({ shortcutEnabled: false });

    expect(saveHelpPrefs({ shortcutEnabled: true }, storage)).toBe(true);
    expect(storage.data.has(HELP_PREFS_KEY)).toBe(false);
  });

  it('stores nothing beyond the one flag', () => {
    const storage = memoryStorage();
    saveHelpPrefs({ shortcutEnabled: false, searchText: 'ration card' }, storage);
    expect(JSON.parse(storage.data.get(HELP_PREFS_KEY))).toEqual({ shortcutEnabled: false });
  });

  it('reports a failed save instead of throwing', () => {
    expect(saveHelpPrefs({ shortcutEnabled: false }, memoryStorage({}, { failWrites: true }))).toBe(false);
    expect(saveHelpPrefs({ shortcutEnabled: false }, null)).toBe(false);
  });
});

describe('isTypingTarget', () => {
  it('treats text fields, dropdowns and editable areas as typing', () => {
    const typing = ['<input type="search">', '<input>', '<textarea></textarea>', '<select></select>', '<div role="combobox"></div>'];
    for (const html of typing) expect(isTypingTarget(el(html))).toBe(true);
    expect(isTypingTarget(el('<div contenteditable="true"><b>x</b></div>').firstElementChild)).toBe(true);
  });

  it('lets buttons, links, checkboxes and the page itself through', () => {
    const other = ['<button>Go</button>', '<a href="/services/1">Guide</a>', '<input type="checkbox">', '<div contenteditable="false">x</div>'];
    for (const html of other) expect(isTypingTarget(el(html))).toBe(false);
    expect(isTypingTarget(document.body)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('shouldOpenHelp', () => {
  const press = (overrides = {}) => ({ key: '?', target: document.body, ...overrides });

  it('opens on a plain ? outside text fields', () => {
    expect(shouldOpenHelp(press({ shiftKey: true }))).toBe(true);
    expect(shouldOpenHelp(press({ target: el('<button>Compare</button>') }))).toBe(true);
  });

  it('ignores modifiers, other keys, typing, repeats and keys already used', () => {
    const blocked = [
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { key: '/' },
      { key: 'h' },
      { target: el('<input type="search">') },
      { isComposing: true },
      { repeat: true },
      { defaultPrevented: true },
    ];
    for (const overrides of blocked) expect(shouldOpenHelp(press(overrides))).toBe(false);
  });

  it('respects the off switch and other open dialogs', () => {
    expect(shouldOpenHelp(press(), { enabled: false })).toBe(false);
    expect(shouldOpenHelp(press(), { otherDialogOpen: true })).toBe(false);
    expect(shouldOpenHelp(null)).toBe(false);
  });
});
