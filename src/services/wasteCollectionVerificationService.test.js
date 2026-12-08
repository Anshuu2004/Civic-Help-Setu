// All data in this file is synthetic and seeded. Nothing here is real ownership, location or model data.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as M from './wasteCollectionVerificationService.js';

const NOW = '2026-12-08T10:00:00.000Z';
const hash = (n) => M.sha256Hex(`evidence-${n}`);
const CLS = 'overflow';
const OTHER_CLS = 'scattered_waste';
const CARD = { modelId: 'synthetic-detector', version: '0.0.1-synthetic', evaluated: true, evaluationRef: 'synthetic-fixture-eval', calibration: { default: { a: 1, b: 0 } } };
const GOOD_Q = { width: 1280, height: 960, laplacianVariance: 180, meanLuma: 120, overExposedFraction: 0.02, rainStreakScore: 0 };
const CTX = {
  wards: [
    { wardId: 'ward-07', ulbDesk: 'desk-ulb-07', bbox: { minLat: 12.96, maxLat: 12.99, minLng: 77.58, maxLng: 77.61 } },
    { wardId: 'ward-08', ulbDesk: 'desk-ulb-08', bbox: { minLat: 12.99, maxLat: 13.02, minLng: 77.58, maxLng: 77.61 } },
  ],
  collectionPoints: [
    { pointId: 'cp-0001', wardId: 'ward-07', lat: 12.97, lng: 77.5925, contractorDesk: 'desk-contractor-a' },
    { pointId: 'cp-0002', wardId: 'ward-07', lat: 12.98, lng: 77.6, contractorDesk: 'desk-contractor-b' },
  ],
};
const REVIEWER = { id: 'staff-rev-01', role: 'reviewer' };
const REVIEWER2 = { id: 'staff-rev-02', role: 'reviewer' };
const SUP = { id: 'staff-sup-01', role: 'supervisor' };
const CITIZEN = { id: 'rep-citizen-01', role: 'citizen' };
const LATER = '2026-12-09T10:00:00.000Z';
const BASE_LOC = { lat: 12.97001, lng: 77.5925, accuracyM: 8 };
const FAR_LOC = { lat: 20, lng: 70, accuracyM: 5 };
const UNROUTED = { location: FAR_LOC }; // override that leaves routing unresolved

function sub(over = {}) {
  return {
    submissionId: 'sub-0001',
    reporterRef: 'rep-citizen-01',
    capturedAt: '2026-12-08T09:55:00.000Z',
    location: BASE_LOC,
    media: { evidenceSha256: hash(1), mime: 'image/jpeg', redaction: { faces: 'done', plates: 'none_detected' } },
    quality: GOOD_Q,
    capture: { speedMps: 0 },
    note: 'Large hole near the bus stop',
    locale: 'en',
    ...over,
  };
}
const inf = (preds = [{ class: CLS, score: 0.9, areaFraction: 0.2 }]) => ({ status: 'ok', modelVersion: CARD.version, predictions: preds });
const run = (over = {}, extra = {}) => M.triageReport({ submission: sub(over), inference: inf(), modelCard: CARD, context: CTX, now: NOW, auditLog: null, ...extra });
const rec = (over, extra) => { const r = run(over, extra); expect(r.ok, JSON.stringify(r.errors)).toBe(true); return r.record; };
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('hashing and canonical json', () => {
  it('matches known SHA-256 vectors', () => {
    expect(M.sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(M.sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('matches node crypto across block boundaries and unicode', () => {
    for (const s of ['a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(119), 'x'.repeat(1000), 'café € \u{1F600}']) {
      expect(M.sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
  it('canonicalJson ignores key order', () => {
    expect(M.canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe(M.canonicalJson({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  });
});

describe('submission validation and privacy minimisation', () => {
  it('accepts a good submission and rounds location to 5 decimals', () => {
    const r = M.validateSubmission(sub({ location: { lat: 12.9700149, lng: 77.5925151, accuracyM: 8.04 } }), NOW);
    expect(r.ok).toBe(true);
    expect(r.value.location).toEqual({ lat: 12.97001, lng: 77.59252, accuracyM: 8 });
  });
  it('allows a missing location', () => {
    const r = M.validateSubmission(sub({ location: undefined }), NOW);
    expect(r.ok).toBe(true);
    expect(r.value.location).toBeNull();
  });
  it('refuses identity-like fields by name', () => {
    for (const key of ['faceEmbedding', 'licensePlate', 'phone', 'personName', 'biometricTemplate', 'email', 'aadhaar', 'reporterName']) {
      const r = M.validateSubmission({ ...sub(), [key]: 'x' }, NOW);
      expect(r.ok, key).toBe(false);
      expect(r.errors.join(' ')).toContain('forbidden_identity_field');
    }
  });
  it('refuses unknown fields including prototype keys', () => {
    const r = M.validateSubmission(JSON.parse('{"__proto__":{"admin":true},"surprise":1}'), NOW);
    expect(r.ok).toBe(false);
    const r2 = M.validateSubmission({ ...sub(), surprise: 1 }, NOW);
    expect(r2.errors).toContain('unknown_field:surprise');
    expect({}.admin).toBeUndefined();
  });
  it('validates ids, times, location, hash and media type', () => {
    const bad = (over) => M.validateSubmission(sub(over), NOW).errors;
    expect(bad({ submissionId: '../etc/passwd' })).toContain('submission_id_invalid');
    expect(bad({ reporterRef: 'a b' })).toContain('reporter_ref_invalid');
    expect(bad({ capturedAt: 'yesterday' })).toContain('captured_at_invalid');
    expect(bad({ capturedAt: '2026-12-08T11:00:00.000Z' })).toContain('captured_at_in_future');
    expect(bad({ capturedAt: '2026-12-01T10:00:00.000Z' })).toContain('captured_at_too_old');
    expect(bad({ location: { lat: 91, lng: 0, accuracyM: 5 } })).toContain('location_invalid');
    expect(bad({ location: { lat: 10, lng: 0, accuracyM: -1 } })).toContain('location_accuracy_invalid');
    expect(bad({ location: { lat: NaN, lng: 0, accuracyM: 5 } })).toContain('location_invalid');
    expect(bad({ media: { evidenceSha256: 'xyz', mime: 'image/jpeg' } })).toContain('evidence_hash_invalid');
    expect(bad({ media: { evidenceSha256: hash(1), mime: 'application/x-msdownload' } })).toContain('media_type_unsupported');
    expect(bad({ media: undefined })).toContain('media_missing');
    expect(M.validateSubmission(null, NOW).ok).toBe(false);
    expect(M.validateSubmission([], NOW).ok).toBe(false);
  });
  it('strips contact data, markup and control characters from notes', () => {
    const n = M.sanitizeNote('call me 98765 43210 or a.b@example.org <script>alert(1)</script>\u0000 ok');
    expect(n).not.toMatch(/example|98765|<|>/);
    expect(n.includes(String.fromCharCode(0))).toBe(false);
    expect(n).toContain('[removed]');
    expect(M.sanitizeNote('x'.repeat(1000)).length).toBe(280);
    expect(M.sanitizeNote(undefined)).toBe('');
    expect(() => M.sanitizeNote(42)).toThrow(M.TriageError);
  });
  it('requires a valid `now`', () => {
    expect(() => M.validateSubmission(sub(), 'not a time')).toThrow(M.TriageError);
    expect(() => M.toMs(undefined)).toThrow();
  });
});

describe('safe upload handling', () => {
  const head = (bytes) => [...bytes, ...new Array(12 - bytes.length).fill(0)];
  const jpg = head([0xff, 0xd8, 0xff, 0xe0]);
  const png = head([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
  const mp4 = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d];
  const f = (over) => ({ headBytes: jpg, declaredMime: 'image/jpeg', sizeBytes: 2000, sha256: hash(1), ...over });
  it('accepts jpeg, png, webp and mp4 and names files from the hash', () => {
    expect(M.validateUpload(f())).toMatchObject({ ok: true, kind: 'photo', storageName: `${hash(1).slice(0, 32)}.jpg` });
    expect(M.validateUpload(f({ headBytes: png, declaredMime: 'image/png' })).ok).toBe(true);
    expect(M.validateUpload(f({ headBytes: webp, declaredMime: 'image/webp' })).ok).toBe(true);
    expect(M.validateUpload(f({ headBytes: mp4, declaredMime: 'video/mp4' })).kind).toBe('video');
  });
  it('rejects mismatched, unknown, oversized and malformed uploads', () => {
    expect(M.validateUpload(f({ declaredMime: 'image/png' })).errors).toContain('mime_mismatch');
    expect(M.validateUpload(f({ headBytes: head([0x4d, 0x5a, 0x90]) })).errors).toContain('unsupported_file_type');
    expect(M.validateUpload(f({ sizeBytes: M.UPLOAD_LIMITS.photoBytes + 1 })).errors).toContain('file_too_large');
    expect(M.validateUpload(f({ headBytes: mp4, declaredMime: 'video/mp4', sizeBytes: M.UPLOAD_LIMITS.photoBytes + 1 })).ok).toBe(true);
    expect(M.validateUpload(f({ sizeBytes: 0 })).errors).toContain('size_invalid');
    expect(M.validateUpload(f({ headBytes: [1, 2] })).errors).toContain('signature_missing');
    expect(M.validateUpload(f({ sha256: 'nope' })).errors).toContain('hash_invalid');
    expect(M.validateUpload(null).ok).toBe(false);
    expect(M.validateUpload(f({ fileName: '../../evil.php.jpg' })).storageName).not.toMatch(/evil|\.\./);
  });
});

describe('image quality gate (night, rain, low quality)', () => {
  it('passes a good image with no penalty', () => {
    expect(M.assessQuality(GOOD_Q)).toMatchObject({ usable: true, flags: [], confidencePenalty: 0, forceReview: false });
  });
  it('rejects blurry, dark, tiny and overexposed images with reasons', () => {
    expect(M.assessQuality({ ...GOOD_Q, laplacianVariance: 5 }).rejectReasons).toEqual(['too_blurry']);
    expect(M.assessQuality({ ...GOOD_Q, meanLuma: 8 }).rejectReasons).toEqual(['too_dark']);
    expect(M.assessQuality({ ...GOOD_Q, width: 200 }).rejectReasons).toEqual(['resolution_too_low']);
    expect(M.assessQuality({ ...GOOD_Q, overExposedFraction: 0.8 }).rejectReasons).toEqual(['overexposed']);
  });
  it('keeps night, rain, glare and mild blur but flags and penalises them', () => {
    const night = M.assessQuality({ ...GOOD_Q, meanLuma: 35 });
    expect(night).toMatchObject({ usable: true, forceReview: true });
    expect(night.conditions.night).toBe(true);
    expect(M.assessQuality({ ...GOOD_Q, rainStreakScore: 0.6 }).conditions.rain).toBe(true);
    expect(M.assessQuality({ ...GOOD_Q, overExposedFraction: 0.4 }).flags).toContain('glare');
    expect(M.assessQuality({ ...GOOD_Q, laplacianVariance: 40 }).flags).toContain('soft_blur');
  });
  it('caps the combined penalty', () => {
    const q = M.assessQuality({ ...GOOD_Q, meanLuma: 30, laplacianVariance: 40, rainStreakScore: 0.9, overExposedFraction: 0.4 });
    expect(q.flags.length).toBe(4);
    expect(q.confidencePenalty).toBe(0.45);
    expect(q.confidencePenalty).toBeLessThanOrEqual(M.QUALITY_POLICY.maxPenalty);
  });
  it('rejects missing or non-finite metrics', () => {
    expect(M.assessQuality(undefined).rejectReasons).toEqual(['quality_metrics_missing']);
    expect(M.assessQuality({ ...GOOD_Q, meanLuma: NaN }).rejectReasons).toEqual(['quality_metrics_missing']);
    expect(M.assessQuality({ width: 800 }).usable).toBe(false);
  });
  it('rejects unsafe captures (moving fast, hazardous position)', () => {
    expect(M.assessQuality(GOOD_Q, { speedMps: 12 }).rejectReasons).toContain('unsafe_capture_moving');
    expect(M.assessQuality(GOOD_Q, { hazardousPosition: true }).rejectReasons).toContain('unsafe_capture_position');
    expect(M.assessQuality(GOOD_Q, { speedMps: 1 }).usable).toBe(true);
  });
});

describe('calibration', () => {
  const overconfident = () => {
    const rnd = mulberry32(42);
    return Array.from({ length: 600 }, () => {
      const score = 0.5 + rnd() * 0.49;
      return { score, correct: rnd() < score - 0.25 ? 1 : 0 };
    });
  };
  it('is the identity with default parameters', () => {
    expect(M.applyCalibration(0.7)).toBeCloseTo(0.7, 6);
    expect(M.applyCalibration(0)).toBeLessThan(0.001);
    expect(M.applyCalibration(1)).toBeGreaterThan(0.999);
  });
  it('rejects scores outside 0..1', () => {
    for (const s of [-0.1, 1.1, NaN, '0.5']) expect(() => M.applyCalibration(s)).toThrow(M.TriageError);
  });
  it('fitted calibration lowers expected calibration error on an overconfident model', () => {
    const data = overconfident();
    const before = M.expectedCalibrationError(data);
    const params = M.fitPlatt(data);
    const after = M.expectedCalibrationError(data.map((s) => ({ score: M.applyCalibration(s.score, params), correct: s.correct })));
    expect(before).toBeGreaterThan(0.15);
    expect(after).toBeLessThan(before / 2);
  });
  it('fitting is deterministic and needs enough samples', () => {
    const data = overconfident();
    expect(M.fitPlatt(data)).toEqual(M.fitPlatt(data));
    expect(() => M.fitPlatt(data.slice(0, 5))).toThrow(M.TriageError);
  });
  it('ECE is 0 for an empty set and small for a calibrated one', () => {
    expect(M.expectedCalibrationError([])).toBe(0);
    expect(M.expectedCalibrationError([{ score: 1, correct: 1 }, { score: 0.95, correct: 1 }])).toBeLessThan(0.05);
  });
});

describe('model card and prediction interpretation', () => {
  it('requires an evaluated, versioned model', () => {
    expect(M.validateModelCard(CARD).ok).toBe(true);
    expect(M.validateModelCard({ ...CARD, evaluated: false }).errors).toContain('model_not_evaluated');
    expect(M.validateModelCard({ ...CARD, version: '' }).errors).toContain('model_version_invalid');
    expect(M.validateModelCard({ ...CARD, evaluationRef: '' }).errors).toContain('evaluation_ref_missing');
    expect(M.validateModelCard(null).errors).toEqual(['model_card_missing']);
  });
  it('drops classes outside the domain list, including people and vehicles', () => {
    const r = M.interpretPredictions([{ class: 'person', score: 0.99 }, { class: 'vehicle', score: 0.99 }, { class: '__proto__', score: 0.9 }, { class: 'constructor', score: 0.9 }, { class: CLS, score: 0.9 }], CARD);
    expect(r.suggestions.map((s) => s.class)).toEqual([CLS]);
    expect(r.dropped.filter((d) => d.reason === 'class_not_allowed').length).toBe(4);
  });
  it('applies the class threshold and the quality penalty', () => {
    const th = M.DOMAIN.classes[CLS].threshold;
    expect(M.interpretPredictions([{ class: CLS, score: th - 0.01 }], CARD).suggestions).toHaveLength(0);
    expect(M.interpretPredictions([{ class: CLS, score: th + 0.01 }], CARD).suggestions).toHaveLength(1);
    expect(M.interpretPredictions([{ class: CLS, score: th + 0.01 }], CARD, 0.3).suggestions).toHaveLength(0);
  });
  it('sorts by confidence and reports bands', () => {
    const r = M.interpretPredictions([{ class: OTHER_CLS, score: 0.9 }, { class: CLS, score: 0.95 }], CARD);
    expect(r.suggestions[0].class).toBe(CLS);
    expect(r.suggestions[0].band).toBe('high');
    expect(M.confidenceBand(0.7)).toBe('medium');
    expect(M.confidenceBand(0.2)).toBe('low');
  });
  it('drops invalid scores and tolerates non-list output', () => {
    expect(M.interpretPredictions([{ class: CLS, score: 2 }, { class: CLS, score: 'x' }, null], CARD).suggestions).toHaveLength(0);
    expect(M.interpretPredictions('nope', CARD).suggestions).toEqual([]);
  });
  it('uses per-class calibration', () => {
    const card = { ...CARD, calibration: { [CLS]: { a: 1, b: -3 }, default: { a: 1, b: 0 } } };
    expect(M.interpretPredictions([{ class: CLS, score: 0.9 }], card).suggestions).toHaveLength(0);
    expect(M.interpretPredictions([{ class: OTHER_CLS, score: 0.9 }], card).suggestions).toHaveLength(1);
  });
  it('safeInfer turns failures and bad output into "unavailable"', () => {
    expect(M.safeInfer(() => { throw new Error('boom'); }, {})).toEqual({ status: 'unavailable', reason: 'inference_error' });
    expect(M.safeInfer(() => ({ status: 'ok' }), {}).status).toBe('unavailable');
    expect(M.safeInfer(() => inf(), {}).status).toBe('ok');
  });
});

describe('triage pipeline', () => {
  it('produces an advisory record that needs a human', () => {
    const r = rec();
    expect(r).toMatchObject({ advisory: true, humanConfirmationRequired: true, status: 'pending_review', domain: M.DOMAIN.id });
    expect(r.versions).toMatchObject({ module: M.MODULE_VERSION, ruleset: M.DOMAIN.rulesetVersion, schema: M.SCHEMA_VERSION, model: { id: CARD.modelId, version: CARD.version } });
    expect(r.suggestions[0].class).toBe(CLS);
    expect(r.evidence.sha256).toBe(hash(1));
    expect(r.review).toBeNull();
    expect(r.final).toBeNull();
  });
  it('is deterministic and idempotent on the record id', () => {
    expect(run().record).toEqual(run().record);
    expect(run({ submissionId: 'sub-0002' }).record.recordId).not.toBe(run().record.recordId);
  });
  it('blocks storage until faces and plates are redacted', () => {
    for (const redaction of [{ faces: 'pending', plates: 'done' }, { faces: 'done' }, undefined]) {
      const r = rec({ media: { evidenceSha256: hash(1), mime: 'image/jpeg', redaction } });
      expect(r.status).toBe('blocked_pending_redaction');
      expect(r.suggestions).toEqual([]);
    }
  });
  it('rejects unusable photos with reasons and no suggestions', () => {
    const r = rec({ quality: { ...GOOD_Q, laplacianVariance: 3 } });
    expect(r.status).toBe('rejected_quality');
    expect(r.flags).toContain('too_blurry');
    expect(r.suggestions).toEqual([]);
    expect(rec({ capture: { speedMps: 15 } }).status).toBe('rejected_quality');
  });
  it('night and rain images stay reviewable with lower confidence', () => {
    const clean = rec().suggestions[0].adjustedScore;
    for (const q of [{ ...GOOD_Q, meanLuma: 30 }, { ...GOOD_Q, rainStreakScore: 0.8 }]) {
      const r = rec({ quality: q });
      expect(r.status).toBe('pending_review');
      expect(r.flags).toContain('quality_degraded');
      expect(r.suggestions[0].adjustedScore).toBeLessThan(clean);
    }
  });
  it('falls back to manual review when inference is unavailable, unevaluated or mismatched', () => {
    const cases = [
      { inference: null },
      { inference: { status: 'unavailable', reason: 'timeout' } },
      { modelCard: { ...CARD, evaluated: false } },
      { modelCard: null },
      { inference: { ...inf(), modelVersion: '9.9.9' } },
      { inference: M.safeInfer(() => { throw new Error('down'); }, {}) },
    ];
    for (const c of cases) {
      const r = rec({}, c);
      expect(r.status, JSON.stringify(c)).toBe('needs_manual_review');
      expect(r.fallback.used).toBe(true);
      expect(r.suggestions).toEqual([]);
    }
  });
  it('treats an empty confident set as manual review', () => {
    const r = rec({}, { inference: inf([{ class: CLS, score: 0.1 }]) });
    expect(r.status).toBe('needs_manual_review');
    expect(r.flags).toContain('no_confident_suggestion');
  });
  it('rejects an invalid submission and logs only the codes', () => {
    const log = M.createAuditLog();
    const r = M.triageReport({ submission: { ...sub(), licensePlate: 'AB12CD3456' }, inference: inf(), modelCard: CARD, context: CTX, now: NOW, auditLog: log });
    expect(r.ok).toBe(false);
    expect(r.record).toBeNull();
    expect(JSON.stringify(log.entries())).not.toContain('AB12CD3456');
  });
  it('keeps contact data and exact coordinates out of the record', () => {
    const r = rec({ note: 'mail me x@y.org', location: { lat: 12.9700149, lng: 77.5925151, accuracyM: 8 } });
    const text = JSON.stringify(r);
    expect(text).not.toContain('x@y.org');
    expect(text).not.toContain('12.9700149');
  });
  it('flags a missing location', () => {
    const r = rec({ location: undefined });
    expect(r.flags).toContain('location_missing');
    expect(r.location).toBeNull();
  });
});

describe('human review, work orders and appeals', () => {
  const pending = () => rec();
  it('lets a reviewer confirm, and only then allows a work order', () => {
    const l = M.createAuditLog();
    const r = pending();
    expect(() => M.createWorkOrder(r, { actor: REVIEWER }, { now: NOW, auditLog: l })).toThrow(/human must confirm/);
    const c = M.applyReview(r, { actor: REVIEWER, action: 'confirm' }, { now: NOW, auditLog: l });
    expect(c.status).toBe('confirmed');
    expect(c.review).toMatchObject({ decision: 'confirm', byRole: 'reviewer', overrode: false });
    const wo = M.createWorkOrder(c, { actor: REVIEWER }, { now: LATER, auditLog: l });
    expect(wo).toMatchObject({ basis: 'human_confirmed_review', recordId: c.recordId, evidenceSha256: hash(1) });
    expect(Object.keys(wo).join(' ')).not.toMatch(/reporter|name|phone|email/i);
    expect(l.verify().valid).toBe(true);
  });
  it('supports override with a reason and records that the human overrode the model', () => {
    const c = M.applyReview(pending(), { actor: REVIEWER, action: 'correct', corrections: { class: OTHER_CLS, severity: 4 }, reason: 'Looks different on closer view' }, { now: NOW });
    expect(c.status).toBe('corrected');
    expect(c.final).toMatchObject({ class: OTHER_CLS, severity: 4 });
    expect(c.review).toMatchObject({ overrode: true, suggestedClass: CLS });
  });
  it('enforces permissions, separation of duties and valid input', () => {
    const r = pending();
    const go = (a) => () => M.applyReview(r, a, { now: NOW });
    expect(go({ actor: CITIZEN, action: 'confirm' })).toThrow(/may not review/);
    expect(go({ actor: { id: 'aud-0001', role: 'auditor' }, action: 'confirm' })).toThrow(M.TriageError);
    expect(go({ actor: { id: 'rep-citizen-01', role: 'reviewer' }, action: 'confirm' })).toThrow(/own report/);
    expect(go({ actor: { id: 'x', role: 'reviewer' }, action: 'confirm' })).toThrow(M.TriageError);
    expect(go({ actor: REVIEWER, action: 'delete' })).toThrow(/Action must be/);
    expect(go({ actor: REVIEWER, action: 'dismiss', reason: 'no' })).toThrow(/reason/);
    expect(go({ actor: REVIEWER, action: 'correct', corrections: { class: 'person' }, reason: 'bad class here' })).toThrow(/valid class/);
    expect(go({ actor: REVIEWER, action: 'correct', corrections: { class: CLS, severity: 9 }, reason: 'bad severity' })).toThrow(/Severity/);
    expect(go({ actor: REVIEWER, action: 'correct', reason: 'changes nothing at all' })).toThrow(/change something/);
    expect(go({ actor: undefined, action: 'confirm' })).toThrow(M.TriageError);
  });
  it('does not review rejected, blocked or already-decided records', () => {
    const rejected = rec({ quality: { ...GOOD_Q, meanLuma: 5 } });
    expect(() => M.applyReview(rejected, { actor: REVIEWER, action: 'confirm' }, { now: NOW })).toThrow(/cannot be reviewed/);
    const done = M.applyReview(pending(), { actor: REVIEWER, action: 'confirm' }, { now: NOW });
    expect(() => M.applyReview(done, { actor: REVIEWER2, action: 'dismiss', reason: 'second thoughts' }, { now: NOW })).toThrow(/cannot be reviewed/);
  });
  it('makes a reviewer pick a class when there was no suggestion', () => {
    const manual = rec({}, { inference: null });
    expect(() => M.applyReview(manual, { actor: REVIEWER, action: 'confirm' }, { now: NOW })).toThrow(/class/);
    const ok = M.applyReview(manual, { actor: REVIEWER, action: 'confirm', corrections: { class: CLS, severity: 2 } }, { now: NOW });
    expect(ok.final.class).toBe(CLS);
  });
  it('never mutates the input record', () => {
    const r = pending();
    const before = JSON.stringify(r);
    M.applyReview(r, { actor: REVIEWER, action: 'dismiss', reason: 'duplicate of earlier' }, { now: NOW });
    expect(JSON.stringify(r)).toBe(before);
  });
  it('refuses work orders to the wrong role, dismissed records and unrouted records', () => {
    const c = M.applyReview(pending(), { actor: REVIEWER, action: 'confirm' }, { now: NOW });
    expect(() => M.createWorkOrder(c, { actor: CITIZEN }, { now: NOW })).toThrow(/may not create/);
    const d = M.applyReview(pending(), { actor: REVIEWER, action: 'dismiss', reason: 'not a defect' }, { now: NOW });
    expect(() => M.createWorkOrder(d, { actor: REVIEWER }, { now: NOW })).toThrow(/human must confirm/);
    const far = M.applyReview(rec(UNROUTED), { actor: REVIEWER, action: 'confirm' }, { now: NOW });
    expect(() => M.createWorkOrder(far, { actor: REVIEWER }, { now: NOW })).toThrow(/Routing is unresolved/);
    const fixed = M.applyReview(rec(UNROUTED), { actor: REVIEWER, action: 'correct', corrections: { routingOverride: 'desk-manual-1' }, reason: 'owner confirmed by phone call' }, { now: NOW });
    expect(M.createWorkOrder(fixed, { actor: REVIEWER }, { now: NOW }).routeTo).toBe('desk-manual-1');
  });
  it('lets only the reporter appeal, inside the window, and a different supervisor resolve', () => {
    const l = M.createAuditLog();
    const d = M.applyReview(pending(), { actor: REVIEWER, action: 'dismiss', reason: 'could not see a defect' }, { now: NOW, auditLog: l });
    expect(() => M.submitAppeal(d, { actor: { id: 'rep-other-99', role: 'citizen' }, reasonCode: 'wrong_class' }, { now: LATER })).toThrow(/original reporter/);
    expect(() => M.submitAppeal(d, { actor: CITIZEN, reasonCode: 'because' }, { now: LATER })).toThrow(/Unknown appeal reason/);
    expect(() => M.submitAppeal(d, { actor: CITIZEN, reasonCode: 'new_evidence' }, { now: '2027-02-01T00:00:00.000Z' })).toThrow(/window/);
    expect(() => M.submitAppeal(pending(), { actor: CITIZEN, reasonCode: 'new_evidence' }, { now: LATER })).toThrow(/dismissed or corrected/);
    const a = M.submitAppeal(d, { actor: CITIZEN, reasonCode: 'new_evidence', text: 'Another photo from daylight, call 9876543210' }, { now: LATER, auditLog: l });
    expect(a.status).toBe('appeal_pending');
    expect(a.appeal.text).not.toContain('9876543210');
    expect(() => M.resolveAppeal(a, { actor: REVIEWER2, decision: 'uphold', reason: 'checked again' }, { now: LATER })).toThrow(/supervisor/);
    expect(() => M.resolveAppeal(a, { actor: { id: 'staff-rev-01', role: 'supervisor' }, decision: 'uphold', reason: 'checked again' }, { now: LATER })).toThrow(/original reviewer/);
    expect(() => M.resolveAppeal(a, { actor: SUP, decision: 'maybe', reason: 'checked again' }, { now: LATER })).toThrow(/uphold or overturn/);
    expect(() => M.resolveAppeal(a, { actor: SUP, decision: 'uphold', reason: '' }, { now: LATER })).toThrow(/reason/);
    const up = M.resolveAppeal(a, { actor: SUP, decision: 'uphold', reason: 'Photo still shows no defect' }, { now: LATER, auditLog: l });
    expect(up.status).toBe('dismissed');
    const over = M.resolveAppeal(a, { actor: SUP, decision: 'overturn', corrections: { class: CLS, severity: 3 }, reason: 'New photo shows the problem' }, { now: LATER, auditLog: l });
    expect(over).toMatchObject({ status: 'corrected', final: { class: CLS, severity: 3 } });
    expect(over.appeal.outcome).toBe('overturn');
    expect(() => M.resolveAppeal(d, { actor: SUP, decision: 'uphold', reason: 'no appeal open' }, { now: LATER })).toThrow(/no open appeal/);
    expect(l.verify().valid).toBe(true);
    expect(l.entries().map((e) => e.type)).toEqual(expect.arrayContaining(['review.dismissed', 'appeal.submitted', 'appeal.uphold', 'appeal.overturn']));
  });
});

describe('audit trail', () => {
  it('records the whole flow in a verifiable chain', () => {
    const l = M.createAuditLog();
    const r = run({}, { auditLog: l }).record;
    M.applyReview(r, { actor: REVIEWER, action: 'confirm' }, { now: NOW, auditLog: l });
    const e = l.entries();
    expect(e.map((x) => x.type)).toEqual(['record.created', 'review.confirmed']);
    expect(e[0].details).toMatchObject({ ruleset: M.DOMAIN.rulesetVersion, model: CARD.version });
    expect(e[1].prevHash).toBe(e[0].hash);
    expect(l.verify()).toEqual({ valid: true, brokenAt: null });
    expect(l.head()).toBe(e[1].hash);
  });
  it('detects edited, deleted and reordered entries', () => {
    const l = M.createAuditLog();
    for (let i = 0; i < 4; i += 1) l.append({ type: 'test.event', recordId: 'rec-1', details: { n: i } }, NOW);
    const e = l.entries();
    const edited = JSON.parse(JSON.stringify(e)); edited[1].details.n = 99;
    expect(M.verifyAuditChain(edited)).toEqual({ valid: false, brokenAt: 2 });
    expect(M.verifyAuditChain([e[0], e[2], e[3]]).valid).toBe(false);
    expect(M.verifyAuditChain([e[1], e[0], e[2], e[3]]).valid).toBe(false);
    expect(M.verifyAuditChain(e.slice(0, 2)).valid).toBe(true);
  });
  it('rejects identity-like or oversized details and bad event types', () => {
    const l = M.createAuditLog();
    expect(() => l.append({ type: 'x.y', details: { phone: '1' } }, NOW)).toThrow(M.TriageError);
    expect(() => l.append({ type: 'x.y', details: { faceId: 'a' } }, NOW)).toThrow(M.TriageError);
    expect(() => l.append({ type: 'x.y', details: { note: 'z'.repeat(500) } }, NOW)).toThrow(M.TriageError);
    expect(() => l.append({ type: 'x.y', details: { nested: { a: 1 } } }, NOW)).toThrow(M.TriageError);
    expect(() => l.append({ type: 'Bad Type' }, NOW)).toThrow(M.TriageError);
    expect(() => l.append({ type: 'ok.type' }, 'garbage')).toThrow(M.TriageError);
  });
  it('returns copies so callers cannot rewrite history', () => {
    const l = M.createAuditLog();
    l.append({ type: 'ok.type', details: { a: 1 } }, NOW);
    l.entries()[0].details.a = 2;
    expect(l.verify().valid).toBe(true);
  });
});

describe('duplicate grouping, map and confidence map', () => {
  const near = (id, dLat, extra = {}, over = {}) => rec({ submissionId: id, media: { evidenceSha256: hash(id), mime: 'image/jpeg', redaction: { faces: 'done', plates: 'done' } }, location: { lat: 12.97001 + dLat, lng: 77.5925, accuracyM: 5 }, ...over }, extra);
  it('groups close reports of the same class and separates distant ones', () => {
    const a = near('sub-a-001', 0); const b = near('sub-b-002', 0.00005); const c = near('sub-c-003', 0.002);
    const cl = M.clusterReports([c, b, a], { radiusM: 15 });
    expect(cl.map((x) => x.size).sort()).toEqual([1, 2]);
    expect(cl.find((x) => x.size === 2).memberIds.sort()).toEqual([a.recordId, b.recordId].sort());
  });
  it('is independent of input order', () => {
    const rs = ['sub-a-001', 'sub-b-002', 'sub-c-003', 'sub-d-004'].map((id, i) => near(id, i * 0.00004));
    const ref = JSON.stringify(M.clusterReports(rs, { radiusM: 15 }));
    for (const order of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]]) expect(JSON.stringify(M.clusterReports(order.map((i) => rs[i]), { radiusM: 15 }))).toBe(ref);
  });
  it('does not merge different classes, old reports or reports without location', () => {
    const a = near('sub-a-001', 0);
    const b = near('sub-b-002', 0.00002, { inference: inf([{ class: OTHER_CLS, score: 0.9 }]) });
    expect(M.clusterReports([a, b], { radiusM: 15 })).toHaveLength(2);
    const old = near('sub-c-003', 0.00002); old.createdAt = '2026-10-01T00:00:00.000Z';
    expect(M.clusterReports([a, old], { radiusM: 15 })).toHaveLength(2);
    const n1 = rec({ submissionId: 'sub-n-0001', location: undefined }); const n2 = rec({ submissionId: 'sub-n-0002', location: undefined });
    expect(M.clusterReports([n1, n2], { radiusM: 15 })).toHaveLength(2);
    expect(() => M.clusterReports([a], { radiusM: 0 })).toThrow(M.TriageError);
  });
  it('widens the match by location uncertainty but never beyond twice the radius', () => {
    const a = near('sub-a-001', 0);
    const b = near('sub-b-002', 0.00016, {}, { location: { lat: 12.97017, lng: 77.5925, accuracyM: 12 } });
    expect(M.clusterReports([a, b], { radiusM: 10 })).toHaveLength(1);
    const c = near('sub-c-003', 0.0005, {}, { location: { lat: 12.97051, lng: 77.5925, accuracyM: 90 } });
    expect(M.clusterReports([a, c], { radiusM: 10 })).toHaveLength(2);
  });
  it('detects replayed evidence by hash', () => {
    const a = near('sub-a-001', 0);
    expect(M.findDuplicateEvidence([a], hash('sub-a-001'))).toBe(a);
    expect(M.findDuplicateEvidence([a], hash('other'))).toBeNull();
  });
  it('builds a public map without evidence, reporter or exact positions', () => {
    const a = near('sub-a-001', 0); const b = near('sub-b-002', 0.00003);
    const fc = M.toMapFeatures(M.clusterReports([a, b], { radiusM: 15 }));
    expect(fc.features).toHaveLength(1);
    const text = JSON.stringify(fc);
    expect(text).not.toContain(hash('sub-a-001'));
    expect(text).not.toContain('rep-citizen-01');
    expect(fc.features[0].properties.label).toMatch(/2 reports/);
    expect(fc.features[0].geometry.coordinates).toEqual([77.5925, 12.97]);
  });
  it('builds a confidence map over cells', () => {
    const rs = [near('sub-a-001', 0), near('sub-b-002', 0.00003), near('sub-c-003', 0.01)];
    const cells = M.buildConfidenceMap(rs, { cellDeg: 0.001 });
    expect(cells).toHaveLength(2);
    expect(cells[0].reports).toBe(2);
    expect(cells[0].meanConfidence).toBeGreaterThan(0.8);
    expect(() => M.buildConfidenceMap(rs, { cellDeg: 0 })).toThrow(M.TriageError);
  });
  it('rate limits a flooding reporter', () => {
    const rs = Array.from({ length: 10 }, (_, i) => rec({ submissionId: `sub-r-${1000 + i}` }));
    expect(M.checkSubmissionRate(rs, 'rep-citizen-01', NOW).allowed).toBe(false);
    expect(M.checkSubmissionRate(rs, 'rep-someone-else', NOW).allowed).toBe(true);
    expect(M.checkSubmissionRate(rs, 'rep-citizen-01', '2026-12-08T12:00:00.000Z').allowed).toBe(true);
  });
});

describe('evaluation with subgroup and low-quality slices', () => {
  const thresholds = Object.fromEntries(Object.entries(M.DOMAIN.classes).map(([k, v]) => [k, v.threshold]));
  function dataset(seed, nightWeaker) {
    const rnd = mulberry32(seed);
    const classes = Object.keys(M.DOMAIN.classes);
    const samples = [];
    for (let i = 0; i < 600; i += 1) {
      const lighting = rnd() < 0.3 ? 'night' : 'day';
      const weather = rnd() < 0.2 ? 'rain' : 'dry';
      const truth = rnd() < 0.15 ? 'none' : classes[Math.floor(rnd() * classes.length)];
      const hard = lighting === 'night' && nightWeaker;
      const scores = {};
      for (const c of classes) scores[c] = c === truth ? (hard ? 0.2 + rnd() * 0.5 : 0.65 + rnd() * 0.35) : rnd() * 0.4;
      samples.push({ truth, predicted: M.predictWithThresholds({ scores }, thresholds), subgroup: { lighting, weather }, lowQuality: lighting === 'night' || weather === 'rain' });
    }
    return samples;
  }
  it('computes per-class precision and recall exactly on a small known set', () => {
    const s = [
      { truth: 'a', predicted: 'a' }, { truth: 'a', predicted: 'a' }, { truth: 'a', predicted: 'none' },
      { truth: 'b', predicted: 'a' }, { truth: 'b', predicted: 'b' }, { truth: 'none', predicted: 'b' },
    ];
    const r = M.evaluatePredictions(s, { classes: ['a', 'b'], minSupport: 1 });
    expect(r.overall.perClass.a).toMatchObject({ tp: 2, fp: 1, fn: 1, precision: 0.6667, recall: 0.6667 });
    expect(r.overall.perClass.b).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
  });
  it('returns null (not 0) when a metric is undefined', () => {
    const r = M.evaluatePredictions([{ truth: 'none', predicted: 'none' }], { classes: ['a'], minSupport: 1 });
    expect(r.overall.perClass.a).toMatchObject({ precision: null, recall: null, f1: null, support: 0 });
  });
  it('is deterministic and reports subgroup and low-quality slices', () => {
    const d = dataset(7, false);
    const r1 = M.evaluatePredictions(d);
    expect(r1).toEqual(M.evaluatePredictions(d));
    expect(Object.keys(r1.bySlice)).toEqual(expect.arrayContaining(['lighting=night', 'lighting=day', 'weather=rain', 'quality=low', 'quality=ok']));
    expect(r1.biasFlags).toEqual([]);
  });
  it('flags a slice that performs clearly worse (night)', () => {
    const r = M.evaluatePredictions(dataset(7, true));
    expect(r.biasFlags.map((f) => f.slice)).toContain('lighting=night');
    expect(r.biasFlags.find((f) => f.slice === 'lighting=night').gap).toBeGreaterThan(0.1);
  });
  it('lists thin slices as insufficient instead of drawing conclusions', () => {
    const r = M.evaluatePredictions([{ truth: 'a', predicted: 'a', subgroup: { lighting: 'dusk' } }], { classes: ['a'] });
    expect(r.insufficientSupport).toEqual(expect.arrayContaining([{ slice: 'lighting=dusk', n: 1 }]));
    expect(r.biasFlags).toEqual([]);
  });
  it('throws on empty input and picks the best class over its own threshold', () => {
    expect(() => M.evaluatePredictions([])).toThrow(M.TriageError);
    expect(M.predictWithThresholds({ scores: { x: 0.9, y: 0.95 } }, { x: 0.5, y: 0.99 })).toBe('x');
    expect(M.predictWithThresholds({ scores: { x: 0.1 } }, { x: 0.5 })).toBe('none');
  });
});

describe('retention', () => {
  const ret = M.DOMAIN.retention;
  const closed = () => M.applyReview(rec(), { actor: REVIEWER, action: 'dismiss', reason: 'not a defect' }, { now: NOW });
  const plus = (days) => new Date(Date.parse(NOW) + days * 86400000).toISOString();
  it('keeps open cases and deletes rejected ones after their short window', () => {
    expect(M.retentionDecision(rec(), plus(900)).action).toBe('retain');
    const rj = rec({ quality: { ...GOOD_Q, meanLuma: 3 } });
    expect(M.retentionDecision(rj, plus(ret.rejectedDays - 1)).action).toBe('retain');
    expect(M.retentionDecision(rj, plus(ret.rejectedDays + 1)).action).toBe('delete_record_and_media');
  });
  it('deletes media first, then the record, for closed cases', () => {
    const c = closed();
    expect(M.retentionDecision(c, plus(ret.mediaDays - 1)).action).toBe('retain');
    expect(M.retentionDecision(c, plus(ret.mediaDays + 1)).action).toBe('delete_media_keep_record');
    expect(M.retentionDecision(c, plus(ret.recordDays + 1)).action).toBe('delete_record_and_media');
  });
  it('respects a legal hold and open appeals', () => {
    const c = closed(); c.legalHold = true;
    expect(M.retentionDecision(c, plus(5000))).toMatchObject({ action: 'retain', reason: 'legal_hold' });
    const a = M.submitAppeal(closed(), { actor: CITIZEN, reasonCode: 'other' }, { now: LATER });
    expect(M.retentionDecision(a, plus(5000)).reason).toBe('appeal_open');
  });
});

describe('explanations and status tracking', () => {
  it('explains a suggestion with model, thresholds, advisory and limits statements', () => {
    const e = M.explainRecord(rec());
    expect(e.lines.map((l) => l.code)).toEqual(expect.arrayContaining(['advisory', 'model', 'suggestion', 'limits']));
    expect(e.lines.find((l) => l.code === 'model').text).toContain(CARD.version);
    expect(e.lines.find((l) => l.code === 'suggestion').text).toMatch(/threshold/);
  });
  it('explains fallback, rejection, blocking and quality notes', () => {
    expect(M.explainRecord(rec({}, { inference: null })).lines.map((l) => l.code)).toContain('fallback');
    expect(M.explainRecord(rec({ quality: { ...GOOD_Q, laplacianVariance: 3 } })).lines.map((l) => l.code)).toContain('reject');
    expect(M.explainRecord(rec({ media: { evidenceSha256: hash(1), mime: 'image/jpeg', redaction: {} } })).lines.map((l) => l.code)).toContain('blocked');
    expect(M.explainRecord(rec({ quality: { ...GOOD_Q, meanLuma: 30 } })).lines.map((l) => l.code)).toContain('quality');
  });
  it('mentions appeal and review for decided records', () => {
    const d = M.applyReview(rec(), { actor: REVIEWER, action: 'dismiss', reason: 'not a defect' }, { now: NOW });
    expect(M.explainRecord(d).lines.map((l) => l.code)).toEqual(expect.arrayContaining(['review', 'appeal']));
  });
  it('falls back to English for unsupported locales and says so', () => {
    expect(M.explainRecord(rec(), 'hi')).toMatchObject({ locale: 'en', localeFallback: true });
    expect(M.explainRecord(rec(), 'en-IN')).toMatchObject({ locale: 'en', localeFallback: false });
    expect(M.SUPPORTED_LOCALES).toEqual(['en']);
  });
  it('gives a screen-reader friendly timeline', () => {
    const t = M.statusTimeline(rec());
    expect(t).toHaveLength(4);
    expect(t.filter((s) => s.state === 'current')).toHaveLength(1);
    expect(t.find((s) => s.state === 'current').step).toBe('reviewed');
    expect(t[0].ariaLabel).toMatch(/^Step 1 of 4/);
    expect(M.statusTimeline(M.applyReview(rec(), { actor: REVIEWER, action: 'confirm' }, { now: NOW })).find((s) => s.state === 'current').step).toBe('closed');
    expect(M.statusTimeline(rec({ quality: { ...GOOD_Q, meanLuma: 3 } })).find((s) => s.state === 'current').step).toBe('checked');
  });
});

describe('module hygiene', () => {
  const src = readFileSync(new URL('./wasteCollectionVerificationService.js', import.meta.url), 'utf8');
  it('is ASCII only and has no console, network, storage or eval calls', () => {
    expect(Array.from(src).every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
    expect(src).not.toMatch(/console\.|fetch\(|XMLHttpRequest|localStorage|sessionStorage|eval\(|new Function|Math\.random|Date\.now\(|new Date\(\)/);
  });
});

describe('waste rules: reference data and geotag validation', () => {
  it('validates the reference data', () => {
    expect(M.validateWasteReference(CTX).ok).toBe(true);
    expect(M.validateWasteReference({}).errors).toContain('wards_empty');
    const bad = M.validateWasteReference({ wards: [CTX.wards[0], { ...CTX.wards[0] }, { wardId: 'ward-09', ulbDesk: '', bbox: { minLat: 2, maxLat: 1, minLng: 0, maxLng: 1 } }], collectionPoints: [{ pointId: 'cp-1x', wardId: 'nope', lat: 99, lng: 0 }] });
    expect(bad.errors).toEqual(expect.arrayContaining(['ward_1_id_invalid', 'ward_2_desk_missing', 'ward_2_bbox_invalid', 'point_0_ward_unknown', 'point_0_location_invalid', 'point_0_desk_missing']));
  });
  it('accepts a good geotag and picks the nearest registered point', () => {
    const g = M.validateGeotag({ lat: 12.97001, lng: 77.5925, accuracyM: 8 }, undefined, CTX);
    expect(g.ward.wardId).toBe('ward-07');
    expect(g.point.pointId).toBe('cp-0001');
    expect(g.flags).toEqual([]);
  });
  it('flags missing, inaccurate and out-of-area geotags', () => {
    expect(M.validateGeotag(null, undefined, CTX).flags).toEqual(['geotag_missing']);
    expect(M.validateGeotag({ lat: 12.97001, lng: 77.5925, accuracyM: 80 }, undefined, CTX).flags).toContain('geotag_low_accuracy');
    expect(M.validateGeotag(FAR_LOC, undefined, CTX).flags).toContain('outside_known_wards');
    const overlap = { ...CTX, wards: [CTX.wards[0], { ...CTX.wards[1], bbox: CTX.wards[0].bbox }] };
    expect(M.validateGeotag(BASE_LOC, undefined, overlap).flags).toContain('ward_ambiguous');
  });
  it('does not route to a contractor when the named point does not match the geotag', () => {
    const far = rec({ collectionPointId: 'cp-0002' });
    expect(far.flags).toContain('geotag_far_from_point');
    expect(far.routing).toMatchObject({ category: 'urban_local_body', target: 'desk-ulb-07' });
    expect(rec({ collectionPointId: 'cp-9999' }).flags).toContain('collection_point_unknown');
    expect(rec({ collectionPointId: 'cp-0001' }).routing).toMatchObject({ category: 'sanitation_contractor', target: 'desk-contractor-a', pointId: 'cp-0001' });
  });
  it('routes to the ward ULB desk when no point is nearby, and leaves routing empty outside wards', () => {
    const r = rec({ location: { lat: 12.965, lng: 77.585, accuracyM: 5 } });
    expect(r.routing).toMatchObject({ category: 'urban_local_body', target: 'desk-ulb-07', basis: 'ward_default' });
    expect(r.flags).toContain('no_collection_point_nearby');
    expect(rec(UNROUTED).routing).toBeNull();
  });
  it('accepts the collection point extra field but no other unknown field', () => {
    expect(M.validateSubmission(sub({ collectionPointId: 'cp-0001' }), NOW).ok).toBe(true);
    expect(M.validateSubmission(sub({ contractorName: 'x' }), NOW).errors).toContain('unknown_field:contractorName');
  });
  it('caps automatic severity and lists the rules', () => {
    const r = rec({}, { inference: inf([{ class: 'overflow', score: 0.95, areaFraction: 0.35 }, { class: 'scattered_waste', score: 0.9 }]) });
    expect(r.assessment.severity).toBe(M.DOMAIN.autoSeverityCap);
    expect(r.assessment.rules.map((x) => x.rule)).toEqual(expect.arrayContaining(['large_affected_area', 'overflow_with_scatter', 'automatic_severity_cap']));
    expect(rec().assessment.severity).toBe(2);
  });
  it('groups reports for the same point and class', () => {
    const mk = (id, lat) => rec({ submissionId: id, media: { evidenceSha256: hash(id), mime: 'image/jpeg', redaction: { faces: 'done', plates: 'done' } }, location: { lat, lng: 77.5925, accuracyM: 5 } });
    const cl = M.clusterWasteReports([mk('sub-a-001', 12.97001), mk('sub-b-002', 12.97005), mk('sub-c-003', 12.98001)]);
    expect(cl.map((x) => x.size).sort()).toEqual([1, 2]);
    expect(M.wasteGroupKey(rec())).toBe('overflow|cp-0001');
  });
});

describe('waste rules: temporal persistence', () => {
  const mk = (id, capturedAt) => rec({ submissionId: id, capturedAt, media: { evidenceSha256: hash(id), mime: 'image/jpeg', redaction: { faces: 'done', plates: 'done' } } });
  it('treats one report as a single snapshot', () => {
    expect(M.temporalAssessment([mk('sub-t-001', '2026-12-08T09:00:00.000Z')])).toMatchObject({ state: 'single_snapshot', positives: 1 });
    expect(M.temporalAssessment([])).toMatchObject({ state: 'no_evidence' });
  });
  it('needs enough time between reports for persistence', () => {
    const quick = [mk('sub-t-001', '2026-12-08T09:00:00.000Z'), mk('sub-t-002', '2026-12-08T09:30:00.000Z')];
    expect(M.temporalAssessment(quick)).toMatchObject({ state: 'single_snapshot', positives: 2, spanHours: 0.5 });
    const spread = [mk('sub-t-001', '2026-12-07T10:00:00.000Z'), mk('sub-t-002', '2026-12-08T09:00:00.000Z')];
    expect(M.temporalAssessment(spread)).toMatchObject({ state: 'persistent', positives: 2, spanHours: 23 });
    expect(M.temporalAssessment([...spread].reverse()).state).toBe('persistent');
  });
  it('resets after a staff-dismissed (clear) report', () => {
    const t1 = mk('sub-t-001', '2026-12-07T10:00:00.000Z');
    const t2 = M.applyReview(mk('sub-t-002', '2026-12-08T09:00:00.000Z'), { actor: REVIEWER, action: 'dismiss', reason: 'bin was empty' }, { now: NOW });
    expect(M.temporalAssessment([t1, t2])).toMatchObject({ state: 'cleared' });
    const t3 = mk('sub-t-003', '2026-12-08T09:30:00.000Z');
    expect(M.temporalAssessment([t1, t2, t3])).toMatchObject({ state: 'single_snapshot', positives: 1 });
  });
  it('ignores rejected and blocked reports', () => {
    const bad = rec({ submissionId: 'sub-t-009', quality: { ...GOOD_Q, meanLuma: 3 } });
    expect(M.temporalAssessment([bad])).toMatchObject({ state: 'no_evidence' });
  });
});

describe('waste rules: timers, escalation and penalty gate', () => {
  const plus = (h) => new Date(Date.parse(NOW) + h * 3600000).toISOString();
  const confirmed = (over = {}) => M.applyReview(rec(over), { actor: REVIEWER, action: 'confirm' }, { now: NOW });
  it('does not start the timer before staff validation', () => {
    expect(M.slaStatus(rec(), plus(500))).toMatchObject({ state: 'not_started', reason: 'awaiting_staff_validation' });
  });
  it('moves through within, due soon and escalation levels', () => {
    const c = confirmed();
    expect(M.slaStatus(c, plus(10))).toMatchObject({ state: 'within', level: 0 });
    expect(M.slaStatus(c, plus(20))).toMatchObject({ state: 'due_soon', level: 0 });
    expect(M.slaStatus(c, plus(30))).toMatchObject({ state: 'overdue', level: 1, levelName: 'contractor_supervisor', hoursOverdue: 6 });
    expect(M.slaStatus(c, plus(50))).toMatchObject({ level: 2, levelName: 'ulb_ward_officer' });
    expect(M.slaStatus(c, plus(100))).toMatchObject({ level: 3, levelName: 'ulb_head' });
  });
  it('uses the class from the staff decision, not the model suggestion', () => {
    const c = M.applyReview(rec(), { actor: REVIEWER, action: 'correct', corrections: { class: 'scattered_waste' }, reason: 'only scattered litter' }, { now: NOW });
    expect(M.slaStatus(c, plus(30)).state).toBe('within');
  });
  it('lets a case reach penalty review only with staff validation, persistence and an overdue timer', () => {
    const spread = [rec({ submissionId: 'sub-p-001', capturedAt: '2026-12-07T10:00:00.000Z' }), rec({ submissionId: 'sub-p-002', capturedAt: '2026-12-08T09:00:00.000Z' })];
    const persistent = M.temporalAssessment(spread);
    const c = confirmed();
    const g = M.penaltyReviewGate(c, persistent, plus(30));
    expect(g).toMatchObject({ eligibleForPenaltyReview: true, penaltyIssued: false });
    expect(M.penaltyReviewGate(rec(), persistent, plus(30)).reasons).toContain('staff_validation_missing');
    expect(M.penaltyReviewGate(c, M.temporalAssessment([spread[0]]), plus(30)).reasons).toContain('not_persistent');
    expect(M.penaltyReviewGate(c, persistent, plus(5)).reasons).toContain('timer_not_overdue');
    const ulb = M.applyReview(rec({ location: { lat: 12.965, lng: 77.585, accuracyM: 5 } }), { actor: REVIEWER, action: 'confirm' }, { now: NOW });
    expect(M.penaltyReviewGate(ulb, persistent, plus(30)).reasons).toContain('no_registered_contractor');
  });
  it('builds an escalation dashboard worst first', () => {
    const a = confirmed();
    const b = M.applyReview(rec({ submissionId: 'sub-d-002', location: { lat: 12.98001, lng: 77.6, accuracyM: 5 } }), { actor: REVIEWER, action: 'confirm' }, { now: plus(20) });
    const pending = rec({ submissionId: 'sub-d-003' });
    const d = M.buildEscalationDashboard([a, b, pending], plus(60));
    expect(d.total).toBe(2);
    expect(d.byLevel).toMatchObject({ 3: 0, 2: 1, 1: 1 });
    expect(d.overdue.map((x) => x.recordId)).toEqual([a.recordId, b.recordId]);
    expect(d.byDesk['desk-contractor-a']).toEqual({ open: 1, overdue: 1 });
    expect(M.buildEscalationDashboard([], NOW)).toEqual({ total: 0, byLevel: { 0: 0, 1: 0, 2: 0, 3: 0 }, byDesk: {}, overdue: [] });
  });
  it('keeps only redacted media unless the law requires the original', () => {
    expect(M.storagePlan(rec())).toMatchObject({ store: 'redacted_only' });
    expect(M.storagePlan(rec(), { legalRetentionRequired: true })).toMatchObject({ store: 'redacted_and_original', accessRole: 'supervisor' });
    const held = rec(); held.legalHold = true;
    expect(M.storagePlan(held).store).toBe('redacted_and_original');
  });
});
