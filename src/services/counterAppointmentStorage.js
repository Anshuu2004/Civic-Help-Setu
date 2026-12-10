/**
 * src/services/counterAppointmentStorage.js
 *
 * Browser-side storage for counter appointment booking (#2844).
 * Unreadable saved data is reported instead of being silently overwritten.
 */

import { createSampleCounterState, migrateCounterState } from './counterAppointmentService.js';

export const COUNTER_STORAGE_KEY = 'civicbridge_counter_appointments_v1';
export const HOLDER_STORAGE_KEY = 'civicbridge_counter_holder_v1';

let memoryFallback = null;
let memoryHolder = null;

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked by browser privacy settings.
  }
  return null;
}

/** Returns { ok, state, error }. A corrupt saved value yields ok=false with sample data to show. */
export function loadCounterState() {
  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(COUNTER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed?.counters)) throw new Error('Saved data has an unexpected shape.');
        return { ok: true, state: migrateCounterState(parsed), error: '' };
      }
    } catch {
      return {
        ok: false,
        state: createSampleCounterState(),
        error: 'Saved appointments could not be read. Showing sample counters; your saved data was not changed.',
      };
    }
  }
  if (memoryFallback) return { ok: true, state: migrateCounterState(memoryFallback), error: '' };
  return { ok: true, state: createSampleCounterState(), error: '' };
}

/** Returns { ok, error }. The in-memory copy is kept even when the browser refuses to store. */
export function saveCounterState(state) {
  const migrated = migrateCounterState(state);
  memoryFallback = migrated;
  const storage = getStorage();
  if (!storage) return { ok: true, error: '' };
  try {
    storage.setItem(COUNTER_STORAGE_KEY, JSON.stringify(migrated));
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: 'Changes are kept for this visit only because the browser blocked saving.' };
  }
}

/** An opaque random id for guests so appointments need no name or phone number. */
export function getDeviceHolderId() {
  const storage = getStorage();
  try {
    const saved = storage?.getItem(HOLDER_STORAGE_KEY);
    if (saved) return saved;
  } catch {
    // Fall through to a new id.
  }
  if (memoryHolder) return memoryHolder;
  const id = `device-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  memoryHolder = id;
  try {
    storage?.setItem(HOLDER_STORAGE_KEY, id);
  } catch {
    // Keep the in-memory id.
  }
  return id;
}

export function resetCounterState() {
  memoryFallback = null;
  memoryHolder = null;
  const storage = getStorage();
  try {
    storage?.removeItem(COUNTER_STORAGE_KEY);
    storage?.removeItem(HOLDER_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}
