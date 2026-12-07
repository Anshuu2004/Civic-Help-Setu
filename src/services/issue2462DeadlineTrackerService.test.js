import { describe, it, expect } from 'vitest';
import {
  WINDOW_STATUS,
  istDay,
  approveWindow,
  assessNotice,
  closingInstant,
  createTracker,
  evaluateStore,
  evaluateWindow,
  groupWindows,
  isInsideDates,
  openingInstant,
  plainStatus,
  printableWindows,
  proposeWindowChange,
  resolveReviewItem,
  reviewWindowChange,
  verifyTrackerAudit,
} from './issue2462DeadlineTrackerService.js';
import { DEADLINE_TRACKER_RECORDS } from '../data/issue2462DeadlineTrackerData.js';

// TEST DATA ONLY. Not a real scheme, deadline or notice. example.gov.in is a placeholder that passes the official-domain rule.
const BASE = Object.freeze({
  id: 'test-window',
  schemeName: 'TEST DATA scheme',
  department: 'TEST DATA department',
  yearLabel: '2099-00',
  windowKind: 'student_application',
  opensOn: '2099-03-01',
  closesOn: '2099-03-31',
  noticeUrl: 'https://example.gov.in/test-data/notice',
  noticeTitle: 'TEST DATA notice',
  noticeIssuedOn: '2099-02-20',
  lastVerifiedOn: '2099-02-28',
  reviewStatus: 'approved',
  version: 1,
  history: [],
});
const w = (over = {}) => ({ ...BASE, ...over });
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const st = (over, now = at('2099-03-10')) => evaluateWindow(w({ lastVerifiedOn: istDay(now), ...over }), now).status;

describe('evaluateWindow status', () => {
  it('is open inside the window with an official dated notice', () => {
    const r = evaluateWindow(w(), at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.OPEN);
    expect(r.showAsOpen).toBe(true);
    expect(r.daysToClose).toBe(21);
  });
  it('is not announced when there are no dates, even with a notice', () => {
    const r = evaluateWindow(w({ opensOn: null, closesOn: null }), at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(r.showAsOpen).toBe(false);
    expect(plainStatus(r.status)).toMatch(/do not assume/);
  });
  it('treats a missing source as unconfirmed, never open', () => {
    for (const over of [{ noticeUrl: null }, { noticeUrl: '' }]) {
      const r = evaluateWindow(w(over), at('2099-03-10'));
      expect(r.status).toBe(WINDOW_STATUS.UNCONFIRMED);
      expect(r.reasons).toContain('missing_notice');
    }
  });
  it('treats an undated notice as unconfirmed', () => {
    const r = evaluateWindow(w({ noticeIssuedOn: null }), at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.UNCONFIRMED);
    expect(r.reasons).toContain('notice_undated');
  });
  it('rejects a notice issued in the future, an invalid notice date, and a non-https notice', () => {
    expect(evaluateWindow(w({ noticeIssuedOn: '2099-12-01' }), at('2099-03-10')).reasons).toContain('notice_issued_in_future');
    expect(evaluateWindow(w({ noticeIssuedOn: '2099-02-30' }), at('2099-03-10')).reasons).toContain('notice_undated');
    expect(evaluateWindow(w({ noticeUrl: 'http://example.gov.in/n' }), at('2099-03-10')).reasons).toContain('notice_not_https');
  });
  it('rejects notices on look-alike, shortened and unofficial hosts', () => {
    for (const noticeUrl of ['https://example.gov.in.evil.com/n', 'https://bit.ly/abc', 'https://scheme-portal.com/n', 'https://10.0.0.1/n']) {
      const r = evaluateWindow(w({ noticeUrl }), at('2099-03-10'));
      expect(r.status).toBe(WINDOW_STATUS.UNCONFIRMED);
      expect(r.showAsOpen).toBe(false);
    }
  });
  it('is unconfirmed until approved', () => {
    for (const reviewStatus of ['pending_review', undefined, 'rejected']) {
      expect(st({ reviewStatus })).toBe(WINDOW_STATUS.UNCONFIRMED);
    }
  });
  it('is stale when verification is older than 30 days', () => {
    expect(st({ lastVerifiedOn: '2099-03-01' }, at('2099-03-31'))).toBe(WINDOW_STATUS.CLOSING_SOON); // exactly 30 days
    expect(st({ lastVerifiedOn: '2099-02-28' }, at('2099-03-31'))).toBe(WINDOW_STATUS.STALE); // 31 days
    expect(st({ lastVerifiedOn: '2099-02-28' }, at('2099-03-30'))).toBe(WINDOW_STATUS.CLOSING_SOON);
    expect(evaluateWindow(w({ lastVerifiedOn: '2099-03-01' }), at('2099-03-10'), { maxVerificationAgeDays: 5 }).status).toBe(WINDOW_STATUS.STALE);
  });
  it('flags a missing, future or malformed verification day as invalid', () => {
    expect(st({ lastVerifiedOn: null })).toBe(WINDOW_STATUS.INVALID);
    expect(st({ lastVerifiedOn: '2099-04-01' })).toBe(WINDOW_STATUS.INVALID);
  });
  it('flags contradictory or malformed dates as invalid', () => {
    expect(st({ opensOn: '2099-04-01', closesOn: '2099-03-01' })).toBe(WINDOW_STATUS.INVALID);
    expect(st({ closesOn: '31-03-2099' })).toBe(WINDOW_STATUS.INVALID);
    expect(st({ opensOn: '2099-02-31' })).toBe(WINDOW_STATUS.INVALID);
    expect(st({ closesOn: 20990331 })).toBe(WINDOW_STATUS.INVALID);
  });
  it('shows end-not-announced when only the start day is known, never open', () => {
    const r = evaluateWindow(w({ closesOn: null, opensOn: '2099-03-01' }), at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.END_NOT_ANNOUNCED);
    expect(r.showAsOpen).toBe(false);
    expect(evaluateWindow(w({ closesOn: null, opensOn: '2099-04-01' }), at('2099-03-10')).status).toBe(WINDOW_STATUS.UPCOMING);
  });
  it('shows a closing-day-only window as open when the notice is good', () => {
    const r = evaluateWindow(w({ opensOn: null }), at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.OPEN);
    expect(r.reasons).toContain('opening_day_not_announced');
  });
  it('shows upcoming before the first day', () => {
    const r = evaluateWindow(w(), at('2099-02-28', '23:59:59'));
    expect(r.status).toBe(WINDOW_STATUS.UPCOMING);
    expect(r.daysToOpen).toBe(1);
  });
});

describe('IST day boundaries', () => {
  it('opens at 00:00 IST on the first day', () => {
    expect(st({}, at('2099-03-01', '00:00:00'))).toBe(WINDOW_STATUS.OPEN);
    expect(st({}, new Date('2099-03-01T00:00:00+05:30').getTime() - 1)).toBe(WINDOW_STATUS.UPCOMING);
  });
  it('is still open (closing soon) at 23:59:59 IST on the last day', () => {
    expect(st({}, at('2099-03-31', '23:59:59'))).toBe(WINDOW_STATUS.CLOSING_SOON);
  });
  it('is closed at 00:00:00 IST on the next day', () => {
    expect(st({}, at('2099-04-01', '00:00:00'))).toBe(WINDOW_STATUS.CLOSED);
  });
  it('uses IST, not UTC, for the day: 20:00 UTC on the last day is already the next day in India', () => {
    expect(st({}, new Date('2099-03-31T20:00:00Z'))).toBe(WINDOW_STATUS.CLOSED);
    expect(st({}, new Date('2099-03-31T18:29:59Z'))).toBe(WINDOW_STATUS.CLOSING_SOON);
  });
  it('closing-soon boundary is 7 days by default and configurable', () => {
    expect(st({}, at('2099-03-23'))).toBe(WINDOW_STATUS.OPEN);
    expect(st({}, at('2099-03-24'))).toBe(WINDOW_STATUS.CLOSING_SOON);
    expect(evaluateWindow(w(), at('2099-03-20'), { closingSoonDays: 12 }).status).toBe(WINDOW_STATUS.CLOSING_SOON);
  });
  it('handles a leap-day closing and month and year rollovers', () => {
    expect(st({ opensOn: '2096-02-01', closesOn: '2096-02-29', lastVerifiedOn: '2096-02-20', noticeIssuedOn: '2096-01-20' }, at('2096-02-29', '23:00:00'))).toBe(WINDOW_STATUS.CLOSING_SOON);
    expect(st({ opensOn: '2096-02-01', closesOn: '2096-02-29', lastVerifiedOn: '2096-02-20', noticeIssuedOn: '2096-01-20' }, at('2096-03-01', '00:00:01'))).toBe(WINDOW_STATUS.CLOSED);
    expect(st({ opensOn: '2098-12-01', closesOn: '2098-12-31', lastVerifiedOn: '2098-12-20', noticeIssuedOn: '2098-11-20' }, at('2099-01-01', '00:00:00'))).toBe(WINDOW_STATUS.CLOSED);
  });
  it('exposes exact instants', () => {
    expect(closingInstant(w())).toBe(new Date('2099-03-31T23:59:59.999+05:30').getTime());
    expect(openingInstant(w())).toBe(new Date('2099-03-01T00:00:00.000+05:30').getTime());
    expect(closingInstant(w({ closesOn: null }))).toBeNull();
    expect(isInsideDates(w(), closingInstant(w()))).toBe(true);
    expect(isInsideDates(w(), closingInstant(w()) + 1)).toBe(false);
    expect(isInsideDates(w(), openingInstant(w()) - 1)).toBe(false);
    expect(isInsideDates(w({ closesOn: null }), at('2099-03-10'))).toBe(false);
    expect(isInsideDates(w(), 'not a date')).toBe(false);
  });
  it('rejects an invalid clock value', () => {
    expect(() => evaluateWindow(w(), 'nope')).toThrow(TypeError);
  });
});

describe('closed windows', () => {
  it('is closed after the closing day, whatever the review or notice state', () => {
    for (const over of [{}, { reviewStatus: 'pending_review' }, { noticeUrl: null }, { noticeIssuedOn: null }]) {
      const r = evaluateWindow(w(over), at('2099-05-01'));
      expect(r.status).toBe(WINDOW_STATUS.CLOSED);
      expect(r.showAsOpen).toBe(false);
    }
    expect(evaluateWindow(w({ noticeUrl: null }), at('2099-05-01')).reasons).toContain('missing_notice');
  });
  it('lists it in the closed group with the plain label', () => {
    const g = groupWindows([w()], at('2099-05-01'));
    expect(g.closed).toHaveLength(1);
    expect(g.closed[0].plain).toMatch(/^Closed/);
  });
});

describe('assessNotice', () => {
  it('passes a good notice and lists problems for a bad one', () => {
    expect(assessNotice(w(), '2099-03-10').ok).toBe(true);
    const bad = assessNotice(w({ noticeUrl: 'http://bit.ly/x', noticeIssuedOn: null }), '2099-03-10');
    expect(bad.ok).toBe(false);
    expect(bad.problems).toEqual(expect.arrayContaining(['notice_not_https', 'notice_undated']));
  });
  it('accepts a custom official-domain list', () => {
    expect(assessNotice(w({ noticeUrl: 'https://agency.example.org/n' }), '2099-03-10', { officialDomains: ['example.org'] }).ok).toBe(true);
  });
});

describe('grouping and printing', () => {
  const records = [
    w({ id: 'a-open-late', closesOn: '2099-03-30' }),
    w({ id: 'b-open-soon', closesOn: '2099-03-12' }),
    w({ id: 'c-upcoming', opensOn: '2099-04-01', closesOn: '2099-04-30' }),
    w({ id: 'd-none', opensOn: null, closesOn: null, noticeUrl: null }),
    w({ id: 'e-unconfirmed', reviewStatus: 'pending_review' }),
    w({ id: 'f-closed', closesOn: '2099-03-05', opensOn: '2099-03-01' }),
  ];
  it('sorts open windows by closing day', () => {
    const g = groupWindows(records, at('2099-03-10'));
    expect(g.open.map((r) => r.window.id)).toEqual(['b-open-soon', 'a-open-late']);
    expect(g.upcoming.map((r) => r.window.id)).toEqual(['c-upcoming']);
    expect(g.notAnnounced.map((r) => r.window.id)).toEqual(['d-none']);
    expect(g.withheld.map((r) => r.window.id)).toEqual(['e-unconfirmed']);
    expect(g.closed.map((r) => r.window.id)).toEqual(['f-closed']);
  });
  it('prints each line with its source and verification date, and a safety reminder', () => {
    const text = printableWindows(records, at('2099-03-10')).join('\n');
    expect(text).toMatch(/Never pay an agent/);
    expect(text).toMatch(/notice https:\/\/example\.gov\.in\/test-data\/notice \(issued 2099-02-20\)/);
    expect(text).toMatch(/verified 2099-02-28/);
  });
  it('says so when nothing is open', () => {
    expect(printableWindows([], at('2099-03-10')).join('\n')).toMatch(/No window is currently verified and open/);
  });
});

describe('changed-deadline workflow and audit log', () => {
  const NOW = at('2099-03-10');
  const fresh = () => createTracker([w()], { now: NOW });
  const change = (store, fields, proposer = 'editor-a') =>
    proposeWindowChange(store, { type: 'update', windowId: 'test-window', fields, proposer, reason: 'Official extension order', now: NOW });

  it('seeds with a valid audit chain and does not mutate its input', () => {
    const input = w();
    const s = createTracker([input], { now: NOW });
    expect(verifyTrackerAudit(s)).toEqual({ ok: true, brokenAt: null });
    expect(s.windows['test-window']).not.toBe(input);
    expect(() => createTracker([w(), w()], { now: NOW })).toThrow(/Duplicate/);
  });
  it('requires the official dated notice with any deadline change', () => {
    const s = fresh();
    expect(() => change(s, { closesOn: '2099-04-15' })).toThrow(/needs noticeUrl and noticeIssuedOn/);
    expect(() => change(s, { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext' })).toThrow(/needs noticeUrl/);
    expect(() => change(s, { opensOn: '2099-03-02', noticeIssuedOn: '2099-03-09' })).toThrow(/needs noticeUrl/);
  });
  it('queues a high-priority review item when the closing day moves earlier', () => {
    let s = change(fresh(), { closesOn: '2099-03-20', noticeUrl: 'https://example.gov.in/rev', noticeIssuedOn: '2099-03-09' });
    s = reviewWindowChange(s, 'change-1', { reviewer: 'editor-b', decision: 'approve', note: 'Checked the notice', now: NOW });
    expect(s.reviewItems).toHaveLength(1);
    expect(s.reviewItems[0]).toMatchObject({ kind: 'deadline_changed', earlier: true, status: 'open' });
    expect(s.notifications[0]).toMatchObject({ delivered: false, priority: 'high' });
    expect(s.windows['test-window'].history[0].diffs.find((d) => d.field === 'closesOn')).toMatchObject({ from: '2099-03-31', to: '2099-03-20' });
    expect(verifyTrackerAudit(s).ok).toBe(true);
  });
  it('queues a normal-priority item for an extension', () => {
    let s = change(fresh(), { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext', noticeIssuedOn: '2099-03-09' });
    s = reviewWindowChange(s, 'change-1', { reviewer: 'editor-b', decision: 'approve', note: 'ok', now: NOW });
    expect(s.reviewItems[0].earlier).toBe(false);
    expect(s.notifications[0].priority).toBe('normal');
  });
  it('drops an edited window back to unconfirmed until it is approved by another person', () => {
    let s = change(fresh(), { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext', noticeIssuedOn: '2099-03-09' });
    s = reviewWindowChange(s, 'change-1', { reviewer: 'editor-b', decision: 'approve', note: 'ok', now: NOW });
    expect(evaluateStore(s, NOW).withheld[0].status).toBe(WINDOW_STATUS.UNCONFIRMED);
    expect(() => approveWindow(s, 'test-window', { reviewer: 'editor-a', note: 'self', now: NOW })).toThrow(/did not change it/);
    s = approveWindow(s, 'test-window', { reviewer: 'editor-c', note: 'Matches notice', now: NOW });
    expect(evaluateStore(s, NOW).open).toHaveLength(1);
    expect(evaluateWindow({ ...s.windows['test-window'], lastVerifiedOn: '2099-04-15' }, at('2099-04-15', '23:00:00')).status).toBe(WINDOW_STATUS.CLOSING_SOON);
    expect(verifyTrackerAudit(s).ok).toBe(true);
  });
  it('refuses approval when the notice is not acceptable', () => {
    let s = createTracker([w({ noticeIssuedOn: null, reviewStatus: 'pending_review' })], { now: NOW });
    expect(() => approveWindow(s, 'test-window', { reviewer: 'x', note: 'n', now: NOW })).toThrow(/notice_undated/);
    s = createTracker([w({ lastVerifiedOn: null, reviewStatus: 'pending_review' })], { now: NOW });
    expect(() => approveWindow(s, 'test-window', { reviewer: 'x', note: 'n', now: NOW })).toThrow(/lastVerifiedOn/);
    expect(() => approveWindow(s, 'missing', { reviewer: 'x', note: 'n', now: NOW })).toThrow(/does not exist/);
  });
  it('does not apply anything until approved, and a rejection leaves the window untouched', () => {
    let s = change(fresh(), { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext', noticeIssuedOn: '2099-03-09' });
    expect(s.windows['test-window'].closesOn).toBe('2099-03-31');
    s = reviewWindowChange(s, 'change-1', { reviewer: 'editor-b', decision: 'reject', note: 'Notice not found', now: NOW });
    expect(s.windows['test-window'].closesOn).toBe('2099-03-31');
    expect(s.reviewItems).toHaveLength(0);
    expect(() => reviewWindowChange(s, 'change-1', { reviewer: 'editor-b', decision: 'approve', note: 'x', now: NOW })).toThrow(/already decided/);
  });
  it('rejects self-review, missing note, unknown change and bad decision', () => {
    const s = change(fresh(), { note: 'hello' });
    expect(() => reviewWindowChange(s, 'change-1', { reviewer: 'editor-a', decision: 'approve', note: 'n', now: NOW })).toThrow(/different person/);
    expect(() => reviewWindowChange(s, 'change-1', { reviewer: 'b', decision: 'approve', note: ' ', now: NOW })).toThrow(/note is required/);
    expect(() => reviewWindowChange(s, 'nope', { reviewer: 'b', decision: 'approve', note: 'n', now: NOW })).toThrow(/Unknown change/);
    expect(() => reviewWindowChange(s, 'change-1', { reviewer: 'b', decision: 'maybe', note: 'n', now: NOW })).toThrow(/approve or reject/);
  });
  it('validates proposals', () => {
    const s = fresh();
    const p = (o) => proposeWindowChange(s, { type: 'update', windowId: 'test-window', fields: {}, proposer: 'a', reason: 'r', now: NOW, ...o });
    expect(() => p({ fields: { reviewStatus: 'approved' } })).toThrow(/not allowed/);
    expect(() => p({ fields: { windowKind: 'bogus' } })).toThrow(/Unknown window kind/);
    expect(() => p({ fields: { closesOn: '2099-02-30', noticeUrl: 'https://example.gov.in/x', noticeIssuedOn: '2099-03-01' } })).toThrow(/real YYYY-MM-DD/);
    expect(() => p({ fields: { note: 5 } })).toThrow(/text or null/);
    expect(() => p({ reason: '' })).toThrow(/reason is required/);
    expect(() => p({ type: 'delete' })).toThrow(/create or update/);
    expect(() => p({ type: 'create' })).toThrow(/already exists/);
    expect(() => p({ windowId: 'ghost' })).toThrow(/does not exist/);
    expect(() => p({ type: 'create', windowId: 'new-one', fields: { schemeName: 'x' } })).toThrow(/department is required/);
  });
  it('refuses sensitive identifiers in free text', () => {
    const s = fresh();
    for (const note of ['Aadhaar 1234 5678 9012', 'OTP: 482913', 'call 9876543210', 'mail a@b.in', 'account 123456789012']) {
      expect(() => proposeWindowChange(s, { type: 'update', windowId: 'test-window', fields: { note }, proposer: 'a', reason: 'r', now: NOW })).toThrow(/sensitive identifier/);
    }
  });
  it('creates a new window which starts unconfirmed and raises no deadline alert', () => {
    let s = fresh();
    s = proposeWindowChange(s, { type: 'create', windowId: 'second', fields: { schemeName: 'TEST DATA two', department: 'TEST DATA', yearLabel: '2099-00', windowKind: 'renewal', closesOn: '2099-05-01' }, proposer: 'a', reason: 'new', now: NOW });
    s = reviewWindowChange(s, 'change-1', { reviewer: 'b', decision: 'approve', note: 'ok', now: NOW });
    expect(s.reviewItems).toHaveLength(0);
    expect(evaluateWindow(s.windows.second, NOW).status).toBe(WINDOW_STATUS.UNCONFIRMED);
  });
  it('resolves review items once', () => {
    let s = change(fresh(), { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext', noticeIssuedOn: '2099-03-09' });
    s = reviewWindowChange(s, 'change-1', { reviewer: 'b', decision: 'approve', note: 'ok', now: NOW });
    s = resolveReviewItem(s, 'review-1', { reviewer: 'c', note: 'Confirmed', now: NOW });
    expect(s.reviewItems[0].status).toBe('resolved');
    expect(() => resolveReviewItem(s, 'review-1', { reviewer: 'c', note: 'again', now: NOW })).toThrow(/already resolved/);
    expect(() => resolveReviewItem(s, 'zzz', { reviewer: 'c', note: 'n', now: NOW })).toThrow(/Unknown review item/);
  });

  describe('audit tamper detection', () => {
    const built = () => {
      let s = change(fresh(), { closesOn: '2099-04-15', noticeUrl: 'https://example.gov.in/ext', noticeIssuedOn: '2099-03-09' });
      s = reviewWindowChange(s, 'change-1', { reviewer: 'b', decision: 'approve', note: 'ok', now: NOW });
      return s;
    };
    it('detects an edited entry', () => {
      const s = built();
      const log = s.auditLog.map((e) => ({ ...e }));
      log[1].actor = 'someone-else';
      expect(verifyTrackerAudit({ ...s, auditLog: log })).toEqual({ ok: false, brokenAt: 2 });
    });
    it('detects a deleted entry', () => {
      const s = built();
      expect(verifyTrackerAudit({ ...s, auditLog: s.auditLog.filter((_, i) => i !== 1) }).ok).toBe(false);
    });
    it('detects reordered entries and a rewritten hash chain link', () => {
      const s = built();
      const swapped = [...s.auditLog];
      [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
      expect(verifyTrackerAudit({ ...s, auditLog: swapped }).ok).toBe(false);
      const log = s.auditLog.map((e) => ({ ...e }));
      log[2].prevHash = 'deadbeef';
      expect(verifyTrackerAudit({ ...s, auditLog: log }).ok).toBe(false);
    });
    it('detects a tampered deadline-change entry (hiding that a deadline moved earlier)', () => {
      const s = built();
      const log = s.auditLog.map((e) => ({ ...e }));
      const i = log.findIndex((e) => e.action === 'approved');
      log[i].fields = [];
      expect(verifyTrackerAudit({ ...s, auditLog: log }).ok).toBe(false);
    });
    it('accepts an empty log', () => {
      expect(verifyTrackerAudit(createTracker()).ok).toBe(true);
    });
  });
});

describe('seed records (read from official pages on 2026-12-07)', () => {
  const NOW = at('2026-12-07');
  it('has unique ids, https official notices or none, and only pending_review', () => {
    const ids = DEADLINE_TRACKER_RECORDS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of DEADLINE_TRACKER_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      if (r.noticeUrl) expect(r.noticeUrl.startsWith('https://')).toBe(true);
      for (const f of ['opensOn', 'closesOn']) if (r[f]) expect(r[f]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it('shows passed NSP windows as closed and never open', () => {
    const g = groupWindows(DEADLINE_TRACKER_RECORDS, NOW);
    expect(g.open).toHaveLength(0);
    expect(g.closed.map((r) => r.window.id).sort()).toEqual([
      'nsp-pm-usp-csss-fresh-2026-27',
      'nsp-pm-usp-renewal-institute-2026-27',
      'nsp-pm-usp-renewal-l2-2026-27',
      'nsp-pm-usp-renewal-student-2026-27',
    ]);
  });
  it('treats the NSP home page notice as undated, so a still-future date there would be unconfirmed', () => {
    const r = DEADLINE_TRACKER_RECORDS[0];
    expect(evaluateWindow({ ...r, closesOn: '2027-01-31' }, NOW).status).toBe(WINDOW_STATUS.UNCONFIRMED);
  });
  it('never shows PM YASASVI (no closing day) as open, and ICSSR as not announced', () => {
    const g = groupWindows(DEADLINE_TRACKER_RECORDS, NOW);
    expect(g.notAnnounced.map((r) => r.window.id).sort()).toEqual(['icssr-doctoral-fellowship-2025-26', 'nsp-pm-yasasvi-fresh-2026-27']);
    const y = evaluateWindow(DEADLINE_TRACKER_RECORDS.find((r) => r.id === 'nsp-pm-yasasvi-fresh-2026-27'), NOW);
    expect(y.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
  });
  it('closes the CSSS window exactly after 30 Nov 2026 IST', () => {
    const r = DEADLINE_TRACKER_RECORDS[0];
    expect(isInsideDates(r, at('2026-11-30', '23:59:59'))).toBe(true);
    expect(isInsideDates(r, at('2026-12-01', '00:00:00'))).toBe(false);
  });
});
