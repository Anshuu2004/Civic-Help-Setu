import { describe, it, expect } from 'vitest';
import {
  ASSET_TYPE_DEFECTS,
  REPAIR_CREWS,
  applyCitizenAction,
  applyStaffAction,
  auditChainIntact,
  createIntakeRecord,
  findPersonalData,
  isOverdue,
  mergeDuplicateRecords,
  normaliseCitizenSubmission,
  reporterHashFor,
  sortForQueue,
  staffPseudonym,
  submissionFingerprint,
  toCitizenView,
  toStaffView,
} from './publicAssetDamageWorkflow.js';
import { createPublicAssetRegistry } from './publicAssetRegistry.js';
import { ASSET_CLASSES, DEFECT_CODES } from './publicAssetDamageService.js';

// All fixtures are SYNTHETIC: invented ids, places, owners and accounts.
const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const HOUR = 3600000;
const SALT = 'test-salt-0123456789';
const registry = createPublicAssetRegistry(
  [
    { assetId: 'T-BEN-1', assetClass: 'bench', label: 'Bench one', lat: 12.97, lng: 77.59, ownerBody: 'municipal_works', jurisdiction: 'Testpur' },
    { assetId: 'T-BEN-2', assetClass: 'bench', label: 'Bench two', lat: 12.97, lng: 77.59011, ownerBody: 'ward_office', jurisdiction: 'Testpur' },
    { assetId: 'T-SHE-1', assetClass: 'shelter', label: 'Shelter', lat: 12.972, lng: 77.592, ownerBody: 'transit_authority', jurisdiction: 'Testpur', nearSensitiveSite: true },
    { assetId: 'T-FIX-1', assetClass: 'public_fixture', label: 'Water post', lat: 12.974, lng: 77.594, ownerBody: 'municipal_works', jurisdiction: 'Testpur' },
    { assetId: 'T-UNK-1', assetClass: 'bench', label: 'Bench, owner unknown', lat: 12.976, lng: 77.596, ownerBody: null, jurisdiction: 'Testpur' },
    { assetId: 'T-OLD-1', assetClass: 'bench', label: 'Removed bench', lat: 12.978, lng: 77.598, ownerBody: 'ward_office', jurisdiction: 'Testpur', status: 'decommissioned' },
    { assetId: 'O-BEN-1', assetClass: 'bench', label: 'Other bench', lat: 13.5, lng: 78.5, ownerBody: 'municipal_works', jurisdiction: 'Otherpur' },
  ],
  { source: 'test' }
);

const reviewer = { type: 'human', id: staffPseudonym('user_reviewer', SALT), role: 'reviewer' };
const supervisor = { type: 'human', id: staffPseudonym('user_supervisor', SALT), role: 'supervisor' };
const supervisor2 = { type: 'human', id: staffPseudonym('user_supervisor_2', SALT), role: 'supervisor' };
const citizenHash = reporterHashFor('user_citizen', SALT);

function form(overrides = {}) {
  return { clientRequestId: 'req-000001', assetClass: 'bench', defects: ['broken_slat'], assetId: 'T-BEN-1', capturedAt: '2026-12-09T09:00:00.000Z', ...overrides };
}

function intake(body = form(), { reportId = 'PAD-0001', openRecords = [], now = NOW, actor = 'user_citizen' } = {}) {
  const checked = normaliseCitizenSubmission(body, { now, registry });
  if (!checked.ok) throw new Error(checked.errors.join(','));
  return createIntakeRecord(checked.value, { reportId, reporterRef: actor, registry, openRecords, now, salt: SALT });
}

const act = (record, action, actor = supervisor, at = NOW + HOUR) => applyStaffAction(record, action, { actor, now: at, registry });

describe('personal data guard', () => {
  it('flags personal keys, media keys and personal-looking values, but not ids', () => {
    expect(findPersonalData({ name: 'A', phone: '1' }).violations).toEqual(['personal_field:name', 'personal_field:phone']);
    expect(findPersonalData({ photo: 'x' }).violations).toEqual(['media_not_accepted:photo']);
    expect(findPersonalData({ reason: 'call 9876543210' }).violations).toContain('personal_value:phone');
    expect(findPersonalData({ reason: 'mail a@b.in' }).violations).toContain('personal_value:email');
    expect(findPersonalData({ reason: '1234 5678 9012' }).violations).toContain('personal_value:aadhaar');
    expect(findPersonalData({ reason: 'ABCDE1234F' }).violations).toContain('personal_value:pan');
    expect(findPersonalData({ nested: { email: 'x' } }).violations).toEqual(['personal_field:email']);
    expect(findPersonalData({ reportId: '123456789012', clientRequestId: '9876543210' }).ok).toBe(true);
    expect(findPersonalData(form()).ok).toBe(true);
  });
});

describe('citizen form contract', () => {
  it('takes the place from a picked registry asset and the type from the citizen', () => {
    const r = normaliseCitizenSubmission(form(), { now: NOW, registry });
    expect(r.ok).toBe(true);
    expect(r.value).toMatchObject({ assetClass: 'bench', assetId: 'T-BEN-1', location: { lat: 12.97, lng: 77.59 }, locationAccuracyM: 5, jurisdiction: 'Testpur', locale: 'en' });
  });

  it('accepts a GPS position with a known area', () => {
    const r = normaliseCitizenSubmission(form({ assetId: undefined, location: { lat: 12.9, lng: 77.5 }, locationAccuracyM: 30, jurisdiction: 'testpur' }), { now: NOW, registry });
    expect(r.ok).toBe(true);
    expect(r.value.jurisdiction).toBe('Testpur');
  });

  it('rejects missing, unknown and inconsistent fields', () => {
    const bad = normaliseCitizenSubmission({ clientRequestId: 'x', defects: ['nope'], capturedAt: '2027-01-01T00:00:00Z', locale: 'fr', extra: 1, location: { lat: 99, lng: 0 } }, { now: NOW, registry });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toEqual(expect.arrayContaining(['unexpected_field:extra', 'clientRequestId', 'assetClass', 'capturedAt', 'locale', 'location', 'locationAccuracyM', 'jurisdiction']));
    expect(normaliseCitizenSubmission(form({ assetClass: 'shelter', defects: ['broken_slat'], assetId: 'T-SHE-1' }), { now: NOW, registry }).errors).toEqual(['defects']);
    expect(normaliseCitizenSubmission(form({ defects: ['graffiti', 'graffiti'] }), { now: NOW, registry }).errors).toEqual(['defects']);
    expect(normaliseCitizenSubmission(form({ defects: [] }), { now: NOW, registry }).errors).toEqual(['defects']);
    expect(normaliseCitizenSubmission(form({ assetId: 'T-OLD-1' }), { now: NOW, registry }).errors).toEqual(['assetId']);
    expect(normaliseCitizenSubmission(form({ assetId: 'T-SHE-1' }), { now: NOW, registry }).errors).toEqual(['assetId_class_mismatch']);
    expect(normaliseCitizenSubmission(form({ capturedAt: '2026-10-01T00:00:00Z' }), { now: NOW, registry }).errors).toEqual(['capturedAt']);
    expect(normaliseCitizenSubmission(form({ assetId: undefined, location: { lat: 12.9, lng: 77.5 }, locationAccuracyM: 30, jurisdiction: 'Nowhere' }), { now: NOW, registry }).errors).toEqual(['jurisdiction']);
    expect(normaliseCitizenSubmission([], { now: NOW, registry }).errors).toEqual(['body']);
  });

  it('marks personal data separately so the API can say what is wrong', () => {
    const r = normaliseCitizenSubmission(form({ phone: '9876543210' }), { now: NOW, registry });
    expect(r).toMatchObject({ ok: false, personalData: true });
  });

  it('offers only service defect codes for every asset type, including public fixtures', () => {
    expect(Object.keys(ASSET_TYPE_DEFECTS).sort()).toEqual([...ASSET_CLASSES].sort());
    for (const list of Object.values(ASSET_TYPE_DEFECTS)) for (const d of list) expect(DEFECT_CODES).toContain(d);
  });

  it('gives the same fingerprint for the same submission and a different one when it changes', () => {
    const a = normaliseCitizenSubmission(form(), { now: NOW, registry }).value;
    const b = normaliseCitizenSubmission(form(), { now: NOW, registry }).value;
    const c = normaliseCitizenSubmission(form({ defects: ['graffiti'] }), { now: NOW, registry }).value;
    expect(submissionFingerprint(a)).toBe(submissionFingerprint(b));
    expect(submissionFingerprint(a)).not.toBe(submissionFingerprint(c));
  });
});

describe('intake through the merged service', () => {
  it('matches the registry, routes by owner and urgency rules, and queues for a human', () => {
    const { record, notifications } = intake(form({ assetClass: 'shelter', defects: ['broken_glass'], assetId: 'T-SHE-1' }));
    expect(record.status).toBe('triage');
    expect(record.intake.match).toMatchObject({ state: 'matched', bestAssetId: 'T-SHE-1' });
    expect(record.routing).toMatchObject({ urgency: 'urgent', route: 'queue.transit_authority', ownerBody: 'transit_authority', slaHours: 24 });
    expect(record.intake.reviewRole).toBe('supervisor');
    expect(record.reporterHash).toBe(citizenHash);
    expect(record.report.media).toMatchObject({ redactionStatus: 'not_applicable' });
    expect(record.audit.map((e) => e.type)).toEqual(['report.submitted', 'review.enqueued', 'report.triaged']);
    expect(auditChainIntact(record.audit)).toBe(true);
    expect(notifications.map((n) => [n.audience, n.type])).toEqual([['reporter', 'report_received'], ['staff', 'new_report']]);
    expect(notifications[0].recipientKey).toBe(`reporter:${citizenHash}`);
    expect(notifications[1].recipientKey).toBe('staff:testpur');
  });

  it('keeps no account id, name or free text in the stored record', () => {
    const { record } = intake();
    const text = JSON.stringify(record);
    expect(text).not.toContain('user_citizen');
    expect(record.report.citizen.noteLength).toBe(0);
  });

  it('flags an unregistered place and sends an unknown owner to the triage queue', () => {
    const gps = intake(form({ assetId: undefined, location: { lat: 12.9, lng: 77.5 }, locationAccuracyM: 20, jurisdiction: 'Testpur' }));
    expect(gps.record.intake.flags).toContain('registry:unregistered');
    expect(gps.record.routing.route).toBe('queue.triage_unassigned');
    const unknown = intake(form({ assetId: 'T-UNK-1' }));
    expect(unknown.record.routing).toMatchObject({ route: 'queue.triage_unassigned', ownerBody: null });
  });

  it('takes the jurisdiction from the registry when a GPS report matches an asset', () => {
    const { record } = intake(form({ assetId: undefined, location: { lat: 13.5, lng: 78.5 }, locationAccuracyM: 10, jurisdiction: 'Testpur' }));
    expect(record.jurisdiction).toBe('Otherpur');
    expect(record.intake.flags).toContain('jurisdiction_from_registry');
  });

  it('finds an open report about the same asset and defect as a possible duplicate', () => {
    const first = intake().record;
    const second = intake(form({ clientRequestId: 'req-000002' }), { reportId: 'PAD-0002', openRecords: [first], now: NOW + HOUR }).record;
    expect(second.intake.flags).toContain('possible_duplicate');
    expect(second.intake.duplicates).toEqual([{ reportId: 'PAD-0001', reason: 'same_asset', sharedDefects: ['broken_slat'] }]);
  });

  it('is deterministic for the same inputs', () => {
    expect(JSON.stringify(intake().record)).toBe(JSON.stringify(intake().record));
  });
});

describe('staff review: approve, correct, reject', () => {
  it('needs a staff reviewer, a written reason, and a supervisor for urgent reports', () => {
    const urgent = intake(form({ assetClass: 'shelter', defects: ['broken_glass'], assetId: 'T-SHE-1' })).record;
    expect(() => act(urgent, { type: 'approve', note: 'confirmed' }, { type: 'human', id: 'citizen', role: 'citizen' })).toThrow(/staff/);
    expect(() => act(urgent, { type: 'approve', note: 'confirmed' }, { type: 'system', id: 'model', role: 'supervisor' })).toThrow(/staff/);
    expect(() => act(urgent, { type: 'approve' })).toThrow(/reason/);
    expect(() => act(urgent, { type: 'approve', note: 'confirmed' }, reviewer)).toThrow(/cannot decide/);
    const { record, notifications } = act(urgent, { type: 'approve', note: 'confirmed on map' });
    expect(record.status).toBe('validated');
    expect(record.version).toBe(2);
    expect(record.review).toMatchObject({ status: 'approved', decidedBy: supervisor.id, decidedRole: 'supervisor' });
    expect(record.repair.dueAt).toBe(new Date(NOW + HOUR + 24 * HOUR).toISOString());
    expect(record.audit.map((e) => e.type).slice(-2)).toEqual(['review.approved', 'report.validated']);
    expect(notifications).toEqual([expect.objectContaining({ audience: 'reporter', type: 'status_changed', status: 'validated', fromStatus: 'triage' })]);
  });

  it('recomputes urgency from the corrected defects with the service rules', () => {
    const r = intake().record;
    expect(r.routing.urgency).toBe('normal');
    expect(() => act(r, { type: 'correct', note: 'same as before', defects: ['broken_slat'] }, reviewer)).toThrow(/nothing was corrected/);
    const { record } = act(r, { type: 'correct', note: 'sharp edge seen on site', defects: ['broken_slat', 'sharp_edge'] }, reviewer);
    expect(record.routing.urgency).toBe('high');
    expect(record.review).toMatchObject({ status: 'corrected', correctedFields: ['defects'] });
    expect(record.validated).toMatchObject({ assetClass: 'bench', defects: ['broken_slat', 'sharp_edge'], ownerBody: 'municipal_works' });
  });

  it('makes staff choose the asset when the registry match is ambiguous', () => {
    const r = intake(form({ assetId: undefined, location: { lat: 12.97, lng: 77.590055 }, locationAccuracyM: 5, jurisdiction: 'Testpur' })).record;
    expect(r.intake.match.state).toBe('ambiguous');
    expect(() => act(r, { type: 'approve', note: 'looks fine' }, reviewer)).toThrow(/ambiguous/);
    const { record } = act(r, { type: 'correct', note: 'it is bench two', assetId: 'T-BEN-2' }, reviewer);
    expect(record.routing).toMatchObject({ ownerBody: 'ward_office', route: 'queue.ward_office' });
    expect(record.report.assetId).toBe('T-BEN-2');
  });

  it('refuses an asset from another jurisdiction in a correction', () => {
    const r = intake().record;
    expect(() => act(r, { type: 'correct', note: 'other bench', assetId: 'O-BEN-1' }, reviewer)).toThrow(/another jurisdiction/);
  });

  it('requires staff to choose the owner when it is unknown', () => {
    const r = intake(form({ assetId: 'T-UNK-1' })).record;
    expect(() => act(r, { type: 'approve', note: 'confirmed' }, reviewer)).toThrow(/owning body is unknown/);
    const { record } = act(r, { type: 'correct', note: 'ward maintains it', ownerBody: 'ward_office' }, reviewer);
    expect(record.routing).toMatchObject({ route: 'queue.ward_office', ownerBody: 'ward_office' });
  });

  it('rejects with a reason stored as a length only', () => {
    const r = intake().record;
    expect(() => act(r, { type: 'reject', reason: 'no' }, reviewer)).toThrow(/reason/);
    const { record } = act(r, { type: 'reject', reason: 'Not a public asset' }, reviewer);
    expect(record.status).toBe('rejected');
    expect(JSON.stringify(record)).not.toContain('Not a public asset');
    expect(record.audit.at(-1).detail).toEqual({ reasonLength: 18 });
  });
});

describe('repair workflow with mandatory human validation', () => {
  it('cannot assign or resolve before a human validated the report', () => {
    const r = intake().record;
    expect(() => act(r, { type: 'assign', crewId: 'crew-mw-1' })).toThrow(/cannot do this/);
    expect(() => act(r, { type: 'resolve', evidenceRef: 'WO/1' })).toThrow(/cannot do this/);
    expect(() => act(r, { type: 'start' })).toThrow(/cannot do this/);
  });

  it('assigns only a crew of the owning body, then tracks progress, resolution and closure', () => {
    let r = act(intake().record, { type: 'approve', note: 'confirmed' }, reviewer).record;
    expect(() => act(r, { type: 'assign', crewId: 'crew-ta-1' })).toThrow(/routed to municipal_works/);
    expect(() => act(r, { type: 'assign', crewId: 'crew-none' })).toThrow(/known repair crew/);
    r = act(r, { type: 'assign', crewId: 'crew-mw-1' }, reviewer).record;
    expect(r.repair).toMatchObject({ crewId: 'crew-mw-1', ownerBody: 'municipal_works' });
    r = act(r, { type: 'start' }, reviewer).record;
    expect(() => act(r, { type: 'progress', stage: 'nope', percent: 10 }, reviewer)).toThrow(/stage/);
    expect(() => act(r, { type: 'progress', stage: 'work_started', percent: 101 }, reviewer)).toThrow(/percent/);
    const progressed = act(r, { type: 'progress', stage: 'work_started', percent: 50 }, reviewer);
    expect(progressed.notifications.map((n) => n.type)).toEqual(['repair_progress']);
    r = progressed.record;
    expect(() => act(r, { type: 'progress', stage: 'work_started', percent: 40 }, reviewer)).toThrow(/backwards/);
    expect(() => act(r, { type: 'resolve' }, reviewer)).toThrow(/evidence/);
    expect(() => act(r, { type: 'resolve', evidenceRef: 'a' }, reviewer)).toThrow(/evidence/);
    const resolved = act(r, { type: 'resolve', evidenceRef: 'WO/2026/0042' }, reviewer);
    r = resolved.record;
    expect(r.status).toBe('resolved');
    expect(r.report.evidenceHashes).toHaveLength(2);
    expect(JSON.stringify(r)).not.toContain('WO/2026/0042');
    expect(resolved.notifications).toEqual([expect.objectContaining({ type: 'status_changed', status: 'resolved' })]);
    r = act(r, { type: 'close' }, reviewer).record;
    expect(r.status).toBe('closed');
    expect(r.report.closedAt).toBeTruthy();
    expect(auditChainIntact(r.audit)).toBe(true);
  });

  it('reopens a closed report for a new repair cycle with a fresh due date', () => {
    let r = act(intake().record, { type: 'approve', note: 'confirmed' }, reviewer).record;
    for (const a of [{ type: 'assign', crewId: 'crew-mw-1' }, { type: 'start' }, { type: 'progress', stage: 'work_completed', percent: 100 }, { type: 'resolve', evidenceRef: 'WO-1' }, { type: 'close' }]) {
      r = act(r, a, reviewer).record;
    }
    expect(() => act(r, { type: 'reopen' }, reviewer)).toThrow(/reason/);
    r = act(r, { type: 'reopen', reason: 'Slat broke again' }, reviewer, NOW + 10 * HOUR).record;
    expect(r.status).toBe('reopened');
    r = act(r, { type: 'assign', crewId: 'crew-mw-2' }, reviewer, NOW + 11 * HOUR).record;
    expect(r.repair).toMatchObject({ crewId: 'crew-mw-2', progress: [], dueAt: new Date(NOW + 11 * HOUR + 240 * HOUR).toISOString() });
  });

  it('marks a report overdue after its due date until it is resolved', () => {
    const r = act(intake().record, { type: 'approve', note: 'confirmed' }, reviewer).record;
    expect(isOverdue(r, NOW + 2 * HOUR)).toBe(false);
    expect(isOverdue(r, NOW + 300 * HOUR)).toBe(true);
    expect(toStaffView(r, { now: NOW + 300 * HOUR }).repair.overdue).toBe(true);
  });

  it('refuses unknown actions', () => {
    expect(() => act(intake().record, { type: 'delete' })).toThrow(/action must be one of/);
  });
});

describe('citizen actions and appeals', () => {
  function resolvedRecord() {
    let r = act(intake().record, { type: 'approve', note: 'confirmed' }, reviewer).record;
    for (const a of [{ type: 'assign', crewId: 'crew-mw-1' }, { type: 'start' }, { type: 'resolve', evidenceRef: 'WO-7' }]) r = act(r, a, reviewer).record;
    return r;
  }

  it('lets only the reporter reopen a resolved report, with a reason', () => {
    const r = resolvedRecord();
    expect(() => applyCitizenAction(r, { type: 'reopen', reason: 'still broken' }, { reporterHash: reporterHashFor('someone_else', SALT), now: NOW })).toThrow(/only the person/);
    expect(() => applyCitizenAction(r, { type: 'reopen', reason: 'no' }, { reporterHash: citizenHash, now: NOW })).toThrow(/reason/);
    const out = applyCitizenAction(r, { type: 'reopen', reason: 'Still broken today' }, { reporterHash: citizenHash, now: NOW + 5 * HOUR });
    expect(out.record.status).toBe('reopened');
    expect(out.notifications.map((n) => [n.audience, n.type])).toEqual([['reporter', 'status_changed'], ['staff', 'citizen_reopened']]);
    expect(out.record.report.history.at(-1).by).toBe('citizen');
  });

  it('never lets a citizen close or resolve, or reopen an unfinished repair', () => {
    expect(() => applyCitizenAction(resolvedRecord(), { type: 'close', reason: 'done now' }, { reporterHash: citizenHash, now: NOW })).toThrow(/reopen or appeal/);
    expect(() => applyCitizenAction(intake().record, { type: 'reopen', reason: 'still broken' }, { reporterHash: citizenHash, now: NOW })).toThrow(/cannot do this/);
  });

  it('runs an appeal of a rejection through a different staff member', () => {
    let r = act(intake().record, { type: 'reject', reason: 'Not a public asset' }, supervisor).record;
    const appealed = applyCitizenAction(r, { type: 'appeal', reason: 'It is a public bench' }, { reporterHash: citizenHash, now: NOW + 2 * HOUR });
    r = appealed.record;
    expect(r.review.appeal).toMatchObject({ status: 'open' });
    expect(appealed.notifications.map((n) => n.type)).toEqual(['appeal_opened']);
    expect(() => applyCitizenAction(r, { type: 'appeal', reason: 'again please' }, { reporterHash: citizenHash, now: NOW })).toThrow(/already appealed/);
    expect(() => act(r, { type: 'resolve_appeal', outcome: 'overturn' }, supervisor)).toThrow(/different person/);
    expect(() => act(r, { type: 'resolve_appeal', outcome: 'maybe' }, supervisor2)).toThrow(/uphold or overturn/);
    const decided = act(r, { type: 'resolve_appeal', outcome: 'overturn' }, supervisor2, NOW + 3 * HOUR);
    expect(decided.record.status).toBe('triage');
    expect(decided.record.review).toMatchObject({ status: 'pending', appeal: { status: 'overturned' } });
    expect(decided.notifications.map((n) => n.type)).toEqual(['status_changed', 'appeal_decided']);
  });
});

describe('duplicate merge', () => {
  it('merges a duplicate into the primary with the service merge and tells the duplicate reporter', () => {
    const first = intake().record;
    const second = intake(form({ clientRequestId: 'req-000002' }), { reportId: 'PAD-0002', openRecords: [first], actor: 'user_other' }).record;
    const out = mergeDuplicateRecords(first, second, { actor: reviewer, now: NOW + HOUR });
    expect(out.primary.report.mergedFrom).toEqual(['PAD-0002']);
    expect(out.duplicate.status).toBe('duplicate_merged');
    expect(out.duplicate.report.mergedInto).toBe('PAD-0001');
    expect(out.primary.version).toBe(2);
    expect(out.notifications).toEqual([expect.objectContaining({ reportId: 'PAD-0002', type: 'status_changed', status: 'duplicate_merged', recipientKey: `reporter:${reporterHashFor('user_other', SALT)}` })]);
    expect(() => mergeDuplicateRecords(first, first, { actor: reviewer, now: NOW })).toThrow();
    const other = intake(form({ assetId: 'O-BEN-1' }), { reportId: 'PAD-0003' }).record;
    expect(() => mergeDuplicateRecords(first, other, { actor: reviewer, now: NOW })).toThrow(/same jurisdiction/);
    expect(() => mergeDuplicateRecords(first, second, { actor: { type: 'human', id: 'citizen', role: 'citizen' }, now: NOW })).toThrow(/staff/);
  });
});

describe('views', () => {
  it('gives staff the place and checks but no reporter reference or media', () => {
    const view = toStaffView(intake().record, { now: NOW });
    expect(view).not.toHaveProperty('reporterHash');
    expect(JSON.stringify(view)).not.toContain(citizenHash);
    expect(view.media).toEqual({ accepted: false, redactionStatus: 'not_applicable', staffMayView: true, blockedReason: null });
    expect(view.location).toEqual({ lat: 12.97, lng: 77.59 });
    expect(view.allowedActions).toEqual(['approve', 'correct', 'reject']);
    expect(view.auditChainIntact).toBe(true);
  });

  it('detects an edited audit trail', () => {
    const r = intake().record;
    const tampered = { ...r, audit: r.audit.map((e, i) => (i === 0 ? { ...e, detail: { ...e.detail, defectCount: 5 } } : e)) };
    expect(toStaffView(tampered, { now: NOW }).auditChainIntact).toBe(false);
    expect(auditChainIntact(r.audit.slice(1))).toBe(false);
  });

  it('gives the citizen the public view with an approximate place only', () => {
    const view = toCitizenView(intake().record, { now: NOW });
    expect(view).toMatchObject({ reportRef: 'PAD-0001', status: 'triage', approxLocation: { lat: 12.97, lng: 77.59 }, canReopen: false, canAppeal: false });
    expect(view).not.toHaveProperty('location');
    expect(view).not.toHaveProperty('reporterHash');
  });

  it('orders the staff queue by urgency, then age', () => {
    const items = [
      { reportId: 'a', urgency: 'low', submittedAt: '2026-12-01T00:00:00Z' },
      { reportId: 'b', urgency: 'urgent', submittedAt: '2026-12-05T00:00:00Z' },
      { reportId: 'c', urgency: 'urgent', submittedAt: '2026-12-02T00:00:00Z' },
      { reportId: 'd', urgency: 'normal', submittedAt: '2026-12-01T00:00:00Z' },
    ];
    expect(sortForQueue(items).map((i) => i.reportId)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('lists synthetic crews for every owning body', () => {
    expect(new Set(REPAIR_CREWS.map((c) => c.ownerBody))).toEqual(new Set(['municipal_works', 'transit_authority', 'ward_office']));
  });
});
