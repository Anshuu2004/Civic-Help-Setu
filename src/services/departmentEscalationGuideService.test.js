import { describe, it, expect } from 'vitest';
import {
  GUIDE_STATE_KEY,
  GuideError,
  MAX_VERIFICATION_AGE_DAYS,
  SAMPLE_DEPARTMENTS,
  createGuideStore,
  formatOfficeHours,
  officeStatus,
  toGuideView,
  validateDepartment,
  verificationStatus,
} from './departmentEscalationGuideService.js';

const NOW = new Date('2026-12-09T05:00:00Z'); // Wednesday 10:30 IST
const admin = { role: 'admin' };
const editor = { role: 'editor' };
const viewer = { role: 'viewer' };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

const rec = (over = {}) => ({
  id: 'roads_dept',
  name: 'Roads Department',
  jurisdiction: 'Example Ward',
  sourceUrl: 'https://example.gov.in/roads',
  lastVerified: '2026-11-20',
  officeHours: { days: [1, 2, 3, 4, 5], open: '10:00', close: '17:00', closedDates: [] },
  channels: [
    { type: 'portal', label: 'Portal', value: 'https://example.gov.in/p' },
    { type: 'phone', label: 'Helpline', value: '1800 000 0009' },
    { type: 'email', label: 'Mailbox', value: 'x@example.gov.in' },
    { type: 'office', label: 'Desk', value: 'Room 4' },
  ],
  steps: [
    { level: 1, title: 'Complaint cell', officeRole: 'Cell officer', responseDays: 7, requiredReferenceFields: ['complaint_reference'] },
    { level: 2, title: 'Appeal', officeRole: 'Chief', responseDays: 30, requiredReferenceFields: ['complaint_reference', 'previous_level_reference'] },
  ],
  ...over,
});

describe('validateDepartment', () => {
  it('accepts a good record and the samples', () => {
    expect(validateDepartment(rec())).toEqual([]);
    SAMPLE_DEPARTMENTS.forEach((d) => expect(validateDepartment(d)).toEqual([]));
  });

  it.each([
    ['non-object', null],
    ['bad id', rec({ id: 'Bad Id' })],
    ['html in name', rec({ name: '<b>x</b>' })],
    ['short name', rec({ name: 'ab' })],
    ['http source', rec({ sourceUrl: 'http://example.gov.in/x' })],
    ['foreign source', rec({ sourceUrl: 'https://example.com/x' })],
    ['impossible date', rec({ lastVerified: '2026-02-30' })],
    ['no hours', rec({ officeHours: undefined })],
    ['bad day', rec({ officeHours: { days: [0], open: '10:00', close: '17:00' } })],
    ['duplicate day', rec({ officeHours: { days: [1, 1], open: '10:00', close: '17:00' } })],
    ['open after close', rec({ officeHours: { days: [1], open: '17:00', close: '10:00' } })],
    ['bad time', rec({ officeHours: { days: [1], open: '25:00', close: '26:00' } })],
    ['bad closed date', rec({ officeHours: { days: [1], open: '10:00', close: '17:00', closedDates: ['x'] } })],
    ['no channels', rec({ channels: [] })],
    ['bad channel type', rec({ channels: [{ type: 'fax', label: 'Fax', value: '123456' }] })],
    ['portal not official', rec({ channels: [{ type: 'portal', label: 'P', value: 'https://example.com' }] })],
    ['bad email', rec({ channels: [{ type: 'email', label: 'E', value: 'nope' }] })],
    ['bad phone', rec({ channels: [{ type: 'phone', label: 'P', value: 'call me' }] })],
    ['no steps', rec({ steps: [] })],
    ['nine steps', rec({ steps: Array.from({ length: 9 }, (_, i) => ({ level: i + 1, title: 'Step', officeRole: 'Role', responseDays: 1, requiredReferenceFields: ['category'] })) })],
    ['step out of order', rec({ steps: [{ level: 2, title: 'Step', officeRole: 'Role', responseDays: 1, requiredReferenceFields: ['category'] }] })],
    ['zero response days', rec({ steps: [{ level: 1, title: 'Step', officeRole: 'Role', responseDays: 0, requiredReferenceFields: ['category'] }] })],
    ['unknown reference field (personal data)', rec({ steps: [{ level: 1, title: 'Step', officeRole: 'Role', responseDays: 5, requiredReferenceFields: ['aadhaar_number'] }] })],
    ['empty reference fields', rec({ steps: [{ level: 1, title: 'Step', officeRole: 'Role', responseDays: 5, requiredReferenceFields: [] }] })],
  ])('rejects %s', (_n, r) => {
    expect(validateDepartment(r).length).toBeGreaterThan(0);
  });
});

describe('verificationStatus', () => {
  it('is sample, unverified, stale or verified', () => {
    expect(verificationStatus(SAMPLE_DEPARTMENTS[0], NOW)).toBe('sample');
    expect(verificationStatus(rec({ sourceUrl: '' }), NOW)).toBe('unverified');
    expect(verificationStatus(rec({ lastVerified: '' }), NOW)).toBe('unverified');
    expect(verificationStatus(rec({ lastVerified: '2027-01-01' }), NOW)).toBe('unverified');
    expect(verificationStatus(rec(), NOW)).toBe('verified');
  });

  it('flips to stale just after the age limit', () => {
    const edge = new Date(NOW.getTime() - MAX_VERIFICATION_AGE_DAYS * 86400000).toISOString().slice(0, 10);
    const over = new Date(NOW.getTime() - (MAX_VERIFICATION_AGE_DAYS + 1) * 86400000).toISOString().slice(0, 10);
    expect(verificationStatus(rec({ lastVerified: edge }), NOW)).toBe('verified');
    expect(verificationStatus(rec({ lastVerified: over }), NOW)).toBe('stale');
  });
});

describe('office hours', () => {
  const h = rec().officeHours;
  it('formats ranges and lists', () => {
    expect(formatOfficeHours(h)).toBe('Monday to Friday, 10:00 to 17:00 IST');
    expect(formatOfficeHours({ ...h, days: [1, 3, 6] })).toBe('Monday, Wednesday, Saturday, 10:00 to 17:00 IST');
    expect(formatOfficeHours({ ...h, days: [7] })).toBe('Sunday, 10:00 to 17:00 IST');
  });

  it('is open during hours and closed at the boundaries', () => {
    expect(officeStatus(h, NOW)).toEqual({ open: true, text: 'Open now until 17:00 IST' });
    expect(officeStatus(h, new Date('2026-12-09T04:30:00Z')).open).toBe(true); // 10:00 IST opens
    expect(officeStatus(h, new Date('2026-12-09T04:29:00Z')).text).toBe('Closed now. Opens today at 10:00 IST');
    expect(officeStatus(h, new Date('2026-12-09T11:30:00Z')).open).toBe(false); // 17:00 IST closes
  });

  it('finds the next opening day over a weekend and across the IST date line', () => {
    const fri = new Date('2026-12-11T12:00:00Z'); // Friday 17:30 IST
    expect(officeStatus(h, fri).text).toBe('Closed now. Next opens Monday 2026-12-14 at 10:00 IST');
    const lateUtc = new Date('2026-12-09T19:00:00Z'); // Thursday 00:30 IST
    expect(officeStatus(h, lateUtc).text).toBe('Closed now. Opens today at 10:00 IST');
  });

  it('respects closed dates and an office that never opens', () => {
    expect(officeStatus({ ...h, closedDates: ['2026-12-09'] }, NOW).text).toBe('Closed now. Next opens Thursday 2026-12-10 at 10:00 IST');
    const closed = Array.from({ length: 15 }, (_, i) => new Date(NOW.getTime() + i * 86400000).toISOString().slice(0, 10));
    expect(officeStatus({ ...h, days: [1, 2, 3, 4, 5, 6, 7], closedDates: closed.slice(0, 15) }, NOW).text).toMatch(/No opening day/);
  });
});

describe('toGuideView', () => {
  it('withholds channels for unverified records and keeps them otherwise', () => {
    expect(toGuideView(rec({ sourceUrl: '' }), NOW)).toMatchObject({ channels: [], channelsWithheld: true, verification: 'unverified' });
    const v = toGuideView(rec(), NOW);
    expect(v.channels).toHaveLength(4);
    expect(v.steps[1].requiredReferenceFields.map((f) => f.label)).toContain('Reference given at the previous escalation level');
    expect(v.officeNow.open).toBe(true);
  });

  it('returns copies', () => {
    const d = rec();
    toGuideView(d, NOW).channels[0].label = 'x';
    expect(d.channels[0].label).toBe('Portal');
  });
});

describe('store', () => {
  it('shows citizens only published records and staff everything', () => {
    const s = createGuideStore(mem());
    s.saveDraft(rec(), editor, NOW);
    expect(s.list(viewer, NOW).map((v) => v.id)).toEqual(['sample_water_supply', 'sample_solid_waste']);
    expect(s.list(null, NOW).length).toBe(2);
    expect(s.list(editor, NOW).map((v) => v.id)).toContain('roads_dept');
  });

  it('lets only editors and admins save, and records refusals', () => {
    const s = createGuideStore(mem());
    expect(() => s.saveDraft(rec(), viewer, NOW)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() => s.saveDraft(rec(), null, NOW)).toThrow(GuideError);
    expect(() => s.saveDraft(rec({ name: '' }), editor, NOW)).toThrowError(expect.objectContaining({ code: 'INVALID' }));
    expect(s.getAudit().map((a) => a.outcome)).toEqual(['refused_forbidden', 'refused_forbidden', 'refused_invalid']);
    expect(s.getAudit()[1].actorRole).toBe('unknown');
  });

  it('never lets a saved record claim to be sample data, and keeps edited samples as samples', () => {
    const s = createGuideStore(mem());
    expect(() => s.saveDraft(rec({ synthetic: true }), editor, NOW)).toThrowError(expect.objectContaining({ code: 'INVALID' }));
    s.saveDraft({ ...SAMPLE_DEPARTMENTS[0], name: 'Sample Water Supply Dept' }, editor, NOW);
    const v = s.list(editor, NOW).find((x) => x.id === 'sample_water_supply');
    expect(v.verification).toBe('sample');
    expect(v.published).toBe(false);
  });

  it('publishes only for an admin and only a verified record', () => {
    const s = createGuideStore(mem());
    s.saveDraft(rec({ sourceUrl: '', lastVerified: '' }), editor, NOW);
    expect(() => s.publish('roads_dept', editor, NOW)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() => s.publish('roads_dept', admin, NOW)).toThrowError(expect.objectContaining({ code: 'NOT_VERIFIED' }));
    expect(() => s.publish('sample_water_supply', admin, NOW)).toThrowError(expect.objectContaining({ code: 'NOT_VERIFIED' }));
    expect(() => s.publish('missing_one', admin, NOW)).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
    s.recordVerification('roads_dept', { sourceUrl: 'https://example.gov.in/roads', lastVerified: '2026-12-01' }, editor, NOW);
    expect(s.publish('roads_dept', admin, NOW).published).toBe(true);
    expect(s.list(viewer, NOW).map((v) => v.id)).toContain('roads_dept');
    expect(s.unpublish('roads_dept', admin, NOW).published).toBe(false);
    expect(() => s.unpublish('roads_dept', editor, NOW)).toThrow(GuideError);
  });

  it('refuses to publish a record whose verification has gone stale', () => {
    const s = createGuideStore(mem());
    s.saveDraft(rec({ lastVerified: '2026-12-01' }), editor, NOW);
    s.publish('roads_dept', admin, NOW);
    const later = new Date(NOW.getTime() + 200 * 86400000);
    expect(s.list(viewer, later).find((v) => v.id === 'roads_dept').verification).toBe('stale');
    expect(() => s.publish('roads_dept', admin, later)).toThrowError(expect.objectContaining({ code: 'NOT_VERIFIED' }));
  });

  it('validates verification input and unpublishes the record when verification changes', () => {
    const s = createGuideStore(mem());
    s.saveDraft(rec(), editor, NOW);
    s.publish('roads_dept', admin, NOW);
    expect(() => s.recordVerification('roads_dept', { sourceUrl: 'https://example.com', lastVerified: '2026-12-01' }, editor, NOW)).toThrowError(expect.objectContaining({ code: 'INVALID' }));
    expect(() => s.recordVerification('roads_dept', { sourceUrl: 'https://example.gov.in/x', lastVerified: '2027-06-01' }, editor, NOW)).toThrowError(expect.objectContaining({ code: 'INVALID' }));
    expect(() => s.recordVerification('roads_dept', { sourceUrl: 'https://example.gov.in/x', lastVerified: 'x' }, editor, NOW)).toThrow(GuideError);
    expect(() => s.recordVerification('nope_dept', { sourceUrl: 'https://example.gov.in/x', lastVerified: '2026-12-01' }, editor, NOW)).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(() => s.recordVerification('roads_dept', { sourceUrl: 'https://example.gov.in/x', lastVerified: '2026-12-01' }, viewer, NOW)).toThrow(GuideError);
    const v = s.recordVerification('roads_dept', { sourceUrl: 'https://example.gov.in/x', lastVerified: '2026-12-02' }, editor, NOW);
    expect(v.published).toBe(false);
    expect(v.lastVerified).toBe('2026-12-02');
  });

  it('turns a sample into a real record only through a verification', () => {
    const s = createGuideStore(mem());
    const v = s.recordVerification('sample_solid_waste', { sourceUrl: 'https://example.gov.in/swm', lastVerified: '2026-12-05' }, editor, NOW);
    expect(v.verification).toBe('verified');
  });

  it('keeps an audit trail with sequence numbers and no personal data', () => {
    const s = createGuideStore(mem());
    s.saveDraft(rec(), editor, NOW);
    s.publish('roads_dept', admin, NOW).published;
    const audit = s.getAudit();
    expect(audit.map((a) => a.action)).toEqual(['draft_saved', 'published']);
    expect(audit.map((a) => a.seq)).toEqual([1, 2]);
    expect(Object.keys(audit[0]).sort()).toEqual(['action', 'actorRole', 'at', 'departmentId', 'outcome', 'seq']);
  });

  it('persists, ignores corrupt or invalid stored state, survives blocked storage, caps the audit', () => {
    const storage = mem();
    const a = createGuideStore(storage);
    a.saveDraft(rec(), editor, NOW);
    expect(createGuideStore(storage).list(editor, NOW).map((v) => v.id)).toContain('roads_dept');
    storage.setItem(GUIDE_STATE_KEY, '{oops');
    expect(createGuideStore(storage).list(editor, NOW).length).toBe(2);
    storage.setItem(GUIDE_STATE_KEY, JSON.stringify({ departments: [{ id: 'x' }], audit: [] }));
    expect(createGuideStore(storage).list(editor, NOW).length).toBe(2);
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } };
    expect(createGuideStore(broken).saveDraft(rec(), editor, NOW).id).toBe('roads_dept');
    const s = createGuideStore(mem());
    for (let i = 0; i < 230; i += 1) { try { s.publish('nope_dept', viewer, NOW); } catch { /* expected */ } }
    expect(s.getAudit().length).toBe(200);
    expect(s.getAudit()[199].seq).toBe(230);
  });

  it('getRaw and reset work on copies', () => {
    const s = createGuideStore(mem());
    s.getRaw('sample_water_supply').name = 'changed';
    expect(s.getRaw('sample_water_supply').name).toBe('Sample Water Supply Department');
    expect(s.getRaw('zzz_none')).toBeNull();
    s.saveDraft(rec(), editor, NOW);
    s.reset();
    expect(s.list(editor, NOW).length).toBe(2);
    expect(s.getAudit()).toEqual([]);
  });
});
