import { describe, it, expect, beforeEach } from 'vitest';
import {
  GUIDE_STORAGE_KEY,
  GUIDE_STATUS,
  GuideError,
  changeGuideStatus,
  createGuide,
  createSeedState,
  deleteGuide,
  getReadiness,
  listEditorGuides,
  listOfficialGuides,
  loadGuideState,
  migrateGuideState,
  normalizeGuideInput,
  saveGuideState,
  updateGuide,
  validateGuideFields,
} from './civicIssueCategoryGuideService.js';
import { PermissionDeniedError } from './accessControl.js';

const NOW = new Date('2026-12-09T10:00:00Z');
const alice = { id: 'alice', username: 'Alice', role: 'admin' };
const bob = { id: 'bob', username: 'Bob', role: 'admin' };
const citizen = { id: 'c1', role: 'citizen' };
const o = (actor = alice) => ({ actor, now: NOW });

const input = (over = {}) => ({
  title: 'Stray animal nuisance',
  summary: 'Stray animals causing danger or disturbance in public places.',
  examples: 'A pack of dogs near a school\nCattle blocking a road',
  requiredDetails: 'Exact location\nTime of day\nPhoto if safe',
  department: 'Municipal veterinary or animal control unit',
  keywords: 'dog, cattle, stray',
  sourceName: 'Test municipal page',
  sourceUrl: 'https://example.org/animal-control',
  ...over,
});

const empty = () => ({ schemaVersion: 1, entries: [] });
const makeStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
};

describe('validation', () => {
  it('accepts a complete entry and normalises lists and keywords', () => {
    const f = normalizeGuideInput(input({ examples: ['a', 'A', ' b '], keywords: 'Dog, DOG, cattle' }));
    expect(validateGuideFields(f).isValid).toBe(true);
    expect(f.examples).toEqual(['a', 'b']);
    expect(f.keywords).toEqual(['dog', 'cattle']);
  });

  it('explains every missing field', () => {
    const { errors } = validateGuideFields(normalizeGuideInput({}));
    for (const k of ['title', 'summary', 'examples', 'requiredDetails', 'department']) expect(errors[k], k).toBeTruthy();
  });

  it('rejects too many items and an unsafe source link', () => {
    const many = Array.from({ length: 12 }, (_, i) => `item ${i}`).join('\n');
    const { errors } = validateGuideFields(normalizeGuideInput(input({ examples: many, requiredDetails: many, sourceUrl: 'javascript:alert(1)' })));
    expect(errors.examples).toMatch(/at most/);
    expect(errors.requiredDetails).toMatch(/at most/);
    expect(errors.sourceUrl).toBeTruthy();
  });

  it('strips markup from text', () => {
    const f = normalizeGuideInput(input({ title: '<img src=x onerror=alert(1)>Roads', summary: '<script>x</script>Plain' }));
    expect(f.title).toBe('Roads');
    expect(f.summary).toBe('Plain');
  });
});

describe('permissions', () => {
  it('denies every write and the editor list to citizens, signed-out users and look-alike roles', () => {
    const { state, entry } = createGuide(empty(), input(), o());
    for (const actor of [citizen, null, undefined, { role: 'Admin' }, { role: ['admin'] }]) {
      const opt = { actor, now: NOW };
      expect(() => createGuide(state, input({ title: 'Other' }), opt)).toThrow(PermissionDeniedError);
      expect(() => updateGuide(state, entry.id, input({ summary: 'x' }), opt)).toThrow(PermissionDeniedError);
      expect(() => changeGuideStatus(state, entry.id, 'submit', opt)).toThrow(PermissionDeniedError);
      expect(() => deleteGuide(state, entry.id, opt)).toThrow(PermissionDeniedError);
      expect(() => listEditorGuides(state, actor)).toThrow(PermissionDeniedError);
    }
  });
});

describe('status workflow and audit', () => {
  const submitted = () => {
    const c = createGuide(empty(), input(), o());
    return { id: c.entry.id, state: changeGuideStatus(c.state, c.entry.id, 'submit', o()).state };
  };

  it('starts as draft with an audit entry', () => {
    const { entry } = createGuide(empty(), input(), o());
    expect(entry.status).toBe(GUIDE_STATUS.DRAFT);
    expect(entry.audit[0]).toMatchObject({ action: 'created', by: 'Alice' });
  });

  it('blocks self-approval and allows a different admin to approve', () => {
    const { id, state } = submitted();
    try {
      changeGuideStatus(state, id, 'approve', o(alice));
      throw new Error('no throw');
    } catch (err) {
      expect(err).toBeInstanceOf(GuideError);
      expect(err.code).toBe('ERR_SELF_APPROVAL');
    }
    const approved = changeGuideStatus(state, id, 'approve', o(bob));
    expect(approved.entry.status).toBe('official');
    expect(approved.entry.audit.map((a) => a.action).slice(0, 3)).toEqual(['approve', 'submit', 'created']);
    expect(approved.entry.audit[0].by).toBe('Bob');
  });

  it('refuses to approve without an official source', () => {
    const c = createGuide(empty(), input({ sourceName: '', sourceUrl: '' }), o());
    const s = changeGuideStatus(c.state, c.entry.id, 'submit', o());
    expect(() => changeGuideStatus(s.state, c.entry.id, 'approve', o(bob))).toThrowError(/official source/);
  });

  it('only allows valid transitions and requires a reason to return or withdraw', () => {
    const { id, state } = submitted();
    expect(() => changeGuideStatus(state, id, 'submit', o())).toThrowError(/Only a draft/);
    expect(() => changeGuideStatus(state, id, 'withdraw', o())).toThrow(GuideError);
    expect(() => changeGuideStatus(state, id, 'return', o(bob))).toThrowError(/reason/i);
    const back = changeGuideStatus(state, id, 'return', { ...o(bob), reason: 'Needs a clearer example' });
    expect(back.entry.status).toBe('draft');
    expect(back.entry.audit[0].detail).toBe('Needs a clearer example');
    expect(() => changeGuideStatus(state, id, 'explode', o())).toThrowError(/Unknown action/);
  });

  it('locks edits outside draft and keeps a changed-field audit for drafts', () => {
    const { id, state } = submitted();
    expect(() => updateGuide(state, id, input({ summary: 'Changed' }), o())).toThrowError(/cannot be edited/);
    const c = createGuide(empty(), input(), o());
    const u = updateGuide(c.state, c.entry.id, input({ summary: 'A new summary' }), o());
    expect(u.entry.version).toBe(2);
    expect(u.entry.audit[0]).toMatchObject({ action: 'edited', detail: 'Changed: summary' });
    expect(() => updateGuide(u.state, c.entry.id, input({ summary: 'A new summary' }), o())).toThrowError(/Nothing was changed/);
    expect(() => updateGuide(u.state, c.entry.id, input({ summary: 'again' }), { ...o(), expectedVersion: 1 })).toThrowError(/Someone else/);
  });

  it('rejects a second category with the same title and allows an edit to keep its own', () => {
    const c = createGuide(empty(), input(), o());
    expect(() => createGuide(c.state, input({ title: 'stray animal NUISANCE' }), o())).toThrowError(/already exists/);
    expect(() => updateGuide(c.state, c.entry.id, input({ keywords: 'new' }), o())).not.toThrow();
  });

  it('only deletes drafts', () => {
    const { id, state } = submitted();
    expect(() => deleteGuide(state, id, o())).toThrowError(/Only a draft/);
    const c = createGuide(empty(), input(), o());
    const d = deleteGuide(c.state, c.entry.id, o());
    expect(d.state.entries).toHaveLength(0);
    expect(d.state.deletions[0]).toMatchObject({ action: 'deleted', by: 'Alice' });
  });

  it('withdrawing an official entry hides it from residents', () => {
    const { id, state } = submitted();
    const off = changeGuideStatus(state, id, 'approve', o(bob)).state;
    expect(listOfficialGuides(off).map((g) => g.id)).toEqual([id]);
    const w = changeGuideStatus(off, id, 'withdraw', { ...o(bob), reason: 'Outdated' }).state;
    expect(listOfficialGuides(w)).toEqual([]);
  });
});

describe('resident view', () => {
  it('shows official entries only and hides audit data and people', () => {
    const { state } = createGuide(createSeedState(), input(), o());
    const list = listOfficialGuides(state);
    expect(list.length).toBe(5);
    for (const g of list) {
      expect(g).not.toHaveProperty('audit');
      expect(g).not.toHaveProperty('createdBy');
      expect(g).not.toHaveProperty('status');
    }
  });

  it('searches across title, examples, details and keywords with all words required', () => {
    const state = createSeedState();
    expect(listOfficialGuides(state, { query: 'pothole' }).map((g) => g.id)).toEqual(['road-damage']);
    expect(listOfficialGuides(state, { query: 'MANHOLE cover' }).map((g) => g.id)).toEqual(['drainage']);
    expect(listOfficialGuides(state, { query: 'pothole manhole' })).toEqual([]);
    expect(listOfficialGuides(state, { query: '   ' }).length).toBe(5);
  });

  it('starter entries are general, department-generic and carry no invented contact data', () => {
    const text = JSON.stringify(createSeedState());
    expect(text).not.toMatch(/\d{10}|@|https?:/);
  });

  it('computes readiness from ticked details and ignores bad indexes', () => {
    const g = { requiredDetails: ['a', 'b', 'c'] };
    expect(getReadiness(g, [])).toMatchObject({ done: 0, total: 3, ready: false, missing: 3 });
    expect(getReadiness(g, [0, 0, 9, -1, 'x'])).toMatchObject({ done: 1, missing: 2 });
    expect(getReadiness(g, [0, 1, 2]).ready).toBe(true);
    expect(getReadiness({ requiredDetails: [] }, []).ready).toBe(false);
  });
});

describe('storage', () => {
  let storage;
  beforeEach(() => { storage = makeStorage(); });

  it('seeds on first load and round-trips changes', () => {
    expect(loadGuideState(storage).entries.length).toBe(5);
    const c = createGuide(createSeedState(), input(), o());
    saveGuideState(c.state, storage);
    expect(loadGuideState(storage).entries.some((e) => e.id === c.entry.id)).toBe(true);
  });

  it('reports corrupt and unwritable storage clearly', () => {
    storage.setItem(GUIDE_STORAGE_KEY, 'nope');
    expect(() => loadGuideState(storage)).toThrowError(/could not be read/);
    expect(() => saveGuideState(createSeedState(), { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toThrowError(/could not be saved/);
  });

  it('drops malformed entries on migrate', () => {
    const s = migrateGuideState({ entries: [null, { id: 1 }, { id: 'x', title: 't', status: 'official', examples: [], requiredDetails: [] }, { id: 'y', title: 't', status: 'bad', examples: [], requiredDetails: [] }] });
    expect(s.entries.map((e) => e.id)).toEqual(['x']);
  });
});
