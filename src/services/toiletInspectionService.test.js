import { describe, it, expect } from 'vitest';
import {
  sha256Hex, stableStringify, createAuditLog, verifyAuditChain, fitCalibration, calibrateScore,
  evaluateClassifier, seededRandom, runInferenceSafely, retentionDecision, applyRetention,
  findForbiddenContent, sanitizeNote, createMessageCatalog,
  captureChecklist, redactRegions, validateInspectionDraft, validateModelOutput, buildItemSuggestion,
  validateScoringConfig, scoringConfigHash, computeScore, nextRetryDelaySeconds, createOfflineQueue,
  createInspectionService, explainSuggestion, DEFAULT_SCORING, DEFAULT_POLICY, ROLE_PERMISSIONS,
  ITEM_IDS, ITEM_AREAS, PHOTO_AREAS, MESSAGES,
} from './toiletInspectionService.js';

// All fixtures are SYNTHETIC: invented facility ids, hashes, states and model scores.
const NOW_MS = Date.parse('2026-12-08T12:00:00Z');
const FACILITIES = [{ id: 'F-1' }, { id: 'F-2' }];
const HASH = (n) => sha256Hex(`synthetic-toilet-photo-${n}`);
const STEPS = fitCalibration(Array.from({ length: 200 }, (_, i) => ({ score: (i % 100) / 100, correct: (i % 100) / 100 > 0.5 })), 10).steps;
const clock = () => { let n = 0; return () => `2026-12-08T11:00:${String(n++ % 60).padStart(2, '0')}Z`; };
const AREA = { water_availability: 'washbasin', fixtures: 'common_fixtures', cleanliness: 'corridor', accessibility: 'entrance', lighting: 'corridor' };
let photoN = 0;
const photo = (item, over = {}) => ({ sha256: HASH(`${item}-${photoN++}`), widthPx: 800, heightPx: 600, area: AREA[item], personDetectedBeforeMask: false, privacy: { facesMasked: true, personsMasked: true, maskVersion: 'mask-1' }, ...over });
const draft = (id = 'i-1', over = {}) => ({
  inspectionId: id, facilityId: 'F-1', startedAt: '2026-12-08T10:00:00Z',
  items: Object.fromEntries(ITEM_IDS.map((k) => [k, { photos: [photo(k)] }])), ...over,
});
const GOOD = { water_availability: 'available', fixtures: 'intact', cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' };
const insp = { id: 'u-insp', role: 'inspector' }; const insp2 = { id: 'u-insp2', role: 'inspector' };
const sup = { id: 'u-sup', role: 'supervisor' }; const mnt = { id: 'u-mnt', role: 'maintenance' }; const aud = { id: 'u-aud', role: 'auditor' };
const model = (state = 'dirty', score = 0.95) => ({ itemId }) => ({ modelVersion: 'synthetic-toilet-model-0', state: itemId === 'cleanliness' ? state : DEFAULT_SCORING.items[itemId] && Object.keys(DEFAULT_SCORING.items[itemId].states)[0], score });
const build = (over = {}) => createInspectionService({ facilities: FACILITIES, inferFn: model(), calibrationSteps: STEPS, now: clock(), nowMs: () => NOW_MS, ...over });

describe('shared primitives', () => {
  it('SHA-256 vectors, stable stringify, forbidden scan, notes', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
    expect(findForbiddenContent({ faceTemplate: 1, a: 'x@y.co', personsMasked: true, h: HASH(1) })).toHaveLength(2);
    expect(sanitizeNote('call 9876543210').ok).toBe(false);
  });
  it('audit chain, calibration, retention, wrapper, catalog', async () => {
    const a = createAuditLog({ now: clock() }); ['a.1', 'a.2'].forEach((t) => a.append(t));
    const e = a.entries(); e[0].data = { x: 1 };
    expect(verifyAuditChain(e).ok).toBe(false);
    expect(() => a.append('x', { data: { email: 'a@b.co' } })).toThrow();
    expect(calibrateScore(STEPS, 0.01)).toBe(0);
    expect(() => fitCalibration([], 5)).toThrow();
    const s = DEFAULT_POLICY.retentionDays;
    expect(retentionDecision({ id: 'x', class: 'draft_inspection', createdAt: '2026-11-08T12:00:00Z' }, NOW_MS, s).action).toBe('purge');
    expect(retentionDecision({ id: 'x', class: 'nope', createdAt: '2020-01-01T00:00:00Z' }, NOW_MS, s).action).toBe('retain');
    expect(applyRetention([{ id: 'x', class: 'draft_inspection', createdAt: '2020-01-01T00:00:00Z', z: 1 }], NOW_MS, s).tombstones).toHaveLength(1);
    expect((await runInferenceSafely(() => { throw new Error('x'); }, {})).fallbackReason).toBe('inference_error');
    const c = createMessageCatalog({ a: 'Hi' }); c.register('es', {});
    expect(c.missingKeys('es')).toEqual(['a']);
    for (const t of Object.values(MESSAGES)) expect(/^[\x20-\x7e]+$/.test(t)).toBe(true);
    expect(evaluateClassifier([{ truth: 'a', predicted: 'a', group: 'g' }], { labels: ['a'], minGroupSize: 1 }).overall.accuracy).toBe(1);
    expect(seededRandom(1)()).toBe(seededRandom(1)());
  });
});

describe('capture safety', () => {
  it('lists strict warnings first and one step per item with allowed areas only', () => {
    const c = captureChecklist();
    expect(c.warnings.join(' ')).toMatch(/Do not photograph people/);
    expect(c.warnings.join(' ')).toMatch(/inside of a stall/);
    expect(c.steps.map((s) => s.itemId)).toEqual(ITEM_IDS);
    for (const s of c.steps) for (const a of s.allowedAreas) expect(a).not.toBe('stall_interior');
    expect(PHOTO_AREAS).not.toContain('stall_interior');
    for (const areas of Object.values(ITEM_AREAS)) for (const a of areas) expect(PHOTO_AREAS).toContain(a);
  });
  it('redacts boxes deterministically and rejects bad boxes or buffers', () => {
    const gray = new Uint8Array(100).fill(200);
    const r = redactRegions({ width: 10, height: 10, gray }, [{ x: 0, y: 0, w: 5, h: 5 }, { x: 3, y: 3, w: 5, h: 5 }]);
    expect(r.coveredPixels).toBe(25 + 25 - 4);
    expect(r.gray[0]).toBe(0);
    expect(r.gray[99]).toBe(200);
    expect(gray[0]).toBe(200); // input not mutated
    expect(Array.from(redactRegions({ width: 10, height: 10, gray }, [{ x: 0, y: 0, w: 5, h: 5 }]).gray)).toEqual(Array.from(redactRegions({ width: 10, height: 10, gray }, [{ x: 0, y: 0, w: 5, h: 5 }]).gray));
    expect(() => redactRegions({ width: 10, height: 10, gray }, [{ x: 8, y: 0, w: 5, h: 1 }])).toThrow();
    expect(() => redactRegions({ width: 10, height: 10, gray }, [{ x: -1, y: 0, w: 1, h: 1 }])).toThrow();
    expect(() => redactRegions({ width: 10, height: 10, gray }, [{ x: 0.5, y: 0, w: 1, h: 1 }])).toThrow();
    expect(() => redactRegions({ width: 10, height: 10, gray: [1] }, [])).toThrow();
    expect(redactRegions({ width: 10, height: 10, gray }, []).coveredPixels).toBe(0);
  });
});

describe('draft validation', () => {
  const v = (d, extra = {}) => validateInspectionDraft(d, { facilities: FACILITIES, nowMs: NOW_MS, ...extra });
  it('accepts a complete valid draft', () => { expect(v(draft()).ok).toBe(true); });
  it('rejects a photo that showed a person, even if masked', () => {
    const d = draft(); d.items.cleanliness.photos[0].personDetectedBeforeMask = true;
    expect(v(d).errors.join()).toContain('retake');
    const d2 = draft(); delete d2.items.cleanliness.photos[0].personDetectedBeforeMask;
    expect(v(d2).ok).toBe(false);
  });
  it('rejects stall interiors, wrong areas, unmasked photos and missing attestations', () => {
    const d = draft(); d.items.fixtures.photos[0].area = 'stall_interior';
    expect(v(d).errors.join()).toContain('stall interiors must never be photographed');
    const d2 = draft(); d2.items.lighting.photos[0].area = 'washbasin';
    expect(v(d2).errors.join()).toContain('not allowed for lighting');
    const d3 = draft(); d3.items.lighting.photos[0].privacy.personsMasked = false;
    expect(v(d3).errors.join()).toContain('masked');
    const d4 = draft(); delete d4.items.lighting.photos[0].privacy;
    expect(v(d4).errors.join()).toContain('attestation');
    const d5 = draft(); d5.items.lighting.photos[0].area = 'moon';
    expect(v(d5).ok).toBe(false);
  });
  it('rejects pixels, biometrics, contact details and unknown fields', () => {
    expect(v(draft('i-1', { imageData: 'x' })).ok).toBe(false);
    const d = draft(); d.items.lighting.photos[0].faceEmbedding = [1];
    expect(v(d).ok).toBe(false);
    expect(v(draft('i-1', { reporter: 'x' })).errors.join()).toContain('unknown field');
    const d2 = draft(); d2.items.lighting.observedState = 'a@b.co';
    expect(v(d2).ok).toBe(false);
  });
  it('rejects bad ids, facilities, times, missing items, too many photos and bad states', () => {
    expect(v(draft('bad id')).ok).toBe(false);
    expect(v(draft('i-1', { facilityId: 'F-9' })).errors.join()).toContain('facilityId');
    expect(v(draft('i-1', { startedAt: '2026-12-09T00:00:00Z' })).errors.join()).toContain('future');
    expect(v(draft('i-1', { startedAt: '2026-11-01T00:00:00Z' })).errors.join()).toContain('too old');
    const d = draft(); delete d.items.lighting;
    expect(v(d).errors.join()).toContain('item missing');
    const d2 = draft(); d2.items.lighting.photos = [];
    expect(v(d2).errors.join()).toContain('at least one photo');
    const d3 = draft(); d3.items.lighting.photos = Array.from({ length: 5 }, () => photo('lighting'));
    expect(v(d3).errors.join()).toContain('too many photos');
    const d4 = draft(); d4.items.lighting.observedState = 'purple';
    expect(v(d4).ok).toBe(false);
    const d5 = draft(); d5.items.bogus = { photos: [] };
    expect(v(d5).errors.join()).toContain('unknown item');
    expect(v(null).ok).toBe(false);
    expect(v(draft('i-1', { deviceClockOffsetSeconds: 999999 })).ok).toBe(false);
  });
});

describe('vision suggestions are advisory', () => {
  const inf = (state, score) => ({ ok: true, output: { modelVersion: 'm', state, score } });
  it('bands and boundaries', () => {
    const at = (rate) => buildItemSuggestion({ inference: inf('dirty', 0.5), calibrationSteps: [{ lo: 0, hi: 1, rate, n: 1 }] });
    expect(at(0.85)).toMatchObject({ band: 'high', state: 'dirty', advisory: true });
    expect(at(0.8499).band).toBe('medium');
    expect(at(0.5).band).toBe('medium');
    expect(at(0.4999)).toMatchObject({ band: 'low', state: null });
    expect(buildItemSuggestion({ inference: inf('dirty', 0.9), calibrationSteps: null })).toMatchObject({ band: 'uncalibrated', state: null });
    expect(buildItemSuggestion({ inference: { ok: false, fallbackReason: 'inference_timeout' } })).toMatchObject({ mode: 'manual_fallback', state: null });
  });
  it('validates model output per item', () => {
    expect(validateModelOutput({ modelVersion: 'm', state: 'clean', score: 0.5 }, 'cleanliness')).toBeNull();
    expect(validateModelOutput({ modelVersion: 'm', state: 'clean', score: 0.5 }, 'lighting')).toBeTruthy();
    expect(validateModelOutput({ modelVersion: 'm', state: 'dim', score: 3 }, 'lighting')).toBeTruthy();
    expect(validateModelOutput(null, 'lighting')).toBeTruthy();
  });
  it('explains suggestions and fallbacks in plain words', () => {
    expect(explainSuggestion('cleanliness', { state: 'dirty', band: 'high' })).toContain('Staff confirm');
    expect(explainSuggestion('cleanliness', { state: null, reason: 'inference_timeout' })).toContain('choose the state yourself');
  });
});

describe('scoring configuration and score', () => {
  it('default config is valid and hashes stably', () => {
    expect(validateScoringConfig(DEFAULT_SCORING)).toEqual({ ok: true, errors: [] });
    expect(scoringConfigHash(DEFAULT_SCORING)).toBe(scoringConfigHash(JSON.parse(JSON.stringify(DEFAULT_SCORING))));
    expect(scoringConfigHash(DEFAULT_SCORING)).toHaveLength(64);
  });
  it('rejects bad configs', () => {
    const clone = () => JSON.parse(JSON.stringify(DEFAULT_SCORING));
    let c = clone(); c.items.fixtures.weight = 0.5;
    expect(validateScoringConfig(c).errors.join()).toContain('sum to 1');
    c = clone(); c.items.fixtures.states.intact = 2;
    expect(validateScoringConfig(c).ok).toBe(false);
    c = clone(); c.items.water_availability.critical = ['ghost'];
    expect(validateScoringConfig(c).errors.join()).toContain('unknown state');
    c = clone(); c.grades = { good: 40, fair: 50 };
    expect(validateScoringConfig(c).ok).toBe(false);
    c = clone(); c.ticketAtOrBelow = 1;
    expect(validateScoringConfig(c).ok).toBe(false);
    c = clone(); c.items.hallway = { weight: 0, states: { a: 1 } };
    expect(validateScoringConfig(c).errors.join()).toContain('unknown item');
    c = clone(); c.items.fixtures.weight = -0.1;
    expect(validateScoringConfig(c).ok).toBe(false);
    expect(validateScoringConfig(null).ok).toBe(false);
    expect(validateScoringConfig({ version: 'x', items: {} }).ok).toBe(false);
    expect(() => computeScore(GOOD, { ...DEFAULT_SCORING, grades: { good: 1, fair: 5 } })).toThrow();
  });
  it('perfect and worst scores, with a transparent breakdown', () => {
    const best = computeScore(GOOD);
    expect(best).toMatchObject({ complete: true, score: 100, grade: 'good', criticalFailures: [] });
    expect(best.breakdown).toHaveLength(5);
    expect(best.breakdown.reduce((a, b) => a + b.points, 0)).toBeCloseTo(100, 6);
    const worst = computeScore({ water_availability: 'none', fixtures: 'broken', cleanliness: 'dirty', accessibility: 'not_accessible', lighting: 'none' });
    expect(worst.score).toBe(5);
    expect(worst.grade).toBe('critical_attention');
    expect(worst.criticalFailures.map((c) => c.itemId)).toEqual(['accessibility', 'water_availability']);
  });
  it('grade boundaries and critical override', () => {
    const cfg = JSON.parse(JSON.stringify(DEFAULT_SCORING));
    cfg.items = { cleanliness: { weight: 1, states: { clean: 1, ok: 0.75, meh: 0.5, bad: 0.4999 }, critical: [] } };
    const g = (s) => computeScore({ cleanliness: s }, cfg).grade;
    expect(g('clean')).toBe('good');
    expect(g('ok')).toBe('good');
    expect(g('meh')).toBe('fair');
    expect(g('bad')).toBe('poor');
    expect(computeScore({ ...GOOD, water_availability: 'none' }).grade).toBe('critical_attention');
  });
  it('missing or invalid states are incomplete, never guessed', () => {
    const r = computeScore({ ...GOOD, lighting: undefined });
    expect(r).toMatchObject({ complete: false, score: null, grade: 'incomplete', missing: ['lighting'] });
    expect(computeScore({ ...GOOD, lighting: 'purple' }).complete).toBe(false);
    expect(computeScore(null).complete).toBe(false);
  });
  it('scoring is configurable: changing weights changes the score and the hash', () => {
    const cfg = JSON.parse(JSON.stringify(DEFAULT_SCORING));
    cfg.items.cleanliness.weight = 0.5; cfg.items.fixtures.weight = 0.0;
    const states = { ...GOOD, cleanliness: 'dirty' };
    const a = computeScore(states); const b = computeScore(states, cfg);
    expect(b.score).toBeLessThan(a.score);
    expect(b.configHash).not.toBe(a.configHash);
    expect(computeScore(states)).toEqual(a);
  });
});

describe('offline queue and retry schedule', () => {
  it('backs off exponentially with a cap, deterministically', () => {
    expect([0, 1, 2, 3].map((n) => nextRetryDelaySeconds(n))).toEqual([30, 60, 120, 240]);
    expect(nextRetryDelaySeconds(50)).toBe(3600);
    expect(() => nextRetryDelaySeconds(-1)).toThrow();
    expect(() => nextRetryDelaySeconds(1.5)).toThrow();
  });
  it('queues drafts idempotently and tracks results', () => {
    const q = createOfflineQueue();
    expect(q.enqueue(draft('i-1'))).toBe('pending');
    q.enqueue(draft('i-1')); q.enqueue(draft('i-2'));
    expect(q.pending()).toHaveLength(2);
    q.markResult('i-1', 'network_error');
    expect(q.retryDelay('i-1')).toBe(60);
    q.markResult('i-1', 'accepted');
    expect(q.status('i-1')).toBe('synced');
    q.markResult('i-2', 'conflict');
    expect(q.status('i-2')).toBe('conflict');
    expect(q.pending()).toHaveLength(0);
    expect(q.markResult('zzz', 'accepted')).toBe(false);
    expect(q.retryDelay('zzz')).toBeNull();
    expect(q.status('zzz')).toBeNull();
    expect(() => q.enqueue({})).toThrow();
  });
});

describe('service: roles, confirmation, tickets, audit', () => {
  it('only inspectors and supervisors can submit; a submission carries suggestions and versions', async () => {
    const s = build();
    expect((await s.submit(mnt, draft())).code).toBe('forbidden');
    expect((await s.submit(null, draft())).code).toBe('forbidden');
    const r = await s.submit(insp, draft());
    expect(r.ok).toBe(true);
    expect(r.inspection).toMatchObject({ status: 'submitted', inspectorId: 'u-insp' });
    expect(r.inspection.items.cleanliness.suggestion).toMatchObject({ state: 'dirty', band: 'high', modelVersion: 'synthetic-toilet-model-0', advisory: true });
    expect(r.inspection.confirmed).toBeNull();
    expect(r.inspection.tickets).toEqual([]);
  });
  it('rejects person photos and writes an audit entry without the payload', async () => {
    const s = build();
    const d = draft(); d.items.cleanliness.photos[0].personDetectedBeforeMask = true;
    const r = await s.submit(insp, d);
    expect(r).toMatchObject({ ok: false, code: 'invalid_draft' });
    const e = s.audit.entries().find((x) => x.type === 'inspection.rejected');
    expect(e.data.personOrMask).toBe(true);
    expect(JSON.stringify(e)).not.toContain(HASH(1));
  });
  it('model suggestions never create tickets; staff confirmation does', async () => {
    const s = build();
    await s.submit(insp, draft());
    expect(s.createTickets(sup, 'i-1').code).toBe('not_confirmed');
    expect(s.listTickets(sup).tickets).toEqual([]);
    expect(s.confirm(insp, 'i-1', GOOD).code).toBe('forbidden');
    expect(s.confirm(sup, 'nope', GOOD).code).toBe('not_found');
    expect(s.confirm(sup, 'i-1', { ...GOOD, lighting: undefined }).code).toBe('incomplete_states');
    expect(s.confirm(sup, 'i-1', GOOD, { note: 'call 9876543210' }).code).toBe('invalid_note');
    const final = { ...GOOD, cleanliness: 'acceptable', water_availability: 'intermittent' };
    const c = s.confirm(sup, 'i-1', final, { note: 'checked on site' });
    expect(c.inspection.status).toBe('confirmed');
    expect(c.inspection.confirmed.overrides).toEqual(expect.arrayContaining([{ itemId: 'cleanliness', suggested: 'dirty', final: 'acceptable' }]));
    expect(c.inspection.confirmed.score.configHash).toHaveLength(64);
    expect(s.confirm(sup, 'i-1', GOOD).code).toBe('bad_state');
    expect(s.createTickets(insp, 'i-1').code).toBe('forbidden');
    const t = s.createTickets(sup, 'i-1');
    expect(t.created).toBe(true);
    expect(t.tickets.map((x) => x.itemId)).toEqual(['water_availability']);
    expect(t.tickets[0].evidencePhotoHashes).toHaveLength(1);
    expect(s.createTickets(sup, 'i-1')).toMatchObject({ ok: true, created: false });
    expect(s.listTickets(mnt).tickets).toHaveLength(1);
    expect(s.listTickets(insp).code).toBe('forbidden');
  });
  it('maintenance updates tickets with state checks', async () => {
    const s = build();
    await s.submit(insp, draft());
    s.confirm(sup, 'i-1', { ...GOOD, lighting: 'none' });
    const id = s.createTickets(sup, 'i-1').tickets[0].id;
    expect(s.updateTicket(insp, id, 'done').code).toBe('forbidden');
    expect(s.updateTicket(mnt, id, 'open').code).toBe('invalid_status');
    expect(s.updateTicket(mnt, 'nope', 'done').code).toBe('not_found');
    expect(s.updateTicket(mnt, id, 'done', 'mail a@b.co').code).toBe('invalid_note');
    expect(s.updateTicket(mnt, id, 'in_progress').ticket.status).toBe('in_progress');
    expect(s.updateTicket(mnt, id, 'done').ticket.status).toBe('done');
    expect(s.updateTicket(mnt, id, 'done').code).toBe('bad_state');
  });
  it('a clean inspection creates no tickets', async () => {
    const s = build();
    await s.submit(insp, draft());
    s.confirm(sup, 'i-1', GOOD);
    expect(s.createTickets(sup, 'i-1').tickets).toEqual([]);
  });
  it('enforces role-based reads and audits denials', async () => {
    const s = build();
    await s.submit(insp, draft());
    expect(s.get(insp, 'i-1').ok).toBe(true);
    expect(s.get(insp2, 'i-1').code).toBe('forbidden');
    expect(s.get(sup, 'i-1').ok).toBe(true);
    expect(s.get(aud, 'i-1').ok).toBe(true);
    expect(s.get(mnt, 'i-1').code).toBe('forbidden');
    expect(s.get(sup, 'nope').code).toBe('not_found');
    expect(s.get(mnt, 'nope').code).toBe('forbidden');
    expect(s.auditView(insp).code).toBe('forbidden');
    const v = s.auditView(aud);
    expect(v.verify.ok).toBe(true);
    expect(v.entries.filter((e) => e.type === 'access.denied').length).toBeGreaterThanOrEqual(4);
    expect(s.facilityHistory(insp, 'F-1').code).toBe('forbidden');
  });
  it('facility history lists confirmed scores in order', async () => {
    const s = build();
    await s.submit(insp, draft('i-1')); await s.submit(insp, draft('i-2'));
    s.confirm(sup, 'i-1', GOOD); s.confirm(sup, 'i-2', { ...GOOD, cleanliness: 'dirty' });
    const h = s.facilityHistory(sup, 'F-1').history;
    expect(h.map((x) => x.inspectionId)).toEqual(['i-1', 'i-2']);
    expect(h.map((x) => x.score)).toEqual([100, 73]);
    expect(h[0].configVersion).toBe('toilet-scoring/1');
  });
  it('falls back to manual choice when the model fails or is missing', async () => {
    for (const inferFn of [() => { throw new Error('x'); }, () => ({ nope: 1 }), null]) {
      const s = build({ inferFn });
      const r = await s.submit(insp, draft());
      expect(r.ok).toBe(true);
      expect(r.inspection.items.lighting.suggestion).toMatchObject({ mode: 'manual_fallback', state: null });
    }
  });
  it('rejects an invalid scoring config at construction', () => {
    expect(() => build({ scoring: { ...DEFAULT_SCORING, grades: { good: 10, fair: 20 } } })).toThrow();
  });
  it('stores hashes only, no pixels', async () => {
    const s = build();
    const r = await s.submit(insp, draft());
    const dump = JSON.stringify(r.inspection);
    expect(dump).not.toMatch(/data:image|base64/);
    expect(r.inspection.items.lighting.photoHashes[0]).toHaveLength(64);
  });
});

describe('offline sync', () => {
  it('accepts a batch, treats resends as duplicates and flags conflicts', async () => {
    const s = build();
    const d1 = draft('i-1'); const d2 = draft('i-2');
    const r1 = await s.syncOfflineBatch(insp, [d1, d2]);
    expect(r1.results.map((x) => x.result)).toEqual(['accepted', 'accepted']);
    const r2 = await s.syncOfflineBatch(insp, [d1]);
    expect(r2.results[0].result).toBe('duplicate');
    const changed = JSON.parse(JSON.stringify(d1)); changed.items.lighting.observedState = 'dim';
    const r3 = await s.syncOfflineBatch(insp, [changed]);
    expect(r3.results[0]).toMatchObject({ result: 'conflict', code: 'conflict' });
    expect((await s.submit(insp, { ...changed })).existingHash).toHaveLength(64);
  });
  it('a clock offset on the device does not change the content hash', async () => {
    const s = build();
    const d = draft('i-1');
    await s.syncOfflineBatch(insp, [d]);
    const again = await s.syncOfflineBatch(insp, [{ ...d, deviceClockOffsetSeconds: 120 }]);
    expect(again.results[0].result).toBe('duplicate');
  });
  it('rejects bad batches and mixes accepted and rejected drafts', async () => {
    const s = build();
    expect((await s.syncOfflineBatch(insp, [])).code).toBe('invalid_batch');
    expect((await s.syncOfflineBatch(insp, Array.from({ length: 51 }, (_, i) => draft(`i-${i}`)))).code).toBe('invalid_batch');
    expect((await s.syncOfflineBatch(insp, 'x')).code).toBe('invalid_batch');
    expect((await s.syncOfflineBatch(mnt, [draft('i-1')])).code).toBe('forbidden');
    const bad = draft('i-9'); bad.items.lighting.photos[0].area = 'stall_interior';
    const r = await s.syncOfflineBatch(insp, [draft('i-1'), bad, null]);
    expect(r.results.map((x) => x.result)).toEqual(['accepted', 'rejected', 'rejected']);
    expect(r.results[2].inspectionId).toBeNull();
  });
  it('rejects drafts older than the offline window', async () => {
    const s = build();
    const r = await s.syncOfflineBatch(insp, [draft('i-1', { startedAt: '2026-11-01T00:00:00Z' })]);
    expect(r.results[0].result).toBe('rejected');
  });
  it('is deterministic', async () => {
    const a = build(); const b = build();
    await a.syncOfflineBatch(insp, [draft('i-1')]); await b.syncOfflineBatch(insp, [draft('i-1')]);
    // photo hashes differ between draft() calls by counter, so compare structure only
    expect(a.audit.entries().map((e) => e.type)).toEqual(b.audit.entries().map((e) => e.type));
    expect(ROLE_PERMISSIONS.inspector).not.toContain('confirm');
  });
});
