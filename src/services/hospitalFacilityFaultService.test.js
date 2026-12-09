import { describe, it, expect } from 'vitest';
import {
  SCHEMA_VERSION, CATEGORIES, CATEGORY_DEFECTS, DEFECT_RULES, PRIORITIES, DEFAULT_POLICY, ROLE_PERMISSIONS, MODEL_LIMITATIONS,
  captureGuidance, measureGrayImage, assessPhotoQuality, findPatientData, detectEmergencyText, validateReport, validateModelOutput,
  buildSuggestion, prioritize, escalationLevel, escalationPath, clusterReports, compareBeforeAfter, evaluateRobustness,
  describeResult, messageCatalog, MESSAGES, createFacilityFaultService, redactRegions,
} from './hospitalFacilityFaultService.js';
import { sha256Hex, seededRandom, verifyAuditChain } from './toiletInspectionService.js';

// All fixtures below are SYNTHETIC. No real hospital, person, photo or model output is used.
const NOW = Date.parse('2026-12-08T10:00:00Z');
const FACILITIES = [{
  id: 'fac-synth-1',
  zones: [
    { zoneId: 'z-lift-a', kind: 'opd', alternateStepFreeRoute: true },
    { zoneId: 'z-lift-b', kind: 'ward_access', alternateStepFreeRoute: false },
    { zoneId: 'z-er', kind: 'emergency', alternateStepFreeRoute: true },
    { zoneId: 'z-wait', kind: 'general', alternateStepFreeRoute: true },
  ],
}];
const STEPS = [{ lo: 0, hi: 0.5, rate: 0.3, n: 50 }, { lo: 0.5, hi: 0.8, rate: 0.6, n: 50 }, { lo: 0.8, hi: 1.0001, rate: 0.92, n: 50 }];
const photo = (seed, over = {}) => ({
  sha256: sha256Hex(`photo-${seed}`), widthPx: 1280, heightPx: 960, blurVariance: 180, meanLuma: 120, clippedFraction: 0.02, angle: 'wide',
  personDetectedBeforeMask: false, privacy: { facesMasked: true, personsMasked: true, platesMasked: true, maskVersion: 'mask-synth-1' }, ...over,
});
const report = (id, over = {}) => ({
  schemaVersion: SCHEMA_VERSION, reportId: id, facilityId: 'fac-synth-1', zoneId: 'z-lift-a', category: 'lift', declaredDefects: ['out_of_service'],
  capturedAt: '2026-12-08T09:00:00Z', photos: [photo(id)], ...over,
});
const A = {
  rep1: { id: 'rep1', role: 'reporter' }, rep2: { id: 'rep2', role: 'reporter' }, rep3: { id: 'rep3', role: 'reporter' },
  rev1: { id: 'rev1', role: 'facility_reviewer' }, rev2: { id: 'rev2', role: 'facility_reviewer' },
  lead: { id: 'lead1', role: 'lead_reviewer' }, mnt: { id: 'mnt1', role: 'maintenance' }, aud: { id: 'aud1', role: 'auditor' }, priv: { id: 'priv1', role: 'privacy_officer' },
};
function makeService(extra = {}) {
  const clock = { t: NOW };
  const svc = createFacilityFaultService({ facilities: FACILITIES, calibrationSteps: STEPS, now: () => new Date(clock.t).toISOString(), nowMs: () => clock.t, ...extra });
  return { svc, clock };
}
const modelSays = (defects) => () => ({ modelVersion: 'synthetic-model-0', defects });

describe('capture guidance and image quality', () => {
  it('gives guidance for every category and offers manual mode', () => {
    for (const c of CATEGORIES) {
      const g = captureGuidance(c);
      expect(g.defectCodes).toEqual(CATEGORY_DEFECTS[c]);
      expect(g.manualModeAvailable).toBe(true);
      expect(g.warnings.join(' ')).toMatch(/patients/i);
      expect(g.warnings.join(' ')).toMatch(/emergency/i);
    }
    expect(() => captureGuidance('operating_theatre')).toThrow();
  });
  it('measures a sharp image above a flat one and reports luma and clipping', () => {
    const w = 16; const h = 16;
    const sharp = Uint8Array.from({ length: w * h }, (_, i) => (((i % w) + Math.floor(i / w)) % 2 ? 230 : 20));
    const flat = new Uint8Array(w * h).fill(128);
    const a = measureGrayImage(sharp, w, h); const b = measureGrayImage(flat, w, h);
    expect(a.blurVariance).toBeGreaterThan(b.blurVariance);
    expect(b.blurVariance).toBe(0);
    expect(b.meanLuma).toBe(128);
    expect(measureGrayImage(new Uint8Array(w * h).fill(255), w, h).clippedFraction).toBe(1);
    expect(() => measureGrayImage(new Uint8Array(5), w, h)).toThrow();
  });
  it('accepts a good photo and explains every failure with retake guidance', () => {
    expect(assessPhotoQuality(photo('q'))).toEqual({ ok: true, reasons: [], guidance: [] });
    const cases = [
      [{ widthPx: 100 }, 'resolution_too_low'], [{ blurVariance: 5 }, 'too_blurry'], [{ meanLuma: 10 }, 'too_dark'],
      [{ meanLuma: 250 }, 'too_bright'], [{ clippedFraction: 0.6 }, 'glare_or_saturation'], [{ maskedFraction: 0.9 }, 'too_much_masked'],
    ];
    for (const [over, reason] of cases) {
      const r = assessPhotoQuality(photo('q', over));
      expect(r.ok).toBe(false);
      expect(r.reasons).toContain(reason);
      expect(r.guidance.length).toBe(r.reasons.length);
    }
    expect(assessPhotoQuality(null).reasons).toEqual(['missing_quality_metadata']);
    expect(assessPhotoQuality({ widthPx: 1280, heightPx: 960, blurVariance: 100 }).ok).toBe(false);
  });
  it('boundary values: exactly the minimum passes, one below fails', () => {
    const q = DEFAULT_POLICY.quality;
    expect(assessPhotoQuality(photo('q', { blurVariance: q.minBlurVariance, meanLuma: q.minLuma, widthPx: q.minWidthPx, heightPx: q.minHeightPx })).ok).toBe(true);
    expect(assessPhotoQuality(photo('q', { blurVariance: q.minBlurVariance - 0.01 })).ok).toBe(false);
    expect(assessPhotoQuality(photo('q', { meanLuma: q.maxLuma })).ok).toBe(true);
    expect(assessPhotoQuality(photo('q', { meanLuma: q.maxLuma + 1 })).ok).toBe(false);
  });
  it('re-exports the deterministic redaction helper', () => {
    const r = redactRegions({ width: 4, height: 4, gray: new Uint8Array(16).fill(200) }, [{ x: 0, y: 0, w: 2, h: 2 }]);
    expect(r.coveredPixels).toBe(4);
    expect(r.gray[0]).toBe(0);
  });
});

describe('privacy and emergency guards', () => {
  it('flags patient and record data in keys and text but not hex digests', () => {
    expect(findPatientData({ patientName: 'x' }).length).toBe(1);
    expect(findPatientData({ a: { mrn: '1' } }).length).toBe(1);
    expect(findPatientData({ note: 'UHID 123 is waiting' }).length).toBe(1);
    expect(findPatientData({ note: 'Bed 12 is next to the lift' }).length).toBe(1);
    expect(findPatientData({ note: 'diagnosis chart on the wall' }).length).toBe(1);
    expect(findPatientData({ sha256: sha256Hex('bed 12') })).toEqual([]);
    expect(findPatientData({ note: 'The lift near the pharmacy is out of service' })).toEqual([]);
  });
  it('detects emergencies without tripping on normal fault words', () => {
    expect(detectEmergencyText('someone is trapped in the lift')).toBe(true);
    expect(detectEmergencyText('there is smoke')).toBe(true);
    expect(detectEmergencyText('fire exit sign is dim')).toBe(false);
    expect(detectEmergencyText('emergency call button missing')).toBe(false);
    expect(detectEmergencyText(undefined)).toBe(false);
  });
  it('rejects patient data and emergencies with specific codes', () => {
    const o = { facilities: FACILITIES, nowMs: NOW };
    expect(validateReport(report('r1', { note: 'patient UHID 5521 stuck' }), o).code).toBe('patient_data');
    expect(validateReport(report('r1', { patientName: 'x' }), o).code).toBe('patient_data');
    expect(validateReport(report('r1', { note: 'a man is trapped inside' }), o).code).toBe('emergency_redirect');
  });
});

describe('report validation', () => {
  const o = { facilities: FACILITIES, nowMs: NOW };
  it('accepts a good report and a manual-mode report', () => {
    expect(validateReport(report('r1'), o).ok).toBe(true);
    expect(validateReport(report('r2', { manualMode: true, photos: [] }), o).ok).toBe(true);
  });
  it('rejects bad shapes', () => {
    const bad = [
      [null], [[]], [report('r1', { extra: 1 })], [report('bad id!')], [report('r1', { facilityId: 'nope' })], [report('r1', { zoneId: 'z-nope' })],
      [report('r1', { category: 'elevator' })], [report('r1', { declaredDefects: [] })], [report('r1', { declaredDefects: ['no_seating'] })],
      [report('r1', { declaredDefects: ['out_of_service', 'out_of_service'] })], [report('r1', { capturedAt: 'yesterday' })],
      [report('r1', { capturedAt: '2026-12-09T09:00:00Z' })], [report('r1', { capturedAt: '2026-10-01T09:00:00Z' })],
      [report('r1', { photos: [] })], [report('r1', { manualMode: true })], [report('r1', { photos: [photo('a'), photo('b'), photo('c'), photo('d'), photo('e')] })],
      [report('r1', { photos: [photo('a', { sha256: 'abc' })] })], [report('r1', { schemaVersion: 'x/9' })], [report('r1', { photos: 'none' })],
      [report('r1', { photos: [photo('a', { angle: 'upside_down' })] })], [report('r1', { photos: [photo('a', { extra: 1 })] })],
      [report('r1', { note: 'call 9876543210 now' })], [report('r1', { note: 'x'.repeat(600) })], [report('r1', { manualMode: 'yes' })],
    ];
    for (const [r] of bad) expect(validateReport(r, o).ok, JSON.stringify(r)).toBe(false);
  });
  it('requires masking attestation and a person-detection result on every photo', () => {
    expect(validateReport(report('r1', { photos: [photo('a', { privacy: { facesMasked: false, personsMasked: true, maskVersion: 'm1' } })] }), o).ok).toBe(false);
    expect(validateReport(report('r1', { photos: [photo('a', { privacy: undefined })] }), o).ok).toBe(false);
    expect(validateReport(report('r1', { photos: [photo('a', { personDetectedBeforeMask: undefined })] }), o).ok).toBe(false);
    expect(validateReport(report('r1', { photos: [photo('a', { personDetectedBeforeMask: true })] }), o).ok).toBe(true);
  });
  it('rejects embedded media, biometrics and prototype-pollution keys', () => {
    expect(validateReport(report('r1', { photos: [photo('a', { imageData: 'x' })] }), o).ok).toBe(false);
    expect(validateReport(report('r1', { note: 'data:image/png;base64,AAAA' }), o).ok).toBe(false);
    expect(validateReport(report('r1', { faceEmbedding: [1] }), o).ok).toBe(false);
    const polluted = JSON.parse('{"__proto__":{"admin":true},"reportId":"r1"}');
    expect(validateReport(polluted, o).ok).toBe(false);
    expect({}.admin).toBeUndefined();
  });
});

describe('model contract and suggestion', () => {
  it('validates model output', () => {
    expect(validateModelOutput({ modelVersion: 'm1', defects: [{ code: 'blocked', score: 0.9 }] }, 'ramp')).toBeNull();
    expect(validateModelOutput({ modelVersion: 'm1', defects: [{ code: 'blocked', score: 0.9 }] }, 'lift')).toMatch(/invalid/);
    expect(validateModelOutput({ modelVersion: 'm 1', defects: [] }, 'lift')).toMatch(/modelVersion/);
    expect(validateModelOutput({ modelVersion: 'm1', defects: [{ code: 'blocked', score: 2 }] }, 'ramp')).toMatch(/score/);
    expect(validateModelOutput(null, 'ramp')).toMatch(/object/);
    expect(validateModelOutput({ modelVersion: 'm1', defects: 'x' }, 'ramp')).toMatch(/array/);
  });
  it('shows confidence, uncertainty and limitations, and drops low-confidence defects', () => {
    const inference = { ok: true, output: { modelVersion: 'm1', defects: [{ code: 'out_of_service', score: 0.9 }, { code: 'door_fault', score: 0.6 }, { code: 'leveling_fault', score: 0.1 }] } };
    const s = buildSuggestion({ inference, calibrationSteps: STEPS });
    expect(s.advisory).toBe(true);
    expect(s.limitations).toEqual(MODEL_LIMITATIONS);
    expect(s.defects.map((d) => [d.code, d.band])).toEqual([['door_fault', 'medium'], ['out_of_service', 'high']]);
    expect(s.defects.find((d) => d.code === 'out_of_service').uncertainty).toBeCloseTo(0.08, 4);
  });
  it('falls back to manual when there is no usable model or no calibration', () => {
    expect(buildSuggestion({ inference: { ok: false, fallbackReason: 'inference_timeout' } }).mode).toBe('manual_fallback');
    expect(buildSuggestion({ inference: null }).reason).toBe('inference_not_configured');
    const unc = buildSuggestion({ inference: { ok: true, output: { modelVersion: 'm1', defects: [{ code: 'blocked', score: 0.9 }] } }, calibrationSteps: null });
    expect(unc.defects[0]).toMatchObject({ band: 'uncalibrated', confidence: null });
  });
});

describe('priority rules and escalation', () => {
  it('every defect rule matches a real defect code and a valid priority', () => {
    for (const k of Object.keys(DEFECT_RULES)) {
      const [cat, code] = k.split('.');
      expect(CATEGORY_DEFECTS[cat]).toContain(code);
      expect(PRIORITIES).toContain(DEFECT_RULES[k].base);
    }
    for (const c of CATEGORIES) for (const d of CATEGORY_DEFECTS[c]) expect(DEFECT_RULES[`${c}.${d}`], `${c}.${d}`).toBeDefined();
  });
  it('takes the highest base priority and explains it', () => {
    const r = prioritize({ category: 'signage', defects: ['illegible', 'missing_directional'] });
    expect(r.priority).toBe('P3_routine');
    expect(r.reasons[0]).toBe('base:P3_routine');
    expect(r.requiresHumanConfirmation).toBe(true);
    expect(r.advisory).toBe(true);
  });
  it('raises an access fault with no step-free alternative to urgent', () => {
    expect(prioritize({ category: 'lift', defects: ['out_of_service'], zone: { alternateStepFreeRoute: true } }).priority).toBe('P2_high');
    const r = prioritize({ category: 'lift', defects: ['out_of_service'], zone: { alternateStepFreeRoute: false } });
    expect(r.priority).toBe('P1_urgent');
    expect(r.reasons).toContain('access_fault_with_no_step_free_alternative');
    expect(prioritize({ category: 'signage', defects: ['illegible'], zone: { alternateStepFreeRoute: false } }).priority).toBe('P4_low');
  });
  it('raises high priority faults in emergency and critical care access zones', () => {
    expect(prioritize({ category: 'ramp', defects: ['slippery_surface'], zone: { kind: 'emergency' } }).priority).toBe('P1_urgent');
    expect(prioritize({ category: 'ramp', defects: ['slippery_surface'], zone: { kind: 'critical_care_access' } }).priority).toBe('P1_urgent');
    expect(prioritize({ category: 'signage', defects: ['illegible'], zone: { kind: 'emergency' } }).priority).toBe('P4_low');
  });
  it('repeat reports raise routine faults at most to high', () => {
    expect(prioritize({ category: 'signage', defects: ['illegible'], repeatReporters: 3 }).priority).toBe('P3_routine');
    expect(prioritize({ category: 'toilet', defects: ['fixture_broken'], repeatReporters: 2 }).priority).toBe('P3_routine');
    expect(prioritize({ category: 'toilet', defects: ['fixture_broken'], repeatReporters: 3 }).priority).toBe('P2_high');
    expect(prioritize({ category: 'toilet', defects: ['fixture_broken'], repeatReporters: 50 }).priority).toBe('P2_high');
  });
  it('handles unknown defects and is deterministic', () => {
    expect(prioritize({ category: 'lift', defects: ['nope'] }).priority).toBeNull();
    expect(prioritize({ category: 'lift', defects: [] }).priority).toBeNull();
    const a = prioritize({ category: 'lift', defects: ['door_fault', 'out_of_service'], zone: { kind: 'opd' } });
    expect(prioritize({ category: 'lift', defects: ['out_of_service', 'door_fault'], zone: { kind: 'opd' } })).toEqual(a);
  });
  it('computes escalation levels at the boundaries', () => {
    const sla = DEFAULT_POLICY.slaHours.P2_high;
    expect(escalationLevel('P2_high', sla - 0.01).level).toBe(0);
    expect(escalationLevel('P2_high', sla)).toMatchObject({ level: 1, target: 'facility_supervisor', overdue: true });
    expect(escalationLevel('P2_high', sla * 2).level).toBe(2);
    expect(escalationLevel('P2_high', sla * 4)).toMatchObject({ level: 3, target: 'external_grievance_officer' });
    expect(escalationLevel('P9', 10).level).toBe(0);
    expect(escalationLevel('P2_high', -1).level).toBe(0);
    expect(escalationPath('P1_urgent').ladder.map((l) => l.afterHours)).toEqual([24, 48, 96]);
    expect(escalationPath('P1_urgent').emergencyNote).toMatch(/emergency/);
  });
});

describe('duplicate clustering and before/after', () => {
  const base = (id, over = {}) => ({ reportId: id, facilityId: 'f', zoneId: 'z', category: 'lift', declaredDefects: ['out_of_service'], capturedAt: '2026-12-01T00:00:00Z', photoHashes: [sha256Hex(id)], ...over });
  it('clusters the same fault, not other places, categories or old reports', () => {
    const list = [base('a'), base('b'), base('c', { zoneId: 'z2' }), base('d', { category: 'ramp', declaredDefects: ['blocked'] }), base('e', { capturedAt: '2026-10-01T00:00:00Z' }), base('f2', { declaredDefects: ['door_fault'] })];
    const clusters = clusterReports(list);
    expect(clusters.find((c) => c.reportIds.includes('a')).reportIds).toEqual(['a', 'b']);
    expect(clusters.length).toBe(5);
  });
  it('joins reports that share a photo hash and is order independent', () => {
    const shared = sha256Hex('same');
    const list = [base('a', { photoHashes: [shared] }), base('b', { zoneId: 'other', photoHashes: [shared] }), base('c', { zoneId: 'z3' })];
    const r1 = clusterReports(list); const r2 = clusterReports([...list].reverse());
    expect(r1).toEqual(r2);
    expect(r1.find((c) => c.reportIds.includes('a')).reportIds).toEqual(['a', 'b']);
  });
  it('compares before and after without verifying the repair', () => {
    const before = report('b1', { declaredDefects: ['out_of_service', 'door_fault'] });
    const after = report('a1', { declaredDefects: ['door_fault'], capturedAt: '2026-12-08T09:30:00Z' });
    const r = compareBeforeAfter({ ...before, photoAngles: ['wide'] }, { ...after, photoAngles: ['wide'] });
    expect(r).toMatchObject({ ok: true, resolved: ['out_of_service'], persisting: ['door_fault'], newDefects: [], comparableViews: true, verified: false });
    expect(compareBeforeAfter(before, report('a2', { zoneId: 'z-er', capturedAt: '2026-12-08T09:30:00Z' })).problems).toContain('zoneId_differs');
    expect(compareBeforeAfter(before, report('a3', { capturedAt: '2026-12-08T08:00:00Z' })).problems).toContain('after_not_later_than_before');
    expect(compareBeforeAfter(null, after).ok).toBe(false);
  });
});

describe('robustness evaluation', () => {
  function synthetic(seed) {
    const rnd = seededRandom(seed); const out = [];
    const dims = { weather: ['dry', 'rain'], lighting: ['day', 'dim'], device: ['phone_a', 'phone_b'], angle: ['front', 'oblique'] };
    for (let i = 0; i < 400; i += 1) {
      const g = { weather: dims.weather[i % 2], lighting: dims.lighting[Math.floor(i / 2) % 2], device: dims.device[Math.floor(i / 4) % 2], angle: dims.angle[Math.floor(i / 8) % 2] };
      const truth = rnd() < 0.5 ? 'faulty' : 'ok';
      // Synthetic weakness: dim light is much worse.
      const wrong = rnd() < (g.lighting === 'dim' ? 0.35 : 0.05);
      out.push({ truth, predicted: wrong ? (truth === 'ok' ? 'faulty' : 'ok') : truth, ...g, quality: g.lighting === 'dim' ? 'low' : 'good' });
    }
    return out;
  }
  it('reports per-dimension results and flags the weak group', () => {
    const r = evaluateRobustness(synthetic(7), { labels: ['faulty', 'ok'] });
    expect(Object.keys(r.dimensions).sort()).toEqual(['angle', 'device', 'lighting', 'weather']);
    expect(r.gaps.some((g) => g.dimension === 'lighting' && g.group === 'dim' && g.issue === 'accuracy_gap')).toBe(true);
    expect(r.releaseRecommendation).toBe('limited');
    expect(evaluateRobustness(synthetic(7), { labels: ['faulty', 'ok'] })).toEqual(r);
  });
  it('flags groups with too little data and blocks a weak overall model', () => {
    const few = synthetic(3).slice(0, 30);
    expect(evaluateRobustness(few, { labels: ['faulty', 'ok'], minGroupSize: 20 }).gaps.some((g) => g.issue === 'insufficient_data')).toBe(true);
    const bad = synthetic(3).map((s) => ({ ...s, predicted: s.truth === 'ok' ? 'faulty' : 'ok' }));
    expect(evaluateRobustness(bad, { labels: ['faulty', 'ok'] }).releaseRecommendation).toBe('block');
    expect(() => evaluateRobustness([], { labels: ['a'] })).toThrow();
  });
});

describe('service: submission', () => {
  it('accepts a report, runs the model, proposes a priority and records an audit event', async () => {
    const { svc } = makeService({ inferFn: modelSays([{ code: 'out_of_service', score: 0.95 }]) });
    const r = await svc.submit(A.rep1, report('r1'));
    expect(r.ok).toBe(true);
    expect(r.report.suggestion).toMatchObject({ mode: 'model_assisted', advisory: true });
    expect(r.report.suggestion.limitations.length).toBeGreaterThan(0);
    expect(r.report.provisional.priority).toBe('P2_high');
    expect(r.report.status).toBe('submitted');
    expect(r.escalationPath.ladder.length).toBe(3);
    expect(svc.audit.entries().map((e) => e.type)).toContain('report.submitted');
  });
  it('stores hashes only: no raw image, no pixel data', async () => {
    const { svc } = makeService();
    const r = await svc.submit(A.rep1, report('r1'));
    const text = JSON.stringify(r.report);
    expect(text).not.toMatch(/data:|base64|pixels/);
    expect(r.report.photos[0]).toMatchObject({ reviewerMustConfirmNoPeople: true });
  });
  it('asks for a retake with guidance when a photo is too blurry and stores nothing', async () => {
    const { svc } = makeService();
    const r = await svc.submit(A.rep1, report('r1', { photos: [photo('x', { blurVariance: 3 })] }));
    expect(r).toMatchObject({ ok: false, code: 'retake_required' });
    expect(r.guidance[0]).toMatch(/steady/);
    expect(svc.get(A.rev1, 'r1').code).toBe('not_found');
  });
  it('manual inspection mode works with no photo and no model call', async () => {
    let called = 0;
    const { svc } = makeService({ inferFn: () => { called += 1; return { modelVersion: 'm', defects: [] }; } });
    const r = await svc.submit(A.rep1, report('r1', { manualMode: true, photos: [] }));
    expect(r.ok).toBe(true);
    expect(r.report.suggestion).toMatchObject({ mode: 'manual_fallback', reason: 'manual_mode' });
    expect(called).toBe(0);
  });
  it('falls back to manual when the model throws, times out or returns junk', async () => {
    for (const inferFn of [() => { throw new Error('boom'); }, () => ({ modelVersion: 'm', defects: [{ code: 'x', score: 3 }] }), () => null]) {
      const { svc } = makeService({ inferFn });
      const r = await svc.submit(A.rep1, report('r1'));
      expect(r.ok).toBe(true);
      expect(r.report.suggestion.mode).toBe('manual_fallback');
      expect(svc.audit.entries().some((e) => e.type === 'inference.fallback')).toBe(true);
    }
  });
  it('model suggestions never change the provisional priority, but flag extra defects for review', async () => {
    const { svc } = makeService({ inferFn: modelSays([{ code: 'door_fault', score: 0.99 }]) });
    const r = await svc.submit(A.rep1, report('r1', { category: 'signage', declaredDefects: ['illegible'], zoneId: 'z-wait' }));
    expect(r.report.provisional.priority).toBe('P4_low');
    expect(r.report.suggestion.defects).toEqual([]); // door_fault is not a signage code, so the output was rejected and manual used
    const { svc: s2 } = makeService({ inferFn: modelSays([{ code: 'no_tactile_or_braille', score: 0.99 }]) });
    const r2 = await s2.submit(A.rep1, report('r2', { category: 'signage', declaredDefects: ['illegible'], zoneId: 'z-wait' }));
    expect(r2.report.additionalModelDefects).toEqual(['no_tactile_or_braille']);
    expect(r2.report.provisional.priority).toBe('P4_low');
  });
  it('is idempotent for the same content and reports a conflict for different content', async () => {
    const { svc } = makeService();
    await svc.submit(A.rep1, report('r1'));
    expect((await svc.submit(A.rep1, report('r1'))).duplicate).toBe(true);
    const c = await svc.submit(A.rep1, report('r1', { declaredDefects: ['door_fault'] }));
    expect(c).toMatchObject({ ok: false, code: 'conflict' });
  });
  it('rejects patient data, emergencies and unknown roles, and never logs the content', async () => {
    const { svc } = makeService();
    const p = await svc.submit(A.rep1, report('r1', { note: 'UHID 998877 is in the corridor' }));
    expect(p.code).toBe('patient_data');
    const e = await svc.submit(A.rep1, report('r2', { note: 'a person is trapped inside' }));
    expect(e.code).toBe('emergency_redirect');
    expect(e.message).toMatch(/emergency number/);
    expect((await svc.submit({ id: 'x1', role: 'stranger' }, report('r3'))).code).toBe('forbidden');
    expect((await svc.submit(null, report('r3'))).code).toBe('forbidden');
    expect(JSON.stringify(svc.audit.entries())).not.toMatch(/998877|trapped/);
    expect(svc.audit.verify().ok).toBe(true);
  });
  it('syncs an offline batch with a result per report', async () => {
    const { svc } = makeService();
    const r = await svc.syncBatch(A.rep1, [report('r1'), report('r1'), report('r2', { zoneId: 'nope' }), report('r3', { photos: [photo('z', { blurVariance: 1 })] })]);
    expect(r.results.map((x) => x.result)).toEqual(['accepted', 'duplicate', 'rejected', 'rejected']);
    expect((await svc.syncBatch(A.rep1, [])).code).toBe('invalid_batch');
    expect((await svc.syncBatch(A.aud, [report('r9')])).code).toBe('forbidden');
  });
});

describe('service: access control', () => {
  it('lets a reporter see only their own reports; reviewers and auditors see all', async () => {
    const { svc } = makeService();
    await svc.submit(A.rep1, report('r1'));
    expect(svc.get(A.rep1, 'r1').ok).toBe(true);
    expect(svc.get(A.rep2, 'r1').code).toBe('forbidden');
    expect(svc.get(A.rev1, 'r1').ok).toBe(true);
    expect(svc.get(A.aud, 'r1').ok).toBe(true);
    expect(svc.get(A.mnt, 'r1').code).toBe('forbidden');
    expect(svc.get(A.rep1, 'missing').code).toBe('not_found');
    expect(svc.audit.entries().some((e) => e.type === 'access.denied')).toBe(true);
  });
  it('gives each role only its own actions', () => {
    expect(ROLE_PERMISSIONS.reporter).not.toContain('decide');
    expect(ROLE_PERMISSIONS.maintenance).not.toContain('create_work_order');
    expect(ROLE_PERMISSIONS.auditor).not.toContain('decide');
    expect(ROLE_PERMISSIONS.privacy_officer).not.toContain('view_all');
  });
  it('only the privacy officer and auditor read the audit log', async () => {
    const { svc } = makeService();
    expect(svc.auditView(A.rep1).code).toBe('forbidden');
    expect(svc.auditView(A.aud).ok).toBe(true);
    expect(svc.auditView(A.priv).verify.ok).toBe(true);
  });
});

describe('service: human confirmation, overrides and appeal', () => {
  async function setup(extra = {}) {
    const ctx = makeService(extra);
    await ctx.svc.submit(A.rep1, report('r1', { declaredDefects: ['out_of_service', 'door_fault'] }));
    return ctx;
  }
  it('queues most urgent first', async () => {
    const { svc } = makeService();
    await svc.submit(A.rep1, report('low', { category: 'signage', declaredDefects: ['illegible'], zoneId: 'z-wait' }));
    await svc.submit(A.rep1, report('urgent', { zoneId: 'z-lift-b' }));
    await svc.submit(A.rep1, report('mid', { zoneId: 'z-wait', category: 'ramp', declaredDefects: ['blocked'] }));
    expect(svc.reviewQueue(A.rev1).items.map((i) => i.reportId)).toEqual(['urgent', 'mid', 'low']);
    expect(svc.reviewQueue(A.rep1).code).toBe('forbidden');
  });
  it('requires a human to confirm and records the final priority and overrides', async () => {
    const { svc } = await setup({ inferFn: modelSays([{ code: 'out_of_service', score: 0.95 }, { code: 'leveling_fault', score: 0.9 }]) });
    expect(svc.get(A.rev1, 'r1').report.confirmed).toBeNull();
    const c = svc.confirm(A.rev1, 'r1', ['out_of_service', 'leveling_fault'], { note: 'checked on site' });
    expect(c.ok).toBe(true);
    expect(c.report.status).toBe('confirmed');
    expect(c.report.confirmed.overrides).toMatchObject({ removedFromDeclared: ['door_fault'], addedByReviewer: ['leveling_fault'], modelSuggestionsAccepted: ['leveling_fault', 'out_of_service'] });
    expect(c.report.confirmed.priority).toBe('P2_high');
    expect(svc.audit.entries().some((e) => e.type === 'review.decided' && e.data.decision === 'corrected')).toBe(true);
  });
  it('blocks self review, reporters and bad input', async () => {
    const { svc } = await setup();
    expect(svc.confirm(A.rep1, 'r1', ['out_of_service']).code).toBe('forbidden');
    expect(svc.confirm({ id: 'rep1', role: 'facility_reviewer' }, 'r1', ['out_of_service']).code).toBe('self_review_not_allowed');
    expect(svc.confirm(A.rev1, 'r1', ['blocked']).code).toBe('invalid_defects');
    expect(svc.confirm(A.rev1, 'r1', ['out_of_service', 'out_of_service']).code).toBe('invalid_defects');
    expect(svc.confirm(A.rev1, 'r1', 'out_of_service').code).toBe('invalid_defects');
    expect(svc.confirm(A.rev1, 'r1', ['out_of_service'], { note: 'call 9876543210' }).code).toBe('invalid_note');
    expect(svc.confirm(A.rev1, 'nope', ['out_of_service']).code).toBe('not_found');
    expect(svc.confirm(A.rev1, 'r1', ['out_of_service']).ok).toBe(true);
    expect(svc.confirm(A.rev2, 'r1', ['out_of_service']).code).toBe('bad_state');
  });
  it('dismisses with an empty list, lets the reporter appeal and needs a different reviewer to resolve', async () => {
    const { svc } = await setup();
    expect(svc.confirm(A.rev1, 'r1', [], { note: 'not found on site' }).report.status).toBe('dismissed');
    expect(svc.appeal(A.rep2, 'r1', 'it is still broken').code).toBe('forbidden');
    expect(svc.appeal(A.rep1, 'r1', '').ok).toBe(false);
    expect(svc.appeal(A.rep1, 'r1', 'the lift is still out of service').report.status).toBe('appealed');
    expect(svc.resolveAppeal(A.rev1, 'r1', { outcome: 'upheld', confirmedDefects: ['out_of_service'] }).code).toBe('forbidden');
    const lead2 = { id: 'rev1', role: 'lead_reviewer' };
    expect(svc.resolveAppeal(lead2, 'r1', { outcome: 'upheld', confirmedDefects: ['out_of_service'] }).code).toBe('four_eyes_required');
    expect(svc.resolveAppeal(A.lead, 'r1', { outcome: 'upheld', confirmedDefects: [] }).code).toBe('invalid_defects');
    const done = svc.resolveAppeal(A.lead, 'r1', { outcome: 'upheld', confirmedDefects: ['out_of_service'], note: 'verified by photo' });
    expect(done.report.status).toBe('confirmed');
    expect(done.report.confirmed.priority).toBe('P2_high');
  });
  it('a rejected appeal keeps the original decision', async () => {
    const { svc } = await setup();
    svc.confirm(A.rev1, 'r1', ['out_of_service']);
    svc.appeal(A.rep1, 'r1', 'priority should be higher');
    const r = svc.resolveAppeal(A.lead, 'r1', { outcome: 'rejected', note: 'rules applied correctly' });
    expect(r.report.status).toBe('confirmed');
    expect(r.report.confirmed.priority).toBe('P2_high');
  });
});

describe('service: work orders, repair, escalation, retention', () => {
  async function confirmed(svc, id = 'r1', over = {}, reporter = A.rep1) {
    await svc.submit(reporter, report(id, over));
    return svc.confirm(A.rev1, id, over.declaredDefects || ['out_of_service']);
  }
  it('creates a work order only after confirmation and only for permitted roles', async () => {
    const { svc } = makeService();
    await svc.submit(A.rep1, report('r1'));
    expect(svc.createWorkOrder(A.rev1, 'r1').code).toBe('not_confirmed');
    svc.confirm(A.rev1, 'r1', ['out_of_service']);
    expect(svc.createWorkOrder(A.mnt, 'r1').code).toBe('forbidden');
    const w = svc.createWorkOrder(A.rev1, 'r1');
    expect(w).toMatchObject({ ok: true, created: true });
    expect(w.workOrder.id).toBe('wo-00001');
    expect(svc.createWorkOrder(A.rev1, 'r1')).toMatchObject({ ok: true, created: false });
  });
  it('links a duplicate report to the open work order instead of creating another', async () => {
    const { svc } = makeService();
    await confirmed(svc, 'r1');
    await confirmed(svc, 'r2', {}, A.rep2);
    const w1 = svc.createWorkOrder(A.rev1, 'r1');
    const w2 = svc.createWorkOrder(A.rev1, 'r2');
    expect(w2).toMatchObject({ created: false, linked: true });
    expect(w2.workOrder.id).toBe(w1.workOrder.id);
    expect(w2.workOrder.linkedReportIds).toEqual(['r1', 'r2']);
    expect(svc.listWorkOrders(A.aud).workOrders.length).toBe(1);
  });
  it('counts distinct reporters in a cluster toward the repeat rule', async () => {
    const { svc } = makeService();
    const over = { category: 'toilet', declaredDefects: ['fixture_broken'], zoneId: 'z-wait' };
    const r = [];
    for (const [i, who] of [A.rep1, A.rep2, A.rep3].entries()) r.push(await svc.submit(who, report(`t${i}`, over)));
    expect(r.map((x) => x.report.provisional.priority)).toEqual(['P3_routine', 'P3_routine', 'P2_high']);
    await svc.submit(A.rep1, report('t-same-person', over));
    expect((await svc.submit(A.rep1, report('t-same-person2', over))).report.cluster.distinctReporters).toBe(3);
  });
  it('closes a work order only after maintenance reports a repair and a reviewer verifies it', async () => {
    const { svc } = makeService();
    await confirmed(svc);
    const id = svc.createWorkOrder(A.rev1, 'r1').workOrder.id;
    expect(svc.verifyRepair(A.rev1, id).code).toBe('bad_state');
    expect(svc.updateWorkOrder(A.rev1, id, 'repaired').code).toBe('forbidden');
    expect(svc.updateWorkOrder(A.mnt, id, 'closed').code).toBe('bad_state');
    expect(svc.updateWorkOrder(A.mnt, id, 'in_progress').ok).toBe(true);
    expect(svc.updateWorkOrder(A.mnt, id, 'repaired').ok).toBe(true);
    const bad = svc.verifyRepair(A.rev1, id, { stillFaulty: true });
    expect(bad.workOrder).toMatchObject({ status: 'in_progress', repairVerified: false });
    svc.updateWorkOrder(A.mnt, id, 'repaired');
    expect(svc.verifyRepair(A.rev1, id).workOrder).toMatchObject({ status: 'done', repairVerified: true });
    expect(svc.updateWorkOrder(A.mnt, id, 'in_progress').code).toBe('bad_state');
  });
  it('lists overdue work orders with their escalation target', async () => {
    const { svc, clock } = makeService();
    await confirmed(svc, 'r1', { zoneId: 'z-lift-b' });
    svc.createWorkOrder(A.rev1, 'r1');
    expect(svc.overdue(A.aud).items).toEqual([]);
    clock.t += 25 * 3600000;
    expect(svc.overdue(A.aud).items[0]).toMatchObject({ priority: 'P1_urgent', level: 1, target: 'facility_supervisor' });
    clock.t += 80 * 3600000;
    expect(svc.overdue(A.lead).items[0].level).toBe(3);
    expect(svc.overdue(A.mnt).code).toBe('forbidden');
  });
  it('purges only expired, finished reports and leaves a hash tombstone', async () => {
    const { svc, clock } = makeService();
    await confirmed(svc, 'r1');
    await svc.submit(A.rep2, report('r2', { category: 'signage', declaredDefects: ['illegible'], zoneId: 'z-wait' }));
    svc.createWorkOrder(A.rev1, 'r1');
    clock.t += 800 * 86400000;
    expect(svc.purgeExpired(A.rev1).code).toBe('forbidden');
    const p = svc.purgeExpired(A.priv);
    expect(p.purged).toBe(0); // r1 has an open work order, r2 is still waiting for review
    const wo = svc.listWorkOrders(A.aud).workOrders[0];
    svc.updateWorkOrder(A.mnt, wo.id, 'repaired'); svc.verifyRepair(A.rev1, wo.id);
    svc.confirm(A.rev1, 'r2', []);
    const p2 = svc.purgeExpired(A.priv);
    expect(p2.purged).toBe(2);
    expect(p2.tombstones[0]).toMatchObject({ class: 'report' });
    expect(p2.tombstones[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(svc.get(A.rev1, 'r1').code).toBe('not_found');
  });
  it('keeps a verifiable audit chain and detects tampering', async () => {
    const { svc } = makeService();
    await confirmed(svc);
    svc.createWorkOrder(A.rev1, 'r1');
    const entries = svc.audit.entries();
    expect(verifyAuditChain(entries).ok).toBe(true);
    const tampered = JSON.parse(JSON.stringify(entries));
    tampered[1].data.provisionalPriority = 'P4_low';
    expect(verifyAuditChain(tampered).ok).toBe(false);
    expect(JSON.stringify(entries)).not.toMatch(/[0-9a-f]{64}.*sha256/); // photo hashes are not copied into audit data
  });
});

describe('accessible messages', () => {
  it('describes a result in plain text with limits, next steps and a fallback locale', async () => {
    const { svc } = makeService({ inferFn: modelSays([{ code: 'out_of_service', score: 0.95 }]) });
    const r = await svc.submit(A.rep1, report('r1'));
    const d = describeResult(r.report);
    expect(d.headline).toMatch(/can be wrong/);
    expect(d.details.join(' ')).toMatch(/Proposed priority P2_high/);
    expect(d.details.join(' ')).toMatch(/not a safety, accessibility or legal finding/);
    expect(d.nextSteps[0]).toMatch(/72 hours/);
    expect(messageCatalog.t('hi', 'emergency.redirect')).toMatch(/emergency number/);
    expect(messageCatalog.t('en', 'privacy.no_patient_data')).toMatch(/patient names/);
    expect(describeResult({ category: 'ramp', suggestion: { mode: 'manual_fallback', reason: 'manual_mode', defects: [] }, provisional: { priority: 'P3_routine', slaHours: 240 } }).headline).toMatch(/inspect this report by hand/);
  });
  it('ASCII only: no emoji or non-ASCII in the user-facing strings', () => {
    const all = [...MODEL_LIMITATIONS, ...captureGuidance('lift').warnings, ...Object.values(MESSAGES)];
    // eslint-disable-next-line no-control-regex
    for (const s of all) expect(/^[\x00-\x7f]*$/.test(s)).toBe(true);
  });
});
