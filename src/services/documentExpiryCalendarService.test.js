import { describe, it, expect, beforeEach } from 'vitest';
import {
  EXPIRY_STORAGE_KEY,
  addExpiryDocument,
  buildExpiryCalendar,
  buildExpiryIcs,
  describeDocument,
  loadExpiryDocuments,
  removeExpiryDocument,
} from './documentExpiryCalendarService.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
};

const licence = { id: 'doc-1', name: 'Driving licence', expiryDate: '2027-03-01', leadDays: [30, 7] };

describe('documentExpiryCalendarService', () => {
  let storage;
  beforeEach(() => {
    storage = memoryStorage();
  });

  it('stores the chosen reminders and removes a document', () => {
    const added = addExpiryDocument(
      { name: 'Passport', expiryDate: '2027-06-10', leadDays: ['7', 180, 7, 999] },
      storage
    );
    expect(added.ok).toBe(true);
    expect(loadExpiryDocuments(storage).documents[0].leadDays).toEqual([180, 7]);
    expect(removeExpiryDocument(added.documents[0].id, storage).documents).toEqual([]);
  });

  it('rejects missing details and document numbers', () => {
    const base = { name: 'Passport', expiryDate: '2027-06-10', leadDays: [7] };
    expect(addExpiryDocument({ ...base, name: ' ' }, storage).ok).toBe(false);
    expect(addExpiryDocument({ ...base, expiryDate: '2027-02-30' }, storage).ok).toBe(false);
    expect(addExpiryDocument({ ...base, leadDays: [] }, storage).ok).toBe(false);
    expect(addExpiryDocument({ ...base, name: 'Aadhaar 1234 5678 9012' }, storage).ok).toBe(false);
    expect(loadExpiryDocuments(storage).documents).toEqual([]);
  });

  it('marks a document due only once its widest reminder has started', () => {
    expect(describeDocument(licence, '2027-01-29').state).toBe('later');
    expect(describeDocument(licence, '2027-01-30').state).toBe('due');
    expect(describeDocument(licence, '2027-03-01')).toMatchObject({ daysLeft: 0, state: 'due' });
    expect(describeDocument(licence, '2027-03-02').state).toBe('expired');
  });

  it('groups by month, soonest first', () => {
    const other = { ...licence, id: 'doc-2', name: 'Permit', expiryDate: '2026-12-15' };
    const calendar = buildExpiryCalendar([licence, other], '2026-11-29');
    expect(calendar.map((m) => m.month)).toEqual(['2026-12', '2027-03']);
  });

  it('exports an all-day event with one alarm per reminder', () => {
    const ics = buildExpiryIcs([{ ...licence, name: 'Licence, two; wheeler' }]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270301');
    expect(ics).toContain('DTEND;VALUE=DATE:20270302');
    expect(ics).toContain('SUMMARY:Licence\\, two\\; wheeler expires');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).toContain('TRIGGER:-P30D');
  });

  it('does not overwrite data it cannot read', () => {
    storage.setItem(EXPIRY_STORAGE_KEY, '{broken');
    expect(addExpiryDocument({ name: 'x', expiryDate: '2027-01-01', leadDays: [7] }, storage).ok).toBe(false);
    expect(storage.getItem(EXPIRY_STORAGE_KEY)).toBe('{broken');
  });
});
