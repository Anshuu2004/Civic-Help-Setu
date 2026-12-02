import { getCurrentActor } from './accessControl';

// Persistence + save-state handling for checklists (used by Checklist.jsx).
//
// Everything lives under one localStorage key, keyed by checklist id (for the
// Track page that is the application reference ID):
//   { [id]: { checked: string[], rev: number, updatedAt: string } }
// `checked` holds the item labels that are ticked. `rev` is bumped on every
// successful write so a second tab holding an older copy can be detected
// instead of silently overwritten. Application records themselves
// (civicbridge_applications) are not touched.

export const CHECKLIST_STORAGE_KEY = 'civicbridge_checklists';
export const SERVICE_CHECKLIST_PREFIX = 'service_';

const MAX_LABEL_LENGTH = 300;
const PROHIBITED_VALUE_PATTERNS = [
  /eyJ[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.?[A-Za-z0-9\-_.+/=]*/i, // JWT
  /\b\d{4}\s?\d{4}\s?\d{4}\b/, // 12-digit Aadhaar-like ID numbers
  /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----/i,
  /data:application\/(?:pdf|octet-stream);base64,[A-Za-z0-9+/=]{32,}/i,
];

const isSafeChecklistLabel = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LABEL_LENGTH) return false;
  return !PROHIBITED_VALUE_PATTERNS.some((pattern) => pattern.test(trimmed));
};

const getDefaultStorageInfo = () => {
  try {
    const storage = globalThis.localStorage ?? null;
    return { storage, accessThrew: false };
  } catch {
    return { storage: null, accessThrew: true };
  }
};

const getDefaultStorage = () => getDefaultStorageInfo().storage;

const isBrowserContext = () => typeof window !== 'undefined';

const readMapWithStatus = (storage, { explicitStorage = false, accessThrew = false } = {}) => {
  if (!storage) {
    const unavailable = explicitStorage || accessThrew || isBrowserContext();
    return { map: {}, storageStatus: unavailable ? 'unavailable' : 'ok' };
  }
  let raw;
  try {
    raw = storage.getItem(CHECKLIST_STORAGE_KEY);
  } catch {
    return { map: {}, storageStatus: 'unavailable' };
  }
  if (!raw) return { map: {}, storageStatus: 'ok' };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { map: {}, storageStatus: 'malformed' };
    }
    return { map: parsed, storageStatus: 'ok' };
  } catch {
    return { map: {}, storageStatus: 'malformed' };
  }
};

const readMap = (storage) => readMapWithStatus(storage).map;

const cleanLabels = (value) =>
  Array.isArray(value)
    ? [...new Set(value.filter(isSafeChecklistLabel))]
    : [];

const ownerOf = (entry) => entry?.ownerUserId || entry?.userId || null;

const belongsToAnotherAccount = (entry) => {
  const owner = ownerOf(entry);
  return Boolean(owner) && owner !== (getCurrentActor()?.id || null);
};

const isMalformedEntry = (entry) => {
  if (entry === undefined) return false;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
  if (entry.checked !== undefined && !Array.isArray(entry.checked)) return true;
  if (entry.rev !== undefined && (!Number.isInteger(entry.rev) || entry.rev < 0)) return true;
  return false;
};

// False when the saved progress for `id` was written by a different account.
export const canAccessChecklist = (id, storage = getDefaultStorage()) =>
  !id || !storage || !belongsToAnotherAccount(readMap(storage)[id]);

const UNSET_STORAGE = Symbol('unset-storage');

export const inspectChecklist = (
  id,
  storageInput = UNSET_STORAGE,
  { hasExplicitStorage = storageInput !== UNSET_STORAGE } = {}
) => {
  const defaultInfo = hasExplicitStorage ? { storage: storageInput, accessThrew: false } : getDefaultStorageInfo();
  const storage = hasExplicitStorage ? storageInput : defaultInfo.storage;
  if (!id) {
    return {
      checked: [],
      rev: 0,
      updatedAt: null,
      hasSavedEntry: false,
      storageStatus: 'ok',
    };
  }
  const { map, storageStatus } = readMapWithStatus(storage, {
    explicitStorage: hasExplicitStorage,
    accessThrew: defaultInfo.accessThrew,
  });
  if (storageStatus !== 'ok') {
    return {
      checked: [],
      rev: 0,
      updatedAt: null,
      hasSavedEntry: false,
      storageStatus,
    };
  }
  const entry = map[id];
  if (isMalformedEntry(entry)) {
    return {
      checked: [],
      rev: 0,
      updatedAt: null,
      hasSavedEntry: false,
      storageStatus: 'malformed',
    };
  }
  if (belongsToAnotherAccount(entry)) {
    return {
      checked: [],
      rev: 0,
      updatedAt: null,
      hasSavedEntry: false,
      storageStatus: 'ok',
    };
  }
  const checked = cleanLabels(entry?.checked);
  const rev = Number.isInteger(entry?.rev) && entry.rev >= 0 ? entry.rev : 0;
  const updatedAt = typeof entry?.updatedAt === 'string' ? entry.updatedAt : null;
  return {
    checked,
    rev,
    updatedAt,
    hasSavedEntry: Boolean(entry) && (rev > 0 || checked.length > 0),
    storageStatus: 'ok',
  };
};

export const readChecklist = (id, storage = getDefaultStorage()) => {
  if (!id || !storage) return { checked: [], rev: 0 };
  const entry = readMap(storage)[id];
  if (isMalformedEntry(entry) || belongsToAnotherAccount(entry)) return { checked: [], rev: 0 };
  const rev = Number.isInteger(entry?.rev) && entry.rev >= 0 ? entry.rev : 0;
  return { checked: cleanLabels(entry?.checked), rev };
};

// Returns { ok: true, state } on success, { ok: false, reason: 'conflict',
// state: latest } when another tab saved since `expectedRev`, or
// { ok: false, reason: 'error' } when storage is unavailable or rejects it.
export const writeChecklist = (
  id,
  checked,
  expectedRev,
  storage = getDefaultStorage()
) => {
  if (!id || !storage) return { ok: false, reason: 'error' };
  try {
    const { map, storageStatus } = readMapWithStatus(storage, { explicitStorage: true });
    if (storageStatus === 'unavailable') {
      return { ok: false, reason: 'error' };
    }
    const actorId = getCurrentActor()?.id || null;
    const existing = map[id];
    const existingOwner = ownerOf(existing);
    if (belongsToAnotherAccount(existing)) {
      return { ok: false, reason: 'forbidden' };
    }
    const current = readChecklist(id, storage);
    if (current.rev !== expectedRev) {
      return { ok: false, reason: 'conflict', state: current };
    }
    const updatedAt = new Date().toISOString();
    const state = { checked: cleanLabels(checked), rev: current.rev + 1 };
    map[id] = {
      ...state,
      ...(existingOwner ? { ownerUserId: existingOwner } : !existing && actorId ? { ownerUserId: actorId } : {}),
      updatedAt,
    };
    storage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(map));
    return { ok: true, state: { ...state, updatedAt } };
  } catch {
    return { ok: false, reason: 'error' };
  }
};

/**
 * Deletes a stored checklist entry completely from local storage (#728).
 */
export const deleteChecklist = (id, storage = getDefaultStorage()) => {
  if (!id || !storage) return false;
  try {
    const { map, storageStatus } = readMapWithStatus(storage, { explicitStorage: true });
    if (storageStatus === 'unavailable') return false;
    const actorId = getCurrentActor()?.id || null;
    const existing = map[id];
    const existingOwner = ownerOf(existing);
    if (existingOwner && existingOwner !== actorId) {
      return false;
    }
    if (Object.prototype.hasOwnProperty.call(map, id)) {
      delete map[id];
      storage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(map));
    } else if (storageStatus === 'malformed') {
      storage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify({}));
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Clears unreadable/malformed checklist storage safely.
 */
export const clearCorruptedChecklists = (storage = getDefaultStorage()) => {
  if (!storage) return false;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(CHECKLIST_STORAGE_KEY);
    } else {
      storage.setItem(CHECKLIST_STORAGE_KEY, '{}');
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Lists locally saved civic service application checklists for the active actor (or anonymous).
 * Stores only item completion labels and timestamps; never identity docs or form values.
 */
export const listSavedServiceChecklists = (storage = getDefaultStorage()) => {
  const { map, storageStatus } = readMapWithStatus(storage);
  if (storageStatus !== 'ok') return [];
  const entries = [];
  for (const [checklistId, entry] of Object.entries(map)) {
    if (!checklistId.startsWith(SERVICE_CHECKLIST_PREFIX)) continue;
    if (isMalformedEntry(entry) || belongsToAnotherAccount(entry)) continue;
    const checked = cleanLabels(entry?.checked);
    if (checked.length === 0) continue;
    const serviceId = checklistId.slice(SERVICE_CHECKLIST_PREFIX.length);
    if (!serviceId) continue;
    entries.push({
      checklistId,
      serviceId,
      checked,
      checkedCount: checked.length,
      updatedAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : null,
    });
  }
  return entries.sort((a, b) => {
    const timeA = a.updatedAt ? Date.parse(a.updatedAt) : 0;
    const timeB = b.updatedAt ? Date.parse(b.updatedAt) : 0;
    return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
  });
};

/**
 * Clears all service application checklists owned by the active actor (or anonymous).
 */
export const clearAllServiceChecklists = (storage = getDefaultStorage()) => {
  if (!storage) return false;
  try {
    const { map, storageStatus } = readMapWithStatus(storage, { explicitStorage: true });
    if (storageStatus === 'unavailable') return false;
    if (storageStatus === 'malformed') {
      return clearCorruptedChecklists(storage);
    }
    let changed = false;
    for (const [checklistId, entry] of Object.entries(map)) {
      if (!checklistId.startsWith(SERVICE_CHECKLIST_PREFIX)) continue;
      if (belongsToAnotherAccount(entry)) continue;
      delete map[checklistId];
      changed = true;
    }
    if (changed) {
      storage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(map));
    }
    return true;
  } catch {
    return false;
  }
};

const sameLabels = (a, b) =>
  a.length === b.length && a.every((label) => b.includes(label));

/**
 * Small state machine around a checklist.
 * status: idle | saving | saved | error | conflict | updated | forbidden
 *    (forbidden: saved by another account; none of it is shown and new ticks
 *    stay in memory)
 *  - toggles are applied to the UI immediately and written together on the
 *    next scheduled tick, so rapid clicks collapse into one write and the
 *    final status always describes the final state;
 *  - error keeps the user's ticks on screen and `retry()` / `saveNow()` writes them again;
 *  - conflict (another tab saved first) blocks further toggles until the
 *    user picks `reloadLatest()` or `overwrite()`.
 * With no `id` the list is in-memory only and never reports a save state.
 */
export const createChecklistSession = (options = {}) => {
  const {
    id,
    items = [],
    schedule = (fn) => setTimeout(fn, 0),
  } = options;
  const hasExplicitStorage = Object.prototype.hasOwnProperty.call(options, 'storage');
  const storage = hasExplicitStorage ? options.storage : getDefaultStorage();

  const valid = new Set(items);
  const persisted = Boolean(id);
  const listeners = new Set();

  const initial = persisted
    ? inspectChecklist(id, storage, { hasExplicitStorage })
    : { checked: [], rev: 0, updatedAt: null, hasSavedEntry: false, storageStatus: 'ok' };

  let desired = initial.checked.filter((l) => valid.has(l));
  let rev = initial.rev;
  let updatedAt = initial.updatedAt;
  let hasSavedEntry = initial.hasSavedEntry;
  let resumedFromStorage = desired.length > 0;
  let storageIssue = persisted && initial.storageStatus !== 'ok' ? initial.storageStatus : null;
  let latest = null;
  let scheduled = false;
  let snapshot;
  let meta;

  const publish = (status) => {
    snapshot = { checked: [...desired], status };
    meta = {
      rev,
      updatedAt,
      hasSavedEntry,
      resumedFromStorage,
      storageIssue,
    };
    listeners.forEach((fn) => fn());
  };
  publish(persisted && !canAccessChecklist(id, storage) ? 'forbidden' : 'idle');

  const commitWrite = () => {
    const result = writeChecklist(id, desired, rev, storage);
    if (result.ok) {
      rev = result.state.rev;
      updatedAt = result.state.updatedAt || new Date().toISOString();
      hasSavedEntry = true;
      storageIssue = null;
      publish('saved');
    } else if (result.reason === 'conflict') {
      latest = result.state;
      publish('conflict');
    } else {
      if (result.reason === 'error' && !storage) {
        storageIssue = 'unavailable';
      }
      publish(result.reason === 'forbidden' ? 'forbidden' : 'error');
    }
  };

  const flush = () => {
    scheduled = false;
    if (snapshot.status !== 'saving') return;
    commitWrite();
  };

  const requestSave = () => {
    publish('saving');
    if (!scheduled) {
      scheduled = true;
      schedule(flush);
    }
  };

  const adopt = (state, status) => {
    rev = state.rev;
    desired = state.checked.filter((l) => valid.has(l));
    updatedAt = state.updatedAt ?? updatedAt;
    hasSavedEntry = Boolean(state.hasSavedEntry ?? (rev > 0 || desired.length > 0));
    latest = null;
    publish(status);
  };

  return {
    getState: () => snapshot,
    getMeta: () => meta,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    toggle: (label) => {
      if (!valid.has(label) || snapshot.status === 'conflict') return;
      desired = desired.includes(label)
        ? desired.filter((l) => l !== label)
        : [...desired, label];
      if (snapshot.status === 'forbidden') publish('forbidden');
      else if (persisted) requestSave();
      else publish('idle');
    },
    saveNow: () => {
      if (!persisted || snapshot.status === 'conflict' || snapshot.status === 'forbidden') {
        return;
      }
      scheduled = false;
      commitWrite();
    },
    resume: () => {
      if (!persisted) return;
      if (!canAccessChecklist(id, storage)) {
        publish('forbidden');
        return;
      }
      const stored = inspectChecklist(id, storage, { hasExplicitStorage });
      if (stored.storageStatus !== 'ok') {
        storageIssue = stored.storageStatus;
        publish(stored.storageStatus === 'unavailable' ? 'error' : 'idle');
        return;
      }
      storageIssue = null;
      updatedAt = stored.updatedAt;
      hasSavedEntry = stored.hasSavedEntry;
      resumedFromStorage = stored.checked.filter((l) => valid.has(l)).length > 0;
      adopt(stored, resumedFromStorage ? 'updated' : 'idle');
    },
    retry: () => {
      if (persisted && snapshot.status === 'error') requestSave();
    },
    reloadLatest: () => {
      if (snapshot.status === 'conflict') adopt(latest, 'updated');
    },
    overwrite: () => {
      if (snapshot.status !== 'conflict') return;
      rev = latest.rev;
      latest = null;
      requestSave();
    },
    deleteChecklistData: () => {
      desired = [];
      latest = null;
      if (persisted && !deleteChecklist(id, storage)) {
        // Nothing was removed: say why instead of reporting a clean list.
        publish(canAccessChecklist(id, storage) ? 'error' : 'forbidden');
        return;
      }
      // The entry is gone, so the next save starts a new one.
      rev = 0;
      updatedAt = null;
      hasSavedEntry = false;
      resumedFromStorage = false;
      storageIssue = null;
      publish('idle');
    },
    clearCorruptedData: () => {
      if (!persisted) return;
      desired = [];
      latest = null;
      if (!clearCorruptedChecklists(storage)) {
        storageIssue = 'unavailable';
        publish('error');
        return;
      }
      rev = 0;
      updatedAt = null;
      hasSavedEntry = false;
      resumedFromStorage = false;
      storageIssue = null;
      publish('idle');
    },
    // Called when another tab changed storage. Only adopts the newer copy
    // when there is nothing unsaved here; otherwise the next save reports it.
    refresh: () => {
      if (!persisted || !['idle', 'saved', 'updated'].includes(snapshot.status)) {
        return;
      }
      const stored = inspectChecklist(id, storage, { hasExplicitStorage });
      if (stored.storageStatus !== 'ok') {
        storageIssue = stored.storageStatus;
        publish(snapshot.status);
        return;
      }
      storageIssue = null;
      if (stored.rev !== rev && !sameLabels(stored.checked, desired)) {
        updatedAt = stored.updatedAt;
        hasSavedEntry = stored.hasSavedEntry;
        resumedFromStorage = stored.checked.filter((l) => valid.has(l)).length > 0;
        adopt(stored, 'updated');
      } else {
        rev = stored.rev;
        updatedAt = stored.updatedAt;
        hasSavedEntry = stored.hasSavedEntry;
      }
    },
  };
};
