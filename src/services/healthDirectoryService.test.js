import { describe, it, expect } from 'vitest';
import { availabilityOf, buildDirectory, correctionDraft, search, validateService } from './healthDirectoryService.js';

const now = Date.parse('2026-12-02T12:00:00Z');
const service = {
  id: 's1',
  name: 'Ward 4 health centre',
  type: 'primary',
  location: 'Ward 4, Example Town',
  hours: 'Monday to Saturday, 9 to 5',
  contact: 'Front desk',
  sourceUrl: 'https://health.example.gov.in/ward4',
  checkedOn: '2026-12-01',
};
const note = { note: 'Walk-in open', reportedAt: '2026-12-02T08:00:00Z', validUntil: '2026-12-02T18:00:00Z' };

describe('validateService', () => {
  it('accepts a complete record', () => {
    expect(validateService(service, now).ok).toBe(true);
  });

  it('lists everything missing', () => {
    expect(validateService({}, now).errors).toHaveLength(8);
  });

  it.each([
    { sourceUrl: 'https://health.example.org/' },
    { checkedOn: '2026-12-03' },
    { checkedOn: '2026-02-30' },
    { type: 'private' },
  ])('rejects %o', (change) => {
    expect(validateService({ ...service, ...change }, now).ok).toBe(false);
  });
});

describe('availabilityOf', () => {
  it('shows a note inside its window', () => {
    expect(availabilityOf(note, now).status).toBe('reported');
  });

  it('expires at the end time', () => {
    expect(availabilityOf(note, Date.parse(note.validUntil))).toEqual({ status: 'unknown', reason: 'expired' });
  });

  it.each([
    { reportedAt: '2026-12-02T13:00:00Z' },
    { reportedAt: '2026-12-02T08:00' },
    { validUntil: '2026-12-09T08:00:00Z' },
    { note: ' ' },
  ])('treats %o as unknown', (change) => {
    expect(availabilityOf({ ...note, ...change }, now)).toEqual({ status: 'unknown', reason: 'invalid' });
  });

  it('is unknown without a note', () => {
    expect(availabilityOf(undefined, now).reason).toBe('none');
  });
});

describe('buildDirectory', () => {
  it('withholds conflicting records with one identifier', () => {
    const other = { ...service, hours: 'Closed Saturday' };
    expect(buildDirectory([service, other], now)).toEqual({ listed: [], hidden: 2 });
  });

  it('asks for a recheck after 180 days', () => {
    const on = (day) => buildDirectory([{ ...service, checkedOn: '2026-06-01' }], Date.parse(day)).listed[0];
    expect(on('2026-11-28T00:00:00Z').needsRecheck).toBe(false);
    expect(on('2026-11-29T00:00:00Z').needsRecheck).toBe(true);
  });

  it('filters by type and place', () => {
    const { listed } = buildDirectory([service], now);
    expect(search(listed, { type: 'primary', place: 'example' })).toHaveLength(1);
    expect(search(listed, { type: 'mental' })).toHaveLength(0);
  });
});

describe('correctionDraft', () => {
  it('drafts a correction without changing the record', () => {
    const record = { ...service };
    const draft = correctionDraft(record, { field: 'hours', correct: 'Opens at 10' });
    expect(draft.text).toContain('not yet reviewed');
    expect(record).toEqual(service);
  });

  it('rejects unknown fields and missing input', () => {
    expect(correctionDraft(undefined, { field: 'name' }).errors).toHaveLength(3);
  });
});
