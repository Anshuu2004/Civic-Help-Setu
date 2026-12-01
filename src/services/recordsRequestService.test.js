import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MAX_REQUESTS,
  STORAGE_KEY,
  dueReminders,
  exportText,
  importText,
  loadRequests,
  localDate,
  milestones,
  removeRequest,
  saveRequests,
  setReminder,
  upsertRequest,
  validateRequest,
} from './recordsRequestService.js';

const today = '2026-12-01';
const input = { agency: 'Municipal Corporation', reference: 'MCD/R/2026/123', filedOn: '2026-11-10' };

const makeStorage = (initial = {}, { failWrites = false } = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (failWrites) throw new Error('QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k) => data.delete(k),
  };
};

const add = (requests, extra = {}) => upsertRequest(requests, { ...input, ...extra }, today);
const byId = (list, id) => milestones(list.find((r) => r.id === id), today);

afterEach(() => vi.restoreAllMocks());

describe('validateRequest', () => {
  it('keeps only the tracker fields and drops anything else', () => {
    const result = validateRequest({ ...input, question: 'Copies of my file', applicantName: 'A. Resident' }, today);
    expect(result.ok).toBe(true);
    expect(Object.keys(result.request).sort()).toEqual(
      ['agency', 'appealOn', 'filedOn', 'id', 'label', 'lifeOrLiberty', 'reference', 'reminderDays', 'replyOn'].sort()
    );
  });

  it('requires an authority and a real, past filing date', () => {
    expect(validateRequest({}, today).errors).toEqual(['Public authority is required.', 'Date filed is required.']);
    expect(validateRequest({ ...input, filedOn: '2026-02-30' }, today).errors).toEqual(['Date filed must be a real date.']);
    expect(validateRequest({ ...input, filedOn: '2026-12-02' }, today).errors).toEqual(['Date filed cannot be in the future.']);
    expect(validateRequest({ ...input, filedOn: today }, today).ok).toBe(true);
  });

  it('rejects reply or appeal dates before the filing date', () => {
    expect(validateRequest({ ...input, replyOn: '2026-11-09' }, today).errors).toEqual(['Reply date cannot be before the date filed.']);
    expect(validateRequest({ ...input, appealOn: '2026-11-01' }, today).ok).toBe(false);
    // An appeal after a deemed refusal can come before a late reply.
    expect(validateRequest({ ...input, appealOn: '2026-11-20', replyOn: '2026-11-25' }, today).ok).toBe(true);
  });

  it('rejects personal details, odd reference characters and over-long text', () => {
    const bad = [
      { label: 'call me on 9876543210' },
      { label: 'resident@example.org' },
      { agency: 'PIO 1234 5678 9012' },
      { reference: '<script>' },
      { reference: 'R'.repeat(61) },
      { agency: 'A'.repeat(121) },
      { reminderDays: 5 },
    ];
    bad.forEach((change) => expect(validateRequest({ ...input, ...change }, today).ok).toBe(false));
  });
});

describe('milestones', () => {
  it('counts 30 days to the reply and 30 more to the first appeal', () => {
    const [reply, appeal] = milestones({ ...input, replyOn: '', appealOn: '' }, today);
    expect(reply).toMatchObject({ due: '2026-12-10', status: 'upcoming', daysLeft: 9, section: 'Section 7(1)' });
    expect(reply.citation.act).toBe('Right to Information Act, 2005');
    expect(appeal).toMatchObject({ due: '2027-01-09', section: 'Section 19(1)' });
  });

  it('uses 48 hours for life or liberty requests and marks passed dates', () => {
    const [reply] = milestones({ ...input, lifeOrLiberty: true }, today);
    expect(reply).toMatchObject({ due: '2026-11-12', status: 'passed', daysLeft: -19 });
  });

  it('marks dates done and adds the appeal decision date once an appeal is filed', () => {
    const list = milestones({ ...input, replyOn: '2026-11-20', appealOn: '2026-11-25' }, today);
    expect(list.map((m) => m.status)).toEqual(['done', 'done', 'upcoming']);
    expect(list[2]).toMatchObject({ id: 'decision', due: '2026-12-25' });
  });
});

describe('date edits', () => {
  it('moves the dates when the filing or reply date is changed', () => {
    const { requests, request } = add([]);
    expect(byId(requests, request.id)[0].due).toBe('2026-12-10');

    const moved = upsertRequest(requests, { ...request, filedOn: '2026-11-20' }, today);
    expect(moved.requests).toHaveLength(1);
    expect(byId(moved.requests, request.id).map((m) => m.due)).toEqual(['2026-12-20', '2027-01-19']);

    const replied = upsertRequest(moved.requests, { ...request, filedOn: '2026-11-20', replyOn: '2026-11-28' }, today);
    expect(byId(replied.requests, request.id)[1].due).toBe('2026-12-28');
  });

  it('refuses a bad edit and leaves the saved list unchanged', () => {
    const { requests, request } = add([]);
    const result = upsertRequest(requests, { ...request, replyOn: '2026-11-01' }, today);
    expect(result.ok).toBe(false);
    expect(result.requests).toBeUndefined();
    expect(requests[0].replyOn).toBe('');
  });

  it('refuses to edit a request that was deleted meanwhile', () => {
    const { requests, request } = add([]);
    expect(upsertRequest(removeRequest(requests, request.id), request, today).errors[0]).toMatch(/no longer saved/);
  });

  it('refuses a duplicate reference for the same authority and caps the list', () => {
    const { requests } = add([]);
    expect(add(requests, { agency: 'municipal corporation', reference: 'mcd/r/2026/123' }).ok).toBe(false);
    expect(add(requests, { reference: '' }).ok).toBe(true);
    const full = Array.from({ length: MAX_REQUESTS }, (_, i) => ({ ...requests[0], id: `r${i}`, reference: `R${i}` }));
    expect(add(full, { reference: 'NEW' }).errors[0]).toMatch(/up to 200/);
  });
});

describe('reminders', () => {
  it('lists open dates inside the reminder window, soonest first', () => {
    const a = add([], { reminderDays: 14 });
    const b = add(a.requests, { reference: 'B', filedOn: '2026-11-25', reminderDays: '1' });
    const due = dueReminders(b.requests, today);
    expect(due.map((d) => [d.request.reference, d.milestone.id, d.milestone.daysLeft])).toEqual([['MCD/R/2026/123', 'reply', 9]]);
    expect(dueReminders(b.requests, '2026-12-24').map((d) => d.request.reference)).toEqual(['B']);
  });

  it('stops reminding once the reply is recorded', () => {
    const { requests, request } = add([], { reminderDays: 14 });
    const replied = upsertRequest(requests, { ...request, replyOn: '2026-11-30' }, today);
    expect(dueReminders(replied.requests, today)).toEqual([]);
  });

  it('turning a reminder off removes the setting from what is stored', () => {
    const storage = makeStorage();
    const { requests, request } = add([], { reminderDays: 7 });
    saveRequests(storage, requests);
    const off = setReminder(requests, request.id, null);
    expect(off.ok).toBe(true);
    saveRequests(storage, off.requests);
    expect(JSON.parse(storage.data.get(STORAGE_KEY))[0].reminderDays).toBeNull();
    expect(dueReminders(loadRequests(storage, today).requests, '2026-12-05')).toEqual([]);
    expect(setReminder(requests, request.id, 5).ok).toBe(false);
    expect(setReminder(requests, 'missing', null).ok).toBe(false);
  });
});

describe('storage, privacy and recovery', () => {
  it('saves and reads back the same requests without using the network', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new Error('no network')));
    const storage = makeStorage({ civicbridge_theme: 'dark' });
    const { requests } = add([]);
    expect(saveRequests(storage, requests).ok).toBe(true);
    expect(loadRequests(storage, today)).toEqual({ requests, skipped: 0, problem: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('deleting everything removes only this key', () => {
    const storage = makeStorage({ civicbridge_theme: 'dark' });
    saveRequests(storage, add([]).requests);
    saveRequests(storage, []);
    expect([...storage.data.keys()]).toEqual(['civicbridge_theme']);
  });

  it('reports unreadable data and skips invalid saved entries', () => {
    expect(loadRequests(makeStorage({ [STORAGE_KEY]: '{broken' }), today).problem).toBe('unreadable');
    expect(loadRequests(makeStorage({ [STORAGE_KEY]: '{"a":1}' }), today).problem).toBe('unreadable');
    const { requests } = add([]);
    const saved = JSON.stringify([...requests, { agency: '' }, { ...requests[0] }, { ...input }]);
    expect(loadRequests(makeStorage({ [STORAGE_KEY]: saved }), today)).toMatchObject({ requests, skipped: 3, problem: null });
  });

  it('reports blocked storage instead of throwing', () => {
    expect(loadRequests(null, today).problem).toBe('unavailable');
    const throwing = { getItem: () => { throw new Error('SecurityError'); } };
    expect(loadRequests(throwing, today).problem).toBe('unavailable');
    expect(saveRequests(makeStorage({}, { failWrites: true }), add([]).requests).ok).toBe(false);
    expect(saveRequests(null, []).ok).toBe(false);
  });

  it('restores from an export, skipping entries it already has and invalid ones', () => {
    const first = add([]);
    const second = add(first.requests, { reference: 'B', reminderDays: 3 });
    const file = exportText(second.requests, today);
    const data = JSON.parse(file);
    expect(data).toMatchObject({ format: 'civic-records-requests', version: 1, exportedOn: today });
    expect(Object.keys(data.requests[0])).not.toContain('question');

    const restored = importText(file, [], today);
    expect(restored).toMatchObject({ ok: true, added: 2, skipped: 0 });
    expect(restored.requests).toEqual(second.requests);
    expect(importText(file, first.requests, today)).toMatchObject({ added: 1, skipped: 1 });

    data.requests.push({ agency: '', filedOn: 'soon' }, { ...input, id: '', reference: 'C', question: 'secret' });
    const mixed = importText(JSON.stringify(data), [], today);
    expect(mixed).toMatchObject({ added: 3, skipped: 1 });
    expect(mixed.requests[2].id).not.toBe('');
    expect(mixed.requests[2]).not.toHaveProperty('question');
  });

  it('rejects files that are not an export', () => {
    expect(importText('not json', [], today).ok).toBe(false);
    expect(importText('{"format":"other","requests":[]}', [], today).ok).toBe(false);
    expect(importText('{"format":"civic-records-requests","version":2,"requests":[]}', [], today).errors[0]).toMatch(/newer/);
  });
});

describe('localDate', () => {
  it('uses the device date, not UTC', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});
