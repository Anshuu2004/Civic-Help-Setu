import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  COMPLAINT_DRAFTS_KEY,
  DRAFT_STATUS,
  DRAFT_TTL_DAYS,
  MAX_DRAFTS_PER_USER,
  DraftError,
  deleteDraft,
  getDraft,
  getMissingForSubmit,
  listDrafts,
  normalizeDraftInput,
  saveDraft,
  screenForPii,
  submitDraft,
} from './complaintDraftService.js';

const NOW = new Date('2026-12-09T10:00:00Z');
const DAY = 86400000;
const makeStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), raw: map };
};

const full = (over = {}) => ({
  subject: 'Broken street light',
  category: 'Road, Water or Waste Issue',
  urgency: 'high',
  location: 'Near the market gate, Ward 4',
  noticedOn: 'Last Monday',
  description: 'The street light has been off for ten days and the lane is unsafe at night.',
  ...over,
});

const code = (fn) => {
  try { fn(); } catch (e) { return e.code; }
  return 'no-throw';
};

let storage;
beforeEach(() => { storage = makeStorage(); });
const o = (extra = {}) => ({ now: NOW, storage, ...extra });

describe('saving a partial draft', () => {
  it('saves an incomplete draft and lists it as still missing fields', () => {
    const d = saveDraft('u1', { description: 'Only a short note' }, o());
    expect(d.status).toBe(DRAFT_STATUS.DRAFT);
    expect(d.version).toBe(1);
    expect(d.missing.map((m) => m.field).sort()).toEqual(['category', 'description', 'location']);
    expect(d.daysLeft).toBe(DRAFT_TTL_DAYS);
    expect(d.audit[0].action).toBe('created');
  });

  it('refuses a blank save with a clear message', () => {
    expect(code(() => saveDraft('u1', { subject: '   ' }, o()))).toBe('ERR_EMPTY');
  });

  it('updates the same draft, bumps the version and extends the expiry', () => {
    const first = saveDraft('u1', { description: 'first' }, o());
    const later = new Date(NOW.getTime() + 10 * DAY);
    const second = saveDraft('u1', { description: 'second version' }, { id: first.id, now: later, storage });
    expect(second.version).toBe(2);
    expect(second.id).toBe(first.id);
    expect(second.audit.map((a) => a.action)).toEqual(['saved', 'created']);
    expect(second.daysLeft).toBe(DRAFT_TTL_DAYS);
    expect(listDrafts('u1', o({ now: later }))).toHaveLength(1);
  });

  it('detects a save from a stale tab', () => {
    const d = saveDraft('u1', { description: 'x one' }, o());
    saveDraft('u1', { description: 'x two' }, { id: d.id, now: NOW, storage });
    expect(code(() => saveDraft('u1', { description: 'x three' }, { id: d.id, expectedVersion: 1, now: NOW, storage }))).toBe('ERR_CONFLICT');
  });

  it('strips markup from text', () => {
    const d = saveDraft('u1', { subject: '<b>Hello</b><script>x()</script>', description: '<img src=x onerror=alert(1)>Leak' }, o());
    expect(d.subject).toBe('Hello');
    expect(d.description).toBe('Leak');
  });

  it('limits drafts per user', () => {
    for (let i = 0; i < MAX_DRAFTS_PER_USER; i += 1) saveDraft('u1', { description: `draft ${i}` }, o());
    expect(code(() => saveDraft('u1', { description: 'one too many' }, o()))).toBe('ERR_LIMIT');
    expect(() => saveDraft('u2', { description: 'other user is fine' }, o())).not.toThrow();
  });
});

describe('personal data screening', () => {
  it('refuses to save Aadhaar, PAN, phone and personal email, naming what was found', () => {
    for (const text of ['My Aadhaar is 2345 6789 0123', 'PAN ABCDE1234F here', 'call me on 9876543210', 'mail me at someone@gmail.com']) {
      expect(code(() => saveDraft('u1', { description: text }, o())), text).toBe('ERR_PII');
    }
    try {
      saveDraft('u1', { description: 'PAN ABCDE1234F here' }, o());
    } catch (e) {
      expect(e.message).toMatch(/a PAN/);
      expect(e.message).not.toContain('ABCDE1234F');
    }
    expect(storage.raw.has(COMPLAINT_DRAFTS_KEY)).toBe(false);
  });

  it('screens every typed field and ignores system ids', () => {
    expect(screenForPii({ subject: 'ok', location: '9876543210' }).found[0].field).toBe('location');
    const d = saveDraft('user_2abcdefghijklmnopqrstuvwxyz0123456789', { description: 'plain text about a pothole' }, o());
    expect(d.id).toBeTruthy();
  });
});

describe('ownership and authentication', () => {
  it('requires a signed-in owner for every operation', () => {
    const d = saveDraft('u1', { description: 'mine' }, o());
    for (const owner of ['', '   ', null, undefined, 42]) {
      expect(code(() => saveDraft(owner, { description: 'x' }, o()))).toBe('ERR_AUTH');
      expect(code(() => listDrafts(owner, o()))).toBe('ERR_AUTH');
      expect(code(() => deleteDraft(owner, d.id, o()))).toBe('ERR_AUTH');
      expect(code(() => submitDraft(owner, d.id, o()))).toBe('ERR_AUTH');
    }
  });

  it('never lets another user list, read, edit, delete or submit a draft', () => {
    const d = saveDraft('u1', full(), o());
    expect(listDrafts('u2', o())).toEqual([]);
    expect(code(() => getDraft('u2', d.id, o()))).toBe('ERR_NOT_FOUND');
    expect(code(() => saveDraft('u2', { description: 'hijack' }, { id: d.id, now: NOW, storage }))).toBe('ERR_NOT_FOUND');
    expect(code(() => deleteDraft('u2', d.id, o()))).toBe('ERR_NOT_FOUND');
    const submit = vi.fn();
    expect(code(() => submitDraft('u2', d.id, o({ submit })))).toBe('ERR_NOT_FOUND');
    expect(submit).not.toHaveBeenCalled();
    expect(getDraft('u1', d.id, o()).description).toBe(full().description);
  });

  it('treats an admin role as no special access (ownership is by id only)', () => {
    const d = saveDraft('user-1', full(), o());
    expect(listDrafts('admin-1', o())).toEqual([]);
    expect(code(() => deleteDraft('admin-1', d.id, o()))).toBe('ERR_NOT_FOUND');
  });
});

describe('resume and expiry', () => {
  it('returns the saved fields exactly when resumed', () => {
    const d = saveDraft('u1', full(), o());
    const back = getDraft('u1', d.id, o());
    expect(normalizeDraftInput(back)).toEqual(normalizeDraftInput(full()));
  });

  it('removes expired drafts when listing and counts days left', () => {
    saveDraft('u1', { description: 'old one' }, o());
    const nearly = new Date(NOW.getTime() + (DRAFT_TTL_DAYS - 1) * DAY + 3600000);
    expect(listDrafts('u1', o({ now: nearly }))[0].daysLeft).toBe(1);
    const gone = new Date(NOW.getTime() + (DRAFT_TTL_DAYS + 1) * DAY);
    expect(listDrafts('u1', o({ now: gone }))).toEqual([]);
    expect(JSON.parse(storage.raw.get(COMPLAINT_DRAFTS_KEY))).toEqual([]);
  });

  it('keeps another user expired drafts out of this user listing side effects', () => {
    saveDraft('u2', { description: 'u2 draft' }, o());
    const gone = new Date(NOW.getTime() + (DRAFT_TTL_DAYS + 1) * DAY);
    listDrafts('u1', o({ now: gone }));
    expect(JSON.parse(storage.raw.get(COMPLAINT_DRAFTS_KEY))).toHaveLength(1);
  });
});

describe('explicit submit', () => {
  it('saving never submits; submit needs a complete draft and says what is missing', () => {
    const submit = vi.fn();
    const d = saveDraft('u1', { description: 'too short' }, o());
    expect(submit).not.toHaveBeenCalled();
    try {
      submitDraft('u1', d.id, o({ submit }));
      throw new Error('should throw');
    } catch (e) {
      expect(e.code).toBe('ERR_INCOMPLETE');
      expect(e.details.map((x) => x.field).sort()).toEqual(['category', 'description', 'location']);
    }
    expect(submit).not.toHaveBeenCalled();
    expect(getMissingForSubmit(full())).toEqual([]);
  });

  it('submits through the filing function once, records the ticket and locks the draft', () => {
    const submit = vi.fn(() => ({ id: 'GRV-2026-123456' }));
    const d = saveDraft('u1', full(), o());
    const { draft, ticket } = submitDraft('u1', d.id, o({ submit, expectedVersion: 1 }));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0][0]).toMatchObject({ category: full().category, urgency: 'high', serviceId: 'general' });
    expect(submit.mock.calls[0][0].description).toContain('Location: Near the market gate, Ward 4');
    expect(ticket.id).toBe('GRV-2026-123456');
    expect(draft.status).toBe(DRAFT_STATUS.SUBMITTED);
    expect(draft.ticketId).toBe('GRV-2026-123456');
    expect(draft.audit[0]).toMatchObject({ action: 'submitted', detail: 'GRV-2026-123456' });
    expect(code(() => submitDraft('u1', d.id, o({ submit })))).toBe('ERR_STATE');
    expect(code(() => saveDraft('u1', { description: 'edit after submit' }, { id: d.id, now: NOW, storage }))).toBe('ERR_STATE');
    expect(code(() => deleteDraft('u1', d.id, o()))).toBe('ERR_STATE');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('keeps the draft when filing fails, so it can be retried', () => {
    const d = saveDraft('u1', full(), o());
    expect(code(() => submitDraft('u1', d.id, o({ submit: () => { throw new Error('down'); } })))).toBe('ERR_SUBMIT');
    expect(code(() => submitDraft('u1', d.id, o({ submit: () => null })))).toBe('ERR_SUBMIT');
    expect(getDraft('u1', d.id, o()).status).toBe(DRAFT_STATUS.DRAFT);
    expect(submitDraft('u1', d.id, o({ submit: () => ({ id: 'GRV-1' }) })).draft.ticketId).toBe('GRV-1');
  });

  it('refuses a stale version and an expired draft', () => {
    const d = saveDraft('u1', full(), o());
    expect(code(() => submitDraft('u1', d.id, o({ expectedVersion: 5, submit: vi.fn() })))).toBe('ERR_CONFLICT');
    const gone = new Date(NOW.getTime() + (DRAFT_TTL_DAYS + 1) * DAY);
    expect(code(() => submitDraft('u1', d.id, { now: gone, storage, submit: vi.fn() }))).toBe('ERR_EXPIRED');
  });

  it('uses the real ticket service by default and lands in the shared ticket list', () => {
    const local = new Map();
    const ls = { getItem: (k) => (local.has(k) ? local.get(k) : null), setItem: (k, v) => local.set(k, String(v)) };
    vi.stubGlobal('localStorage', ls);
    try {
      const d = saveDraft('u1', full(), { now: NOW, storage });
      const { ticket } = submitDraft('u1', d.id, { now: NOW, storage });
      expect(ticket.id).toMatch(/^GRV-\d{4}-\d{6}$/);
      expect(JSON.parse(local.get('civic_grievance_tickets'))[0].id).toBe(ticket.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('delete and storage failures', () => {
  it('deletes only own drafts', () => {
    const d = saveDraft('u1', { description: 'delete me' }, o());
    expect(deleteDraft('u1', d.id, o()).id).toBe(d.id);
    expect(listDrafts('u1', o())).toEqual([]);
    expect(code(() => deleteDraft('u1', d.id, o()))).toBe('ERR_NOT_FOUND');
  });

  it('reports corrupt, missing and full storage as readable errors', () => {
    storage.raw.set(COMPLAINT_DRAFTS_KEY, '{broken');
    expect(code(() => listDrafts('u1', o()))).toBe('ERR_STORAGE');
    expect(code(() => listDrafts('u1', { now: NOW, storage: { getItem: () => null, setItem: () => {} } }))).toBe('no-throw');
    const full1 = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    try {
      saveDraft('u1', { description: 'hello there' }, { now: NOW, storage: full1 });
    } catch (e) {
      expect(e).toBeInstanceOf(DraftError);
      expect(e.message).toMatch(/could not be saved/);
    }
  });

  it('ignores malformed records in storage', () => {
    storage.raw.set(COMPLAINT_DRAFTS_KEY, JSON.stringify([null, { id: 1 }, { id: 'x', ownerId: 'u1', status: 'weird' }]));
    expect(listDrafts('u1', o())).toEqual([]);
  });
});
