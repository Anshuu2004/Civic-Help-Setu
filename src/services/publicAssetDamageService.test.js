import { describe, expect, it } from 'vitest';
import {
  ASSET_CLASSES,
  DEFAULT_POLICY,
  PublicAssetError,
  REVIEW_ROLES,
  RULES_VERSION,
  assessImageQuality,
  createAuditLog,
  createReviewQueue,
  describeStatus,
  evaluatePredictions,
  findDuplicates,
  haversineMeters,
  intakeReport,
  interpretSuggestion,
  matchToRegistry,
  mergeReports,
  planMediaHandling,
  registerStatusLocale,
  routeReport,
  stableHash,
  toPublicView,
  transitionReport,
  validateReport,
} from './publicAssetDamageService';

// All fixtures are SYNTHETIC: invented ids, invented coordinates, no real assets or people.
const NOW = '2026-12-08T10:00:00.000Z';
const GOOD_Q = { widthPx: 1280, heightPx: 720, blurVariance: 300, meanLuma: 120 };
const H = (c) => c.repeat(14);
const raw = (over = {}) => ({
  reportId: 'rep-1',
  reporterRef: 'citizen-ref-1',
  location: { lat: 12.97001234, lng: 77.59001234 },
  locationAccuracyM: 8,
  capturedAt: '2026-12-08T09:50:00.000Z',
  assetClass: 'bench',
  defects: ['broken_slat'],
  note: 'free text that must not be stored',
  media: { hash: H('a'), redactionStatus: 'redacted', quality: GOOD_Q },
  ...over,
});
const REGISTRY = [
  { assetId: 'A-100', assetClass: 'bench', lat: 12.97001, lng: 77.59001, ownerBody: 'municipal_works', status: 'active' },
  { assetId: 'A-200', assetClass: 'shelter', lat: 12.97100, lng: 77.59100, ownerBody: 'transit_authority', status: 'active', nearSensitiveSite: true },
  { assetId: 'A-300', assetClass: 'bus_stop', lat: 12.97300, lng: 77.59300, ownerBody: 'unknown_body', status: 'active' },
  { assetId: 'A-400', assetClass: 'bench', lat: 12.97001, lng: 77.59001, status: 'decommissioned' },
  { assetId: '', assetClass: 'bench', lat: 'x', lng: 1 },
];
const reviewer = { type: 'human', id: 'staff-1', role: 'reviewer' };
const supervisor = { type: 'human', id: 'staff-2', role: 'supervisor' };

describe('report validation and minimisation', () => {
  it('accepts a valid report and keeps only minimised fields', () => {
    const v = validateReport(raw(), NOW, { salt: 's1' });
    expect(v.ok).toBe(true);
    expect(v.report.location).toEqual({ lat: 12.97001, lng: 77.59001 });
    expect(v.report.citizen.noteLength).toBe('free text that must not be stored'.length);
    expect(JSON.stringify(v.report)).not.toContain('free text');
    expect(JSON.stringify(v.report)).not.toContain('citizen-ref-1');
    expect(v.report.reporterHash).toMatch(/^[0-9a-f]{14}$/);
    expect(v.report.status).toBe('submitted');
  });
  it('hashes the reporter reference with the salt', () => {
    const a = validateReport(raw(), NOW, { salt: 's1' }).report.reporterHash;
    const b = validateReport(raw(), NOW, { salt: 's2' }).report.reporterHash;
    expect(a).not.toBe(b);
    expect(validateReport(raw({ reporterRef: undefined }), NOW).report.reporterHash).toBeNull();
  });
  it('reports every invalid field without throwing', () => {
    const v = validateReport(raw({ reportId: '../x', location: { lat: 99, lng: 0 }, locationAccuracyM: -1, capturedAt: 'nope', assetClass: 'lamp', defects: ['nope'], media: { hash: 'zz', redactionStatus: 'maybe' } }), NOW);
    expect(v.ok).toBe(false);
    expect(v.errors).toEqual(['reportId', 'location', 'locationAccuracyM', 'capturedAt', 'assetClass', 'defects', 'media.hash', 'media.redactionStatus']);
    expect(validateReport(null, NOW).errors).toEqual(['report_missing']);
  });
  it('rejects future capture times and too many defects', () => {
    expect(validateReport(raw({ capturedAt: '2027-01-01T00:00:00Z' }), NOW).errors).toContain('capturedAt');
    expect(validateReport(raw({ defects: Array(7).fill('graffiti') }), NOW).errors).toContain('defects');
  });
  it('deduplicates defects and flags poor image quality', () => {
    const v = validateReport(raw({ defects: ['graffiti', 'graffiti'], media: { hash: H('b'), redactionStatus: 'redacted', quality: { ...GOOD_Q, blurVariance: 1 } } }), NOW);
    expect(v.report.citizen.defects).toEqual(['graffiti']);
    expect(v.report.media.quality).toEqual({ ok: false, reasons: ['too_blurry'] });
  });
  it('image quality gate reports each reason', () => {
    expect(assessImageQuality(GOOD_Q).ok).toBe(true);
    expect(assessImageQuality({ widthPx: 10, heightPx: 10, blurVariance: 0, meanLuma: 5 }).reasons).toEqual(['resolution_too_low', 'too_blurry', 'too_dark']);
    expect(assessImageQuality({ ...GOOD_Q, meanLuma: 250 }).reasons).toEqual(['too_bright']);
    expect(assessImageQuality(undefined).reasons).toEqual(['missing_quality_metadata']);
  });
});

describe('model suggestion handling', () => {
  const report = () => validateReport(raw(), NOW).report;
  it('uses the citizen input when no model is configured', () => {
    const s = interpretSuggestion(report());
    expect(s.state).toBe('not_configured');
    expect(s.assetClass).toBe('bench');
    expect(s.defects).toEqual(['broken_slat']);
  });
  it('falls back to the citizen input when the model throws or returns junk', () => {
    for (const infer of [() => { throw new Error('down'); }, () => null, () => ({ assetClass: 'lamp' })]) {
      const s = interpretSuggestion(report(), infer);
      expect(s.state).toBe('unavailable');
      expect(s.flags).toContain('inference_unavailable_citizen_input_used');
      expect(s.assetClass).toBe('bench');
    }
  });
  it('drops low-confidence defects and flags a class disagreement', () => {
    const s = interpretSuggestion(report(), () => ({
      assetClass: 'shelter', classConfidence: 0.9, modelVersion: 'test-model-0',
      defects: [{ code: 'broken_glass', confidence: 0.9 }, { code: 'corrosion', confidence: 0.2 }],
    }));
    expect(s.defects).toEqual(['broken_glass', 'broken_slat']);
    expect(s.flags).toEqual(expect.arrayContaining(['class_disagrees_with_citizen', 'low_confidence_defects_dropped']));
    expect(s.modelVersion).toBe('test-model-0');
  });
  it('ignores a low-confidence class and keeps the citizen class', () => {
    const s = interpretSuggestion(report(), () => ({ assetClass: 'shelter', classConfidence: 0.3, modelVersion: 'm', defects: [] }));
    expect(s.assetClass).toBe('bench');
    expect(s.flags).toContain('low_class_confidence');
  });
  it('rejects out-of-range confidences as junk', () => {
    const s = interpretSuggestion(report(), () => ({ assetClass: 'bench', classConfidence: 0.9, modelVersion: 'm', defects: [{ code: 'graffiti', confidence: 7 }] }));
    expect(s.state).toBe('unavailable');
  });
});

describe('registry matching', () => {
  const rep = (over) => validateReport(raw(over), NOW).report;
  it('matches the nearest active asset of the right class', () => {
    const m = matchToRegistry(rep(), REGISTRY, 'bench');
    expect(m.state).toBe('matched');
    expect(m.best.assetId).toBe('A-100');
    expect(m.skippedRegistryRows).toBe(1);
    expect(m.candidates.map((c) => c.assetId)).not.toContain('A-400');
  });
  it('reports unregistered when nothing is in range', () => {
    const m = matchToRegistry(rep({ location: { lat: 13.5, lng: 78 } }), REGISTRY, 'bench');
    expect(m.state).toBe('unregistered');
    expect(m.candidates).toEqual([]);
  });
  it('reports ambiguity instead of guessing', () => {
    const twin = [...REGISTRY, { assetId: 'A-101', assetClass: 'bench', lat: 12.97002, lng: 77.59001, ownerBody: 'ward_office', status: 'active' }];
    const m = matchToRegistry(rep(), twin, 'bench');
    expect(m.state).toBe('ambiguous');
    expect(m.best).toBeNull();
    expect(m.candidates.length).toBeGreaterThan(1);
  });
  it('widens the radius with GPS accuracy but caps it', () => {
    expect(matchToRegistry(rep({ locationAccuracyM: 60 }), REGISTRY, 'bench').radiusM).toBe(60);
    expect(matchToRegistry(rep({ locationAccuracyM: 900 }), REGISTRY, 'bench').radiusM).toBe(100);
  });
  it('is deterministic and breaks ties by id', () => {
    const reg = [
      { assetId: 'B-2', assetClass: 'bench', lat: 12.97001, lng: 77.59001, status: 'active' },
      { assetId: 'B-1', assetClass: 'bench', lat: 12.97001, lng: 77.59001, status: 'active' },
    ];
    const a = matchToRegistry(rep(), reg, 'bench');
    expect(a.candidates.map((c) => c.assetId)).toEqual(['B-1', 'B-2']);
    expect(JSON.stringify(a)).toBe(JSON.stringify(matchToRegistry(rep(), reg, 'bench')));
  });
  it('rejects a non-array registry and computes haversine sanely', () => {
    expect(() => matchToRegistry(rep(), null, 'bench')).toThrow(PublicAssetError);
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeGreaterThan(111000);
  });
});

describe('duplicates and merge', () => {
  const mk = (id, over = {}) => {
    const r = validateReport(raw({ reportId: id, ...over }), NOW).report;
    r.suggestion = interpretSuggestion(r);
    return r;
  };
  it('finds an open report on the same asset with overlapping defects', () => {
    const a = mk('rep-1');
    a.assetId = 'A-100';
    const b = mk('rep-2');
    b.assetId = 'A-100';
    b.status = 'triage';
    const found = findDuplicates(a, [b]);
    expect(found).toEqual([{ reportId: 'rep-2', reason: 'same_asset', sharedDefects: ['broken_slat'] }]);
  });
  it('ignores closed, old, other-asset and self reports', () => {
    const a = mk('rep-1');
    a.assetId = 'A-100';
    const closed = { ...mk('rep-2'), assetId: 'A-100', status: 'closed' };
    const old = { ...mk('rep-3', { capturedAt: '2026-10-01T00:00:00.000Z' }), assetId: 'A-100', status: 'triage' };
    const other = { ...mk('rep-4'), assetId: 'A-200', status: 'triage' };
    expect(findDuplicates(a, [closed, old, other, { ...a, status: 'triage' }])).toEqual([]);
  });
  it('treats close unregistered reports as duplicates only within the short radius', () => {
    const a = mk('rep-1');
    const near = { ...mk('rep-2'), status: 'triage' };
    const far = { ...mk('rep-3', { location: { lat: 12.9712, lng: 77.59 } }), status: 'triage' };
    expect(findDuplicates(a, [near, far]).map((d) => d.reportId)).toEqual(['rep-2']);
  });
  it('merges without deleting and unions defects and evidence', () => {
    const a = { ...mk('rep-1'), status: 'triage' };
    const b = { ...mk('rep-2', { defects: ['sharp_edge'], media: { hash: H('c'), redactionStatus: 'redacted', quality: GOOD_Q } }), status: 'triage' };
    const out = mergeReports(a, b, reviewer, NOW);
    expect(out.primary.suggestion.defects).toEqual(['broken_slat', 'sharp_edge']);
    expect(out.primary.evidenceHashes).toEqual([H('a'), H('c')]);
    expect(out.primary.mergedFrom).toEqual(['rep-2']);
    expect(out.duplicate.status).toBe('duplicate_merged');
    expect(out.duplicate.mergedInto).toBe('rep-1');
    expect(a.mergedFrom).toEqual([]);
  });
  it('only staff can merge, not into self, and only open reports', () => {
    const a = { ...mk('rep-1'), status: 'triage' };
    const b = { ...mk('rep-2'), status: 'triage' };
    expect(() => mergeReports(a, b, { type: 'human', id: 'c', role: 'citizen' }, NOW)).toThrow(/cannot decide/);
    expect(() => mergeReports(a, b, { type: 'system', id: 'm', role: 'reviewer' }, NOW)).toThrow(/human/);
    expect(() => mergeReports(a, a, reviewer, NOW)).toThrow(/itself/);
    expect(() => mergeReports(a, { ...b, status: 'closed' }, reviewer, NOW)).toThrow(/open/);
  });
});

describe('routing rules', () => {
  it('routes by owner and sets normal urgency for simple damage', () => {
    const r = routeReport({ assetClass: 'bench', defects: ['broken_slat'], asset: REGISTRY[0], matchState: 'matched' });
    expect(r).toMatchObject({ urgency: 'normal', route: 'queue.municipal_works', slaHours: 240, requiresStaffValidation: true, rulesVersion: RULES_VERSION });
  });
  it('raises urgency for hazards and more at waiting areas', () => {
    expect(routeReport({ assetClass: 'bench', defects: ['sharp_edge'], asset: REGISTRY[0], matchState: 'matched' }).urgency).toBe('high');
    expect(routeReport({ assetClass: 'shelter', defects: ['broken_glass'], asset: REGISTRY[1], matchState: 'matched' }).urgency).toBe('urgent');
  });
  it('raises urgency near a sensitive site', () => {
    expect(routeReport({ assetClass: 'shelter', defects: ['broken_slat'], asset: REGISTRY[1], matchState: 'matched' }).urgency).toBe('high');
  });
  it('treats graffiti only as low', () => {
    expect(routeReport({ assetClass: 'bench', defects: ['graffiti'], asset: REGISTRY[0], matchState: 'matched' }).urgency).toBe('low');
  });
  it('sends unknown owners and unmatched reports to human triage', () => {
    const unknown = routeReport({ assetClass: 'bus_stop', defects: [], asset: REGISTRY[2], matchState: 'matched' });
    expect(unknown.route).toBe('queue.triage_unassigned');
    expect(unknown.reasons).toContain('owner_unknown_to_routing_table');
    expect(routeReport({ assetClass: 'bench', defects: [], asset: null, matchState: 'unregistered' }).reasons).toContain('registry_unregistered');
  });
  it('model confidence is not an input to routing', () => {
    const a = routeReport({ assetClass: 'bench', defects: ['sharp_edge'], asset: REGISTRY[0], matchState: 'matched' });
    const b = routeReport({ assetClass: 'bench', defects: ['sharp_edge'], asset: REGISTRY[0], matchState: 'matched', classConfidence: 0.01 });
    expect(a).toEqual(b);
  });
});

describe('lifecycle', () => {
  const triaged = () => intakeReport(raw(), { registry: REGISTRY, now: NOW }).report;
  it('moves through the full path with history and human steps', () => {
    let r = triaged();
    expect(r.status).toBe('triage');
    r = transitionReport(r, 'validated', reviewer, NOW, { assetClass: 'bench' });
    r = transitionReport(r, 'assigned', reviewer, NOW);
    r = transitionReport(r, 'in_repair', reviewer, NOW);
    r = transitionReport(r, 'resolved', reviewer, NOW, { afterMediaHash: H('d') });
    r = transitionReport(r, 'closed', supervisor, '2026-12-09T10:00:00.000Z');
    expect(r.status).toBe('closed');
    expect(r.history.map((h) => h.event)).toEqual(['triage', 'validated', 'assigned', 'in_repair', 'resolved', 'closed']);
    expect(r.evidenceHashes).toContain(H('d'));
    expect(r.closedAt).toBe('2026-12-09T10:00:00.000Z');
  });
  it('blocks assignment before human validation and invalid jumps', () => {
    const r = triaged();
    expect(() => transitionReport(r, 'assigned', reviewer, NOW)).toThrow(/cannot move/);
    expect(() => transitionReport(r, 'closed', reviewer, NOW)).toThrow(/cannot move/);
    expect(() => transitionReport(r, 'validated', reviewer, NOW, {})).toThrow(/asset class/);
  });
  it('requires staff for staff steps and a system actor for intake', () => {
    const r = triaged();
    expect(() => transitionReport(r, 'validated', { type: 'human', id: 'c1', role: 'citizen' }, NOW, { assetClass: 'bench' })).toThrow(/cannot decide/);
    expect(() => transitionReport(r, 'validated', { type: 'system', id: 'model', role: 'reviewer' }, NOW, { assetClass: 'bench' })).toThrow(/human/);
    const fresh = validateReport(raw(), NOW).report;
    expect(() => transitionReport(fresh, 'triage', reviewer, NOW)).toThrow(/system step/);
  });
  it('needs evidence to resolve and a reason to reject or reopen', () => {
    let r = triaged();
    r = transitionReport(r, 'validated', reviewer, NOW, { assetClass: 'bench' });
    r = transitionReport(r, 'assigned', reviewer, NOW);
    r = transitionReport(r, 'in_repair', reviewer, NOW);
    expect(() => transitionReport(r, 'resolved', reviewer, NOW, {})).toThrow(/evidence/);
    expect(() => transitionReport(r, 'resolved', reviewer, NOW, { afterMediaHash: 'zz' })).toThrow(/evidence/);
    expect(() => transitionReport(triaged(), 'rejected', reviewer, NOW, { reason: 'no' })).toThrow(/reason/);
  });
  it('lets a citizen reopen a resolved report but never close it', () => {
    let r = triaged();
    r = transitionReport(r, 'validated', reviewer, NOW, { assetClass: 'bench' });
    r = transitionReport(r, 'assigned', reviewer, NOW);
    r = transitionReport(r, 'in_repair', reviewer, NOW);
    r = transitionReport(r, 'resolved', reviewer, NOW, { afterMediaHash: H('d') });
    const citizen = { type: 'human', id: 'citizen-9', role: 'citizen' };
    expect(() => transitionReport(r, 'closed', citizen, NOW)).toThrow(/cannot decide/);
    const reopened = transitionReport(r, 'reopened', citizen, NOW, { reason: 'still broken' });
    expect(reopened.status).toBe('reopened');
    expect(() => transitionReport(r, 'reopened', { type: 'system', id: 'bot' }, NOW, { reason: 'still broken' })).toThrow(/human/);
  });
  it('does not mutate the previous report', () => {
    const r = triaged();
    transitionReport(r, 'validated', reviewer, NOW, { assetClass: 'bench' });
    expect(r.status).toBe('triage');
    expect(r.history).toHaveLength(1);
  });
});

describe('intake pipeline', () => {
  it('produces a proposal, never an assignment', () => {
    const out = intakeReport(raw({ assetClass: 'shelter', defects: ['broken_glass'], location: { lat: 12.971, lng: 77.591 } }), { registry: REGISTRY, now: NOW });
    expect(out.ok).toBe(true);
    expect(out.report.status).toBe('triage');
    expect(out.report.assetId).toBe('A-200');
    expect(out.routing.urgency).toBe('urgent');
    expect(out.reviewRole).toBe('supervisor');
    expect(out.routing.requiresStaffValidation).toBe(true);
    expect(out.versions.rules).toBe(RULES_VERSION);
  });
  it('returns validation errors without throwing', () => {
    expect(intakeReport(raw({ reportId: '' }), { registry: REGISTRY, now: NOW })).toEqual({ ok: false, errors: ['reportId'] });
  });
  it('flags unregistered assets, duplicates, poor images and pending redaction', () => {
    const open = intakeReport(raw({ reportId: 'rep-0' }), { registry: REGISTRY, now: NOW }).report;
    const out = intakeReport(
      raw({ media: { hash: H('e'), redactionStatus: 'pending', quality: { ...GOOD_Q, blurVariance: 1 } } }),
      { registry: REGISTRY, openReports: [open], now: NOW },
    );
    expect(out.flags).toEqual(expect.arrayContaining(['possible_duplicate', 'image:too_blurry', 'media_redaction_pending']));
    const far = intakeReport(raw({ location: { lat: 14, lng: 79 } }), { registry: REGISTRY, now: NOW });
    expect(far.flags).toContain('registry:unregistered');
    expect(far.routing.route).toBe('queue.triage_unassigned');
  });
  it('uses the citizen class when inference is down and says so', () => {
    const out = intakeReport(raw(), { registry: REGISTRY, now: NOW, infer: () => { throw new Error('offline'); } });
    expect(out.flags).toContain('inference_unavailable_citizen_input_used');
    expect(out.report.suggestion.assetClass).toBe('bench');
  });
  it('is deterministic', () => {
    const a = intakeReport(raw(), { registry: REGISTRY, now: NOW, salt: 'x' });
    const b = intakeReport(raw(), { registry: REGISTRY, now: NOW, salt: 'x' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('wires into the review queue with shared roles', () => {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: NOW, roles: REVIEW_ROLES });
    const out = intakeReport(raw(), { registry: REGISTRY, now: NOW });
    queue.enqueue({ subjectId: out.report.reportId, requiredRole: out.reviewRole, summary: { urgency: out.routing.urgency, rules: out.versions.rules } });
    expect(audit.all()[0].detail.rules).toBe(RULES_VERSION);
    expect(ASSET_CLASSES).toContain(out.report.suggestion.assetClass);
  });
});

describe('media handling and public view', () => {
  it('blocks staff viewing of unredacted media', () => {
    const r = validateReport(raw({ media: { hash: H('f'), redactionStatus: 'pending', quality: GOOD_Q } }), NOW).report;
    const p = planMediaHandling(r, NOW);
    expect(p.staffMayView).toBe(false);
    expect(p.blockedReason).toBe('media_not_redacted');
    expect(p.retainOriginal).toBe(false);
  });
  it('plans deletion after close and flags overdue deletion', () => {
    const r = { ...validateReport(raw(), NOW).report, closedAt: '2026-11-01T00:00:00.000Z' };
    const p = planMediaHandling(r, NOW);
    expect(p.deleteDerivativeAfter).toBe('2026-12-01T00:00:00.000Z');
    expect(p.mustDeleteNow).toBe(true);
    expect(planMediaHandling(validateReport(raw(), NOW).report, NOW).deleteDerivativeAfter).toBeNull();
  });
  it('public view hides reporter, media, free text and exact location', () => {
    const r = intakeReport(raw(), { registry: REGISTRY, now: NOW, salt: 's' }).report;
    const view = toPublicView(r);
    const text = JSON.stringify(view);
    expect(text).not.toContain(r.reporterHash);
    expect(text).not.toContain(H('a'));
    expect(text).not.toContain('12.97001');
    expect(view.approxLocation).toEqual({ lat: 12.97, lng: 77.59 });
    expect(Object.keys(view).sort()).toEqual(['approxLocation', 'assetClass', 'lastUpdate', 'mergedCount', 'reportRef', 'status', 'urgency']);
  });
  it('describes status in plain language with locale fallback', () => {
    expect(describeStatus('resolved').text).toMatch(/reopen/);
    expect(describeStatus('closed', 'zz').localeFallback).toBe(true);
    expect(describeStatus('closed', 'en-IN').localeFallback).toBe(false);
    expect(() => describeStatus('nope')).toThrow(/unknown status/);
  });
  it('accepts only complete status catalogs', () => {
    expect(() => registerStatusLocale('xx', { closed: 'x' })).toThrow(/missing keys/);
    expect(() => registerStatusLocale('bad code', {})).toThrow(/invalid locale/);
    // Synthetic placeholder catalog that only tests the mechanism; it is not a translation.
    const keys = ['submitted', 'triage', 'validated', 'assigned', 'in_repair', 'resolved', 'closed', 'rejected', 'duplicate_merged', 'reopened'];
    registerStatusLocale('xx', Object.fromEntries(keys.map((k) => [k, `[xx] ${k}`])));
    expect(describeStatus('closed', 'xx')).toMatchObject({ text: '[xx] closed', localeFallback: false });
  });
  it('exposes frozen defaults', () => {
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
    expect(stableHash('x')).toHaveLength(14);
  });
});

describe('shared review queue, appeal and audit', () => {
  const T = '2026-12-08T10:00:00.000Z';
  const roles = { reviewer: ['reviewer', 'supervisor'], supervisor: ['supervisor'] };
  const human = (role, id = 'person-1') => ({ type: 'human', id, role });
  function setup() {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: T, roles });
    queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer', summary: { kind: 'synthetic', score: 0.4 } });
    return { audit, queue };
  }

  it('enqueues, lists and gets items', () => {
    const { queue } = setup();
    expect(queue.list('pending')).toHaveLength(1);
    expect(queue.get('case-1').status).toBe('pending');
    expect(queue.get('nope')).toBeNull();
  });
  it('rejects bad ids, unknown roles and duplicates', () => {
    const { queue } = setup();
    expect(() => queue.enqueue({ subjectId: '../x', requiredRole: 'reviewer' })).toThrow(/subjectId/);
    expect(() => queue.enqueue({ subjectId: 'c2', requiredRole: 'wizard' })).toThrow(/unknown required role/);
    expect(() => queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer' })).toThrow(/already queued/);
  });
  it('accepts only human actors in an allowed role, with a reason', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', { type: 'system', id: 'model', role: 'reviewer' }, 'approve', 'auto approve')).toThrow(/human/);
    expect(() => queue.decide('case-1', human('citizen'), 'approve', 'not allowed')).toThrow(/cannot decide/);
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'no')).toThrow(/reason/);
    expect(() => queue.decide('case-1', human('reviewer'), 'maybe', 'long enough')).toThrow(/decision/);
    expect(() => queue.decide('missing', human('reviewer'), 'approve', 'long enough')).toThrow(/no such item/);
  });
  it('supports correction and refuses a second decision', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', human('reviewer'), 'correct', 'wrong class')).toThrow(/correction/);
    const done = queue.decide('case-1', human('reviewer'), 'correct', 'wrong class', { label: 'other' });
    expect(done.status).toBe('corrected');
    expect(done.correction).toEqual({ label: 'other' });
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'second try')).toThrow(/corrected/);
  });
  it('allows an appeal that a different person resolves', () => {
    const { queue } = setup();
    expect(() => queue.appeal('case-1', 'ref-1', 'too early to appeal')).toThrow(/decided/);
    queue.decide('case-1', human('reviewer', 'person-1'), 'reject', 'not enough evidence');
    queue.appeal('case-1', 'ref-1', 'new evidence is available');
    expect(() => queue.appeal('case-1', 'ref-1', 'a second appeal')).toThrow(/already exists/);
    expect(() => queue.resolveAppeal('case-1', human('supervisor', 'person-1'), 'overturn')).toThrow(/different person/);
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'overturn')).not.toThrow();
    expect(queue.get('case-1').status).toBe('approved');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-3'), 'uphold')).toThrow(/no open appeal/);
  });
  it('validates appeal outcomes and text', () => {
    const { queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'looks right');
    expect(() => queue.appeal('case-1', 'r', 'x')).toThrow(/reason/);
    queue.appeal('case-1', 'r', 'please look again');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'maybe')).toThrow(/uphold or overturn/);
  });
  it('writes a verifiable audit chain without free text', () => {
    const { audit, queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'a private free text note');
    const events = audit.all();
    expect(events.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    expect(JSON.stringify(events)).not.toContain('private free text');
    expect(audit.verify()).toEqual({ ok: true, brokenAt: null });
  });
  it('detects a signer mismatch as a broken chain', () => {
    let calls = 0;
    const log = createAuditLog({ sign: (s) => (calls++ < 2 ? `h${s.length}` : 'changed') });
    log.append('some.event', 'a', 's', {}, T);
    log.append('some.event', 'a', 's', {}, T);
    expect(log.verify().ok).toBe(false);
  });
  it('drops personal-looking keys, truncates strings and rejects bad event names', () => {
    const log = createAuditLog();
    const e = log.append('privacy.check', 'a', 's', { email: 'x@y.z', phoneNumber: '1', photoUrl: 'u', gpsLat: 1, bodyText: 'secret', level: 'watch', note: 'n'.repeat(500), nested: { a: 1 } }, T);
    expect(Object.keys(e.detail).sort()).toEqual(['level', 'note']);
    expect(e.detail.note.length).toBe(200);
    expect(() => log.append('Bad Type', 'a', 's', {}, T)).toThrow(/snake_case/);
    expect(() => log.append('ok.type', 'a', 's', {}, 'not a time')).toThrow(/valid time/);
  });
  it('hashes deterministically', () => {
    expect(stableHash('abc')).toBe(stableHash('abc'));
    expect(stableHash('abc')).not.toBe(stableHash('abd'));
    expect(stableHash('abc')).toMatch(/^[0-9a-f]{14}$/);
  });
});

describe('shared evaluation harness', () => {
  // Synthetic labelled samples with a fixed pattern.
  function samples() {
    const out = [];
    for (let i = 0; i < 40; i += 1) {
      const truth = i % 2 === 0 ? 'a' : 'b';
      let predicted = truth;
      if (i % 10 === 0) predicted = 'b';
      if (i % 7 === 1) predicted = 'a';
      if (i % 13 === 3) predicted = null;
      out.push({ truth, predicted, subgroup: i < 30 ? 'group_x' : 'group_y', quality: i % 4 === 0 ? 'low' : 'ok' });
    }
    return out;
  }
  it('computes exact precision and recall on a hand-computed case', () => {
    const r = evaluatePredictions([
      { truth: 'a', predicted: 'a' },
      { truth: 'a', predicted: 'b' },
      { truth: 'b', predicted: 'a' },
      { truth: 'b', predicted: 'b' },
    ], { minSupport: 1 });
    expect(r.overall.perClass.a).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
    expect(r.overall.accuracyOnAnswered).toBe(0.5);
  });
  it('slices by subgroup and quality and is deterministic', () => {
    const r = evaluatePredictions(samples());
    expect(Object.keys(r.bySubgroup)).toEqual(['group_x', 'group_y']);
    expect(r.lowQuality.n).toBe(10);
    expect(r.goodQuality.n).toBe(30);
    expect(JSON.stringify(evaluatePredictions(samples()))).toBe(JSON.stringify(r));
    expect(r.note).toMatch(/not a claim about real-world/);
  });
  it('withholds numbers for slices below minimum support', () => {
    const r = evaluatePredictions(samples(), { minSupport: 20 });
    expect(r.bySubgroup.group_y.insufficientSupport).toBe(true);
    expect(r.bySubgroup.group_y.perClass.a.precision).toBeNull();
    expect(r.bySubgroup.group_y.accuracyOnAnswered).toBeNull();
  });
  it('counts abstentions as lost coverage, not as correct answers', () => {
    const r = evaluatePredictions([{ truth: 'a', predicted: null }, { truth: 'a', predicted: 'a' }], { minSupport: 1 });
    expect(r.overall.abstained).toBe(1);
    expect(r.overall.coverage).toBe(0.5);
    expect(r.overall.perClass.a.recall).toBe(0.5);
  });
  it('rejects empty input', () => {
    expect(() => evaluatePredictions([])).toThrow(/non-empty/);
    expect(() => evaluatePredictions('x')).toThrow(PublicAssetError);
  });
});
