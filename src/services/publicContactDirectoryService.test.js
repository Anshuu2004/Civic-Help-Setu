import { describe, it, expect, beforeEach } from 'vitest';
import {
  CONTACT_DIRECTORY_STORAGE_KEY,
  CONTACT_STATES,
  ContactDirectoryError,
  VERIFICATION_MAX_AGE_DAYS,
  changeContactState,
  createContact,
  createSeedState,
  deleteContact,
  findDuplicateContact,
  getVerificationStatus,
  listEditorContacts,
  listPublicContacts,
  loadContactDirectory,
  migrateContactDirectoryState,
  normalizeContactInput,
  normalizePhone,
  saveContactDirectory,
  updateContact,
  validateContactFields,
} from './publicContactDirectoryService.js';
import { PermissionDeniedError } from './accessControl.js';

const NOW = new Date('2026-12-09T10:00:00Z');
const admin = { id: 'a1', username: 'Test Editor', role: 'admin' };
const citizen = { id: 'c1', username: 'Citizen', role: 'citizen' };

const input = (over = {}) => ({
  name: 'Test water helpline',
  category: 'helpline',
  department: 'Test Water Board',
  jurisdiction: 'Test City',
  phone: '1800 111 2222',
  email: '',
  website: '',
  hours: '9 am to 5 pm',
  sourceName: 'Test Water Board contact page',
  sourceUrl: 'https://example.org/water/contact',
  lastVerifiedAt: '2026-12-01',
  note: '',
  ...over,
});

const makeStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

const empty = () => ({ schemaVersion: 1, records: [] });
const opts = (actor = admin) => ({ actor, now: NOW });

describe('validateContactFields', () => {
  it('accepts a complete entry', () => {
    expect(validateContactFields(normalizeContactInput(input()), NOW)).toEqual({ isValid: true, errors: {} });
  });

  it('reports every missing required field with a plain message', () => {
    const { isValid, errors } = validateContactFields(normalizeContactInput({}), NOW);
    expect(isValid).toBe(false);
    for (const key of ['name', 'category', 'department', 'jurisdiction', 'contact', 'sourceName', 'sourceUrl', 'lastVerifiedAt']) {
      expect(errors[key], key).toBeTruthy();
    }
  });

  it('rejects malformed phone, email and website values', () => {
    const { errors } = validateContactFields(normalizeContactInput(input({ phone: 'call me', email: 'not-an-email', website: 'javascript:alert(1)' })), NOW);
    expect(errors.phone).toBeTruthy();
    expect(errors.email).toBeTruthy();
    expect(errors.website).toBeTruthy();
  });

  it('requires an http(s) official source link', () => {
    expect(validateContactFields(normalizeContactInput(input({ sourceUrl: 'ftp://example.org/x' })), NOW).errors.sourceUrl).toBeTruthy();
    expect(validateContactFields(normalizeContactInput(input({ sourceUrl: 'https://user:pw@example.org/x' })), NOW).errors.sourceUrl).toBeTruthy();
  });

  it('rejects impossible and future verification dates', () => {
    expect(validateContactFields(normalizeContactInput(input({ lastVerifiedAt: '2026-02-31' })), NOW).errors.lastVerifiedAt).toBeTruthy();
    expect(validateContactFields(normalizeContactInput(input({ lastVerifiedAt: '2027-01-01' })), NOW).errors.lastVerifiedAt).toMatch(/future/);
    expect(validateContactFields(normalizeContactInput(input({ lastVerifiedAt: '01/12/2026' })), NOW).errors.lastVerifiedAt).toBeTruthy();
  });

  it('strips markup from text fields', () => {
    const fields = normalizeContactInput(input({ name: '<script>alert(1)</script>Helpline <b>One</b>' }));
    expect(fields.name).not.toContain('<');
    expect(fields.name).toContain('Helpline');
  });
});

describe('duplicate detection', () => {
  it('matches the same phone number written differently within one jurisdiction', () => {
    const { state } = createContact(empty(), input(), opts());
    const dup = findDuplicateContact(state.records, normalizeContactInput(input({ phone: '1800-111-2222' })));
    expect(dup.field).toBe('phone');
    expect(normalizePhone('1800-111-2222')).toBe('18001112222');
  });

  it('does not flag the same number in a different jurisdiction', () => {
    const { state } = createContact(empty(), input(), opts());
    expect(findDuplicateContact(state.records, normalizeContactInput(input({ jurisdiction: 'Other City' })))).toBeNull();
  });

  it('refuses to create a duplicate and names the existing entry', () => {
    const { state } = createContact(empty(), input(), opts());
    expect(() => createContact(state, input({ name: 'Another name' }), opts())).toThrowError(/already lists this phone/);
    try {
      createContact(state, input({ name: 'Another name' }), opts());
    } catch (err) {
      expect(err).toBeInstanceOf(ContactDirectoryError);
      expect(err.code).toBe('ERR_DUPLICATE');
    }
  });

  it('matches email case-insensitively and website by host and path', () => {
    const { state } = createContact(empty(), input({ phone: '', email: 'Help@Example.org', website: 'https://example.org/help/' }), opts());
    expect(findDuplicateContact(state.records, normalizeContactInput(input({ phone: '', email: 'help@example.org' }))).field).toBe('email');
    expect(findDuplicateContact(state.records, normalizeContactInput(input({ phone: '', email: 'x@example.org', website: 'https://EXAMPLE.org/help' }))).field).toBe('website');
  });
});

describe('editing rules and permissions', () => {
  it('creates a draft with a first history entry', () => {
    const { record } = createContact(empty(), input(), opts());
    expect(record.state).toBe(CONTACT_STATES.DRAFT);
    expect(record.version).toBe(1);
    expect(record.history).toHaveLength(1);
    expect(record.history[0]).toMatchObject({ action: 'created', by: 'Test Editor' });
  });

  it('denies every write to citizens and signed-out visitors', () => {
    const { state, record } = createContact(empty(), input(), opts());
    for (const actor of [citizen, null, undefined, { role: 'Admin' }, { role: ['admin'] }]) {
      expect(() => createContact(state, input({ phone: '1800 999 8888' }), { actor, now: NOW }), String(actor?.role)).toThrow(PermissionDeniedError);
      expect(() => updateContact(state, record.id, input({ name: 'x' }), { actor, now: NOW })).toThrow(PermissionDeniedError);
      expect(() => changeContactState(state, record.id, 'publish', { actor, now: NOW })).toThrow(PermissionDeniedError);
      expect(() => deleteContact(state, record.id, { actor })).toThrow(PermissionDeniedError);
      expect(() => listEditorContacts(state, actor)).toThrow(PermissionDeniedError);
    }
  });

  it('records a field-by-field change history on edit and bumps the version', () => {
    const created = createContact(empty(), input(), opts());
    const { record } = updateContact(created.state, created.record.id, input({ phone: '1800 111 3333', hours: '24 hours' }), opts());
    expect(record.version).toBe(2);
    expect(record.history[0].action).toBe('edited');
    expect(record.history[0].changes.map((c) => c.field).sort()).toEqual(['hours', 'phone']);
    expect(record.history[0].changes.find((c) => c.field === 'phone')).toMatchObject({ from: '1800 111 2222', to: '1800 111 3333' });
    expect(record.history).toHaveLength(2);
  });

  it('refuses an edit that changes nothing and a stale expectedVersion', () => {
    const created = createContact(empty(), input(), opts());
    expect(() => updateContact(created.state, created.record.id, input(), opts())).toThrowError(/Nothing was changed/);
    const edited = updateContact(created.state, created.record.id, input({ hours: 'Open all day' }), opts());
    expect(() => updateContact(edited.state, created.record.id, input({ hours: 'Closed' }), { ...opts(), expectedVersion: 1 })).toThrowError(/Someone else changed/);
    expect(() => updateContact(edited.state, 'missing', input(), opts())).toThrowError(/no longer exists/);
  });

  it('allows an edit to keep its own phone number (not a duplicate of itself)', () => {
    const created = createContact(empty(), input(), opts());
    expect(() => updateContact(created.state, created.record.id, input({ note: 'Updated note' }), opts())).not.toThrow();
  });

  it('bounds the history length', () => {
    let { state, record } = createContact(empty(), input(), opts());
    for (let i = 0; i < 70; i += 1) {
      ({ state, record } = updateContact(state, record.id, input({ note: `Note ${i}` }), opts()));
    }
    expect(record.history.length).toBe(50);
    expect(record.version).toBe(71);
  });
});

describe('publication', () => {
  it('publishes, withdraws and republishes, recording each step', () => {
    const created = createContact(empty(), input(), opts());
    const published = changeContactState(created.state, created.record.id, 'publish', opts());
    expect(published.record.state).toBe('published');
    const withdrawn = changeContactState(published.state, created.record.id, 'withdraw', opts());
    expect(withdrawn.record.state).toBe('withdrawn');
    const again = changeContactState(withdrawn.state, created.record.id, 'publish', opts());
    expect(again.record.history.map((h) => h.action).slice(0, 3)).toEqual(['published', 'withdrawn', 'published']);
  });

  it('refuses invalid transitions and unknown actions', () => {
    const created = createContact(empty(), input(), opts());
    expect(() => changeContactState(created.state, created.record.id, 'withdraw', opts())).toThrow(ContactDirectoryError);
    expect(() => changeContactState(created.state, created.record.id, 'explode', opts())).toThrowError(/Unknown action/);
    const published = changeContactState(created.state, created.record.id, 'publish', opts());
    expect(() => changeContactState(published.state, created.record.id, 'publish', opts())).toThrow(ContactDirectoryError);
  });

  it('refuses to publish an entry whose verification is older than the limit', () => {
    const created = createContact(empty(), input(), opts());
    const later = new Date(NOW.getTime() + (VERIFICATION_MAX_AGE_DAYS + 5) * 86400000);
    try {
      changeContactState(created.state, created.record.id, 'publish', { actor: admin, now: later });
      throw new Error('should have thrown');
    } catch (err) {
      expect(err.code).toBe('ERR_STALE');
    }
  });

  it('never lets a published entry be deleted directly', () => {
    const created = createContact(empty(), input(), opts());
    const published = changeContactState(created.state, created.record.id, 'publish', opts());
    expect(() => deleteContact(published.state, created.record.id, { actor: admin })).toThrowError(/Withdraw/);
    const withdrawn = changeContactState(published.state, created.record.id, 'withdraw', opts());
    expect(deleteContact(withdrawn.state, created.record.id, { actor: admin }).state.records).toHaveLength(0);
  });
});

describe('public view', () => {
  const build = () => {
    let state = empty();
    const a = createContact(state, input(), opts());
    state = changeContactState(a.state, a.record.id, 'publish', opts()).state;
    const b = createContact(state, input({ name: 'Draft office', category: 'office', phone: '0000 000', email: 'draft@example.org' }), opts());
    state = b.state;
    const c = createContact(state, input({ name: 'Zeta escalation', category: 'escalation', phone: '', email: 'esc@example.org' }), opts());
    state = changeContactState(c.state, c.record.id, 'publish', opts()).state;
    return state;
  };

  it('shows published entries only and never leaks history or drafts', () => {
    const list = listPublicContacts(build(), { now: NOW });
    expect(list.map((r) => r.name)).toEqual(['Test water helpline', 'Zeta escalation']);
    for (const item of list) {
      expect(item).not.toHaveProperty('history');
      expect(item).not.toHaveProperty('state');
      expect(item.verification).toBe('verified');
    }
  });

  it('filters by category and by text, including phone digits', () => {
    const state = build();
    expect(listPublicContacts(state, { category: 'escalation', now: NOW })).toHaveLength(1);
    expect(listPublicContacts(state, { query: 'zeta', now: NOW })).toHaveLength(1);
    expect(listPublicContacts(state, { query: '1800-111', now: NOW }).map((r) => r.name)).toEqual(['Test water helpline']);
    expect(listPublicContacts(state, { query: 'nothing matches this', now: NOW })).toEqual([]);
  });

  it('marks stale and unverified entries', () => {
    const rec = { lastVerifiedAt: '2026-01-01', sourceUrl: 'https://example.org/x' };
    expect(getVerificationStatus(rec, NOW)).toBe('stale');
    expect(getVerificationStatus({ ...rec, lastVerifiedAt: '2026-12-01' }, NOW)).toBe('verified');
    expect(getVerificationStatus({ ...rec, sourceUrl: '' }, NOW)).toBe('unverified');
    expect(getVerificationStatus({}, NOW)).toBe('unverified');
  });

  it('lets an editor see everything, newest first', () => {
    expect(listEditorContacts(build(), admin)).toHaveLength(3);
  });
});

describe('storage', () => {
  let storage;
  beforeEach(() => { storage = makeStorage(); });

  it('seeds clearly synthetic sample entries on first load', () => {
    const state = loadContactDirectory(storage);
    expect(state.records.length).toBeGreaterThan(0);
    expect(state.records.every((r) => r.synthetic === true)).toBe(true);
    expect(JSON.stringify(state)).not.toMatch(/\.gov\.in|\.nic\.in/);
  });

  it('round-trips a saved state', () => {
    const created = createContact(createSeedState(), input(), opts());
    saveContactDirectory(created.state, storage);
    expect(loadContactDirectory(storage).records.some((r) => r.id === created.record.id)).toBe(true);
  });

  it('reports corrupt storage and missing storage as readable errors', () => {
    storage.setItem(CONTACT_DIRECTORY_STORAGE_KEY, '{not json');
    expect(() => loadContactDirectory(storage)).toThrowError(/could not be read/);
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(() => saveContactDirectory(createSeedState(), full)).toThrowError(/could not be saved/);
  });

  it('drops malformed records when migrating', () => {
    const state = migrateContactDirectoryState({ records: [null, { id: 5 }, { id: 'ok', state: 'published' }, { id: 'bad', state: 'weird' }] });
    expect(state.records.map((r) => r.id)).toEqual(['ok']);
    expect(migrateContactDirectoryState(undefined).records).toEqual([]);
  });
});
