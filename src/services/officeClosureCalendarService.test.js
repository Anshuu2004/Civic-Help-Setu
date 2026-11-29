import { describe, it, expect, beforeEach } from 'vitest';
import {
  CLOSURE_LABEL_MAX,
  CLOSURE_STORAGE_KEY,
  addUserClosure,
  checkDate,
  closuresForYear,
  loadUserClosures,
  nationalHolidaysForYear,
  removeUserClosure,
} from './officeClosureCalendarService.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
};

describe('officeClosureCalendarService', () => {
  let storage;
  beforeEach(() => {
    storage = memoryStorage();
  });

  it('builds in only the three fixed national holidays', () => {
    expect(nationalHolidaysForYear(2027).map((h) => h.date)).toEqual(['2027-01-26', '2027-08-15', '2027-10-02']);
    expect(nationalHolidaysForYear(Number.NaN)).toEqual([]);
  });

  it('never reports a date without an entry as open', () => {
    expect(checkDate('2027-08-15').status).toBe('closed');
    expect(checkDate('2027-03-10').status).toBe('not-known');
    expect(checkDate('2027-02-30').ok).toBe(false);
  });

  it('saves, lists and removes a citizen closure, labelled as their own', () => {
    const added = addUserClosure({ date: '2027-03-10', label: 'Local election' }, storage);
    expect(added.ok).toBe(true);
    const { closures } = loadUserClosures(storage);
    expect(closures[0].origin).toBe('user');
    expect(checkDate('2027-03-10', closures).status).toBe('closed');
    expect(closuresForYear(2027, closures)).toHaveLength(4);
    expect(closuresForYear(2028, closures)).toHaveLength(3);
    expect(removeUserClosure(closures[0].id, storage).closures).toEqual([]);
  });

  it('rejects bad dates, blank labels and duplicates, and strips markup', () => {
    expect(addUserClosure({ date: 'tomorrow', label: 'x' }, storage).ok).toBe(false);
    expect(addUserClosure({ date: '2027-03-10', label: '  ' }, storage).ok).toBe(false);
    addUserClosure({ date: '2027-03-10', label: '<b>Strike</b>' }, storage);
    expect(loadUserClosures(storage).closures[0].label).toBe('Strike');
    expect(addUserClosure({ date: '2027-03-10', label: 'strike' }, storage).ok).toBe(false);
    addUserClosure({ date: '2027-03-11', label: 'a'.repeat(200) }, storage);
    expect(loadUserClosures(storage).closures[1].label).toHaveLength(CLOSURE_LABEL_MAX);
  });

  it('reports unreadable or unwritable storage instead of losing data', () => {
    storage.setItem(CLOSURE_STORAGE_KEY, '{broken');
    expect(loadUserClosures(storage).ok).toBe(false);
    expect(addUserClosure({ date: '2027-03-10', label: 'x' }, storage).ok).toBe(false);
    expect(storage.getItem(CLOSURE_STORAGE_KEY)).toBe('{broken');
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(addUserClosure({ date: '2027-03-10', label: 'x' }, full).ok).toBe(false);
  });
});
