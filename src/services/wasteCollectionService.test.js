import { describe, it, expect } from 'vitest';
import { buildBoard, forArea, mismatchReport, validateNotice } from './wasteCollectionService.js';

const now = Date.parse('2026-12-02T12:00:00Z');
const notice = {
  id: 'n1',
  area: 'Ward 4',
  kind: 'delayed',
  message: 'Collection will run a day late.',
  sourceName: 'Municipal office',
  sourceUrl: 'https://city.example.gov.in/notice/1',
  issuedAt: '2026-12-02T06:00:00Z',
  expiresAt: '2026-12-04T06:00:00Z',
};

describe('validateNotice', () => {
  it('accepts a complete notice', () => {
    expect(validateNotice(notice, now).ok).toBe(true);
  });

  it('lists everything missing', () => {
    expect(validateNotice({}, now).errors).toHaveLength(8);
  });

  it.each([
    { sourceUrl: 'https://city.example.com/notice' },
    { issuedAt: '2026-12-02T06:00' },
    { issuedAt: '2026-12-03T06:00:00Z' },
    { expiresAt: '2026-12-02T06:00:00Z' },
    { kind: 'unknown' },
  ])('rejects %o', (change) => {
    expect(validateNotice({ ...notice, ...change }, now).ok).toBe(false);
  });
});

describe('buildBoard', () => {
  it('expires a notice at its expiry time', () => {
    const board = buildBoard([notice], Date.parse(notice.expiresAt));
    expect(board.current).toHaveLength(0);
    expect(board.expired).toHaveLength(1);
  });

  it('flags a notice older than 72 hours that has not expired', () => {
    const old = { ...notice, issuedAt: '2026-11-28T06:00:00Z' };
    expect(buildBoard([old], now).current[0].stale).toBe(true);
    expect(buildBoard([notice], now).current[0].stale).toBe(false);
  });

  it('keeps invalid notices out of the board', () => {
    const board = buildBoard([{ ...notice, sourceName: '' }], now);
    expect(board.current).toHaveLength(0);
    expect(board.rejected).toHaveLength(1);
  });

  it('adds no alternative of its own', () => {
    expect(buildBoard([notice], now).current[0].alternative).toBe('');
  });

  it('reports disagreement for one area only', () => {
    const resumed = { ...notice, id: 'n2', area: ' ward  4 ', kind: 'resumed' };
    const elsewhere = { ...notice, id: 'n3', area: 'Ward 5', kind: 'cancelled' };
    expect(buildBoard([notice, resumed, elsewhere], now).conflicts).toEqual([
      { area: 'Ward 4', ids: ['n1', 'n2'] },
    ]);
  });

  it('reports two different alternatives as a conflict', () => {
    const a = { ...notice, alternative: 'Use the depot.' };
    const b = { ...notice, id: 'n2', alternative: 'Wait for Friday.' };
    expect(buildBoard([a, b], now).conflicts).toHaveLength(1);
  });

  it('searches by area', () => {
    expect(forArea([notice], 'WARD')).toHaveLength(1);
    expect(forArea([notice], 'ward 9')).toHaveLength(0);
  });
});

describe('mismatchReport', () => {
  const today = '2026-12-02';
  const report = { area: 'Ward 4', date: today, observed: 'No vehicle came.' };

  it('prepares text that names the notice', () => {
    expect(mismatchReport(report, today, notice).text).toContain(notice.sourceUrl);
  });

  it('lists missing fields', () => {
    expect(mismatchReport({}, today).errors).toHaveLength(3);
  });

  it.each([
    { date: '2026-12-03' },
    { date: '2026-02-30' },
    { observed: 'Call me on 98765 43210' },
  ])('rejects %o', (change) => {
    expect(mismatchReport({ ...report, ...change }, today).ok).toBe(false);
  });
});
