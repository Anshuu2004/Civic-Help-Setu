// Logic for the service directory keyboard help (#1976): which controls to show, when the ? key
// may open the help, and the one preference it keeps. No React here so it can be unit tested.

export const HELP_PREFS_KEY = 'civicbridge_directory_keyboard_help_v1';
export const DEFAULT_HELP_PREFS = Object.freeze({ shortcutEnabled: true });
export const HELP_SHORTCUT_KEY = '?';

// Input types where typing ? does not insert text, so the shortcut may still fire.
const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
const TEXT_ROLES = new Set(['textbox', 'searchbox', 'combobox']);

const getStorage = () => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * Drops malformed entries so a bad edit to the controls list hides that row instead of breaking
 * the dialog. A group with no valid control left is dropped too.
 */
export function getControlGroups(groups) {
  if (!Array.isArray(groups)) return [];
  return groups
    .filter((group) => group && isNonEmptyString(group.id) && isNonEmptyString(group.title))
    .map((group) => ({
      ...group,
      controls: (Array.isArray(group.controls) ? group.controls : []).filter(
        (control) =>
          control &&
          isNonEmptyString(control.action) &&
          Array.isArray(control.keys) &&
          control.keys.length > 0 &&
          control.keys.every((combo) => Array.isArray(combo) && combo.length > 0 && combo.every(isNonEmptyString))
      ),
    }))
    .filter((group) => group.controls.length > 0);
}

/** Only an explicit `false` turns the shortcut off; anything else falls back to the default. */
export function sanitizeHelpPrefs(raw) {
  const off = Boolean(raw) && typeof raw === 'object' && raw.shortcutEnabled === false;
  return { shortcutEnabled: !off };
}

export function loadHelpPrefs(storage = getStorage()) {
  try {
    const raw = storage?.getItem(HELP_PREFS_KEY);
    return sanitizeHelpPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_HELP_PREFS };
  }
}

/**
 * Stores the choice only when it differs from the default: turning the shortcut back on removes
 * the key. Returns false when the browser would not save it, so the page can say so.
 */
export function saveHelpPrefs(prefs, storage = getStorage()) {
  if (!storage) return false;
  const clean = sanitizeHelpPrefs(prefs);
  try {
    if (clean.shortcutEnabled) storage.removeItem(HELP_PREFS_KEY);
    else storage.setItem(HELP_PREFS_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** True when a key press on this element would type text or pick an option. */
export function isTypingTarget(element) {
  if (!element || typeof element !== 'object') return false;
  if (element.isContentEditable) return true;
  if (typeof element.closest === 'function' && element.closest('[contenteditable]:not([contenteditable="false"])')) {
    return true;
  }
  const tag = typeof element.tagName === 'string' ? element.tagName.toLowerCase() : '';
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') return !NON_TEXT_INPUT_TYPES.has(String(element.type || 'text').toLowerCase());
  const role = typeof element.getAttribute === 'function' ? element.getAttribute('role') : null;
  return TEXT_ROLES.has(role);
}

/**
 * Whether a keydown should open the help. It never reacts to Ctrl, Alt or Meta, so browser and
 * screen reader shortcuts stay with their owners, and it leaves the key alone while the person is
 * typing, while another dialog is open or when another handler already used it.
 */
export function shouldOpenHelp(event, { enabled = true, otherDialogOpen = false } = {}) {
  if (!enabled || !event || otherDialogOpen) return false;
  if (event.key !== HELP_SHORTCUT_KEY) return false;
  if (event.ctrlKey || event.altKey || event.metaKey) return false;
  if (event.defaultPrevented || event.isComposing || event.repeat) return false;
  return !isTypingTarget(event.target);
}
