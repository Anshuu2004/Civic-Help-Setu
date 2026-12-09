/**
 * src/services/officeServiceHoursStorage.js
 *
 * Browser-side storage for the office service hours calendar (#2843).
 * Reads fall back to synthetic sample records; unreadable saved data is reported
 * instead of being silently overwritten.
 */

import {
  createSampleOfficeHoursState,
  migrateOfficeHoursState,
} from './officeServiceHoursService.js';

export const OFFICE_HOURS_STORAGE_KEY = 'civicbridge_office_service_hours_v1';

let memoryFallback = null;

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked by browser privacy settings.
  }
  return null;
}

/** Returns { ok, state, error }. A corrupt saved value yields ok=false with sample data to show. */
export function loadOfficeHoursState() {
  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(OFFICE_HOURS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const state = migrateOfficeHoursState(parsed);
        if (!Array.isArray(parsed?.offices)) throw new Error('Saved data has an unexpected shape.');
        return { ok: true, state, error: '' };
      }
    } catch {
      return {
        ok: false,
        state: createSampleOfficeHoursState(),
        error: 'Saved office hours could not be read. Showing sample records; your saved data was not changed.',
      };
    }
  }
  if (memoryFallback) return { ok: true, state: migrateOfficeHoursState(memoryFallback), error: '' };
  return { ok: true, state: createSampleOfficeHoursState(), error: '' };
}

/** Returns { ok, error }. The in-memory copy is kept even when the browser refuses to store. */
export function saveOfficeHoursState(state) {
  const migrated = migrateOfficeHoursState(state);
  memoryFallback = migrated;
  const storage = getStorage();
  if (!storage) return { ok: true, error: '' };
  try {
    storage.setItem(OFFICE_HOURS_STORAGE_KEY, JSON.stringify(migrated));
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: 'Changes are kept for this visit only because the browser blocked saving.' };
  }
}

export function resetOfficeHoursState() {
  memoryFallback = null;
  const storage = getStorage();
  try {
    storage?.removeItem(OFFICE_HOURS_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}
