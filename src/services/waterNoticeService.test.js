import { describe, it, expect } from 'vitest';
import { WATER_NOTICES } from '../data/waterNotices.js';
import { addNotice, buildBoard, forArea, validateNotice } from './waterNoticeService.js';

const now = Date.parse('2026-12-01T12:00:00+05:30');
const notice = {
  id: 'a',
  area: 'Ward 4',
  kind: 'outage',
  message: 'Supply will stop for repairs.',
  sourceName: 'Municipal water office',
  sourceUrl: 'https://water.example.gov.in/a',
  issuedAt: '2026-12-01T08:00:00+05:30',
  expiresAt: '2026-12-02T08:00:00+05:30',
};
const other = { ...notice, id: 'b', kind: 'restoration', sourceUrl: 'https://city.example.nic.in/b' };

describe('validateNotice', () => {
  it('accepts a complete notice and everything in the data file', () => {
    expect(validateNotice(notice, now).errors).toEqual([]);
    WATER_NOTICES.forEach((item) => expect(validateNotice(item, now).errors).toEqual([]));
  });

  it('reports each missing field', () => {
    expect(validateNotice({}, now).errors).toHaveLength(8);
  });

  it.each([
    { sourceUrl: 'http://water.example.gov.in/a' },
    { sourceUrl: 'https://water.gov.in.example.com/a' },
    { issuedAt: '2026-12-01T08:00' },
    { issuedAt: '2026-12-02T08:00:00+05:30' },
    { expiresAt: notice.issuedAt },
  ])('rejects %o', (change) => {
    expect(validateNotice({ ...notice, ...change }, now).ok).toBe(false);
  });
});

describe('buildBoard', () => {
  it('archives a notice from the moment it expires', () => {
    const expiry = Date.parse(notice.expiresAt);
    expect(buildBoard([notice], expiry - 1).current).toHaveLength(1);
    expect(buildBoard([notice], expiry).archived[0].archivedBecause).toBe('expired');
  });

  it('flags a current notice that is more than 48 hours old', () => {
    const long = { ...notice, expiresAt: '2026-12-10T00:00:00+05:30' };
    const issued = Date.parse(long.issuedAt);
    expect(buildBoard([long], issued + 48 * 3600000).current[0].stale).toBe(false);
    expect(buildBoard([long], issued + 48 * 3600000 + 1).current[0].stale).toBe(true);
  });

  it('keeps invalid records out of both lists', () => {
    const board = buildBoard([{ ...notice, area: '' }], now);
    expect([board.current.length, board.archived.length, board.rejected.length]).toEqual([0, 0, 1]);
  });

  it('reports sources that disagree about one area, and only those', () => {
    expect(buildBoard([notice, { ...other, area: ' ward  4 ' }], now).conflicts).toHaveLength(1);
    expect(buildBoard([notice, { ...other, area: 'Ward 5' }], now).conflicts).toEqual([]);
    expect(buildBoard([notice, { ...other, kind: 'outage' }], now).conflicts).toEqual([]);
    const quality = { ...notice, kind: 'quality' };
    expect(buildBoard([quality, { ...other, kind: 'quality', message: 'Boil water.' }], now).conflicts).toHaveLength(1);
  });

  it('searches by area', () => {
    expect(forArea([notice], 'WARD')).toHaveLength(1);
    expect(forArea([notice], 'ward 9')).toEqual([]);
  });
});

describe('addNotice', () => {
  const fix = { ...notice, id: 'fix', corrects: 'a', issuedAt: '2026-12-01T09:00:00+05:30', message: 'New time.' };

  it('archives the corrected notice and leaves the earlier list unchanged', () => {
    const first = [notice];
    const result = addNotice(first, fix, now);
    expect(first).toHaveLength(1);
    const board = buildBoard(result.notices, now);
    expect(board.current.map((n) => n.id)).toEqual(['fix']);
    expect(board.archived[0]).toMatchObject({ id: 'a', archivedBecause: 'corrected' });
  });

  it.each([
    notice,
    { ...fix, corrects: 'missing' },
    { ...fix, sourceUrl: other.sourceUrl },
    { ...fix, issuedAt: notice.issuedAt },
  ])('refuses a duplicate or a bad correction', (bad) => {
    expect(addNotice([notice], bad, now).ok).toBe(false);
  });
});
