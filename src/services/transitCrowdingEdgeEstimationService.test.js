import { describe, it, expect } from 'vitest';
import {
  parseUtc, mergeConfig, can, createAuditLog, verifyAuditChain, validateFeed, createFeedRegistry, validateEdgeReport, ingestReports, assessQuality,
  levelFor, estimateOccupancy, recordManualCount, createEscalationDesk, publicView, describeForScreenReader, evaluateRobustness, fitCalibration,
  seededRandom, wilson, sweepRetention, DEFAULT_CONFIG, CrowdingError, PROHIBITED_USES,
} from './transitCrowdingEdgeEstimationService';

// All fixtures are SYNTHETIC: invented feed ids, seeded random counts, no images, no people.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const MIN = 60000;
const DAY = 86400000;
const at = (off) => new Date(NOW + off).toISOString().replace('.000Z', 'Z');
const HASH = 'a'.repeat(64);

const feedRaw = (o = {}) => ({
  feedId: 'F1', kind: 'vehicle', assetId: 'BUS-101', operatorRef: 'OP-2026-A', authorisationRef: 'AUTH-2026-0001', authorisedUntil: at(30 * DAY),
  purposes: ['occupancy_planning', 'public_crowding_info'], capacity: { seated: 30, standing: 50 }, modelVersion: 'edge-v1', attestationHash: HASH, ...o,
});
const feed = (o = {}) => validateFeed(feedRaw(o), { now: NOW }).feed;
let n = 0;
const rep = (o = {}) => ({
  reportId: `rep${++n}`, feedId: 'F1', capturedAt: at(-2 * MIN), personCount: 20, modelVersion: 'edge-v1', modelConfidence: 0.9,
  quality: { blurVariance: 120, meanLuma: 120, underexposedFraction: 0.05, overexposedFraction: 0.05, widthPx: 1280, heightPx: 720, tiltDeg: 30, occludedFraction: 0.05 },
  slice: { lighting: 'day', weather: 'clear', cameraAngle: 'mid', device: 'dev1' }, frameDiscarded: true, attestation: HASH, ...o,
});
const accepted = (list, f = feed()) => ingestReports(list, f, { now: NOW }).accepted;

describe('config and time', () => {
  it('parses strict UTC and rejects bad config', () => {
    expect(parseUtc('2026-12-08T12:00:00Z')).toBe(NOW);
    for (const b of ['2026-12-08', '2026-02-30T00:00:00Z', 'now', 7, null]) expect(parseUtc(b)).toBeNull();
    expect(() => mergeConfig({ windowMin: 0 })).toThrow(/windowMin/);
    expect(() => mergeConfig({ bands: { busy: 0.9 } })).toThrow(/bands/);
    expect(() => mergeConfig({ minUsableReports: 0 })).toThrow(/minUsableReports/);
    expect(() => mergeConfig({ publicRoundMin: 0 })).toThrow(/publicRoundMin/);
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
  });
});

describe('feed validation and registry', () => {
  it('accepts an authorised feed and computes capacity', () => {
    const v = validateFeed(feedRaw(), { now: NOW });
    expect(v.ok).toBe(true);
    expect(v.feed.capacity.total).toBe(80);
    expect(v.feed.tiltRangeDeg).toEqual([10, 60]);
  });
  it('refuses every prohibited purpose', () => {
    for (const p of PROHIBITED_USES) {
      const v = validateFeed(feedRaw({ purposes: ['occupancy_planning', p] }), { now: NOW });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('prohibited_purpose');
    }
    expect(validateFeed(feedRaw({ purposes: ['marketing'] }), { now: NOW }).codes).toContain('unknown_purpose');
    expect(validateFeed(feedRaw({ purposes: [] }), { now: NOW }).codes).toContain('bad_purposes');
  });
  it('refuses expired, malformed and identity-bearing registrations', () => {
    expect(validateFeed(feedRaw({ authorisedUntil: at(-DAY) }), { now: NOW }).codes).toContain('authorisation_expired');
    expect(validateFeed(feedRaw({ capacity: { seated: 0, standing: 0 } }), { now: NOW }).codes).toContain('bad_capacity');
    expect(validateFeed(feedRaw({ capacity: { seated: 1.5, standing: 3 } }), { now: NOW }).codes).toContain('bad_capacity');
    expect(validateFeed(feedRaw({ attestationHash: 'xyz' }), { now: NOW }).codes).toContain('bad_attestationHash');
    expect(validateFeed(feedRaw({ authorisationRef: 'x' }), { now: NOW }).codes).toContain('bad_authorisationRef');
    expect(validateFeed(feedRaw({ kind: 'drone' }), { now: NOW }).codes).toContain('bad_kind');
    expect(validateFeed(feedRaw({ tiltRangeDeg: [50, 10] }), { now: NOW }).codes).toContain('bad_tiltRangeDeg');
    expect(validateFeed({ ...feedRaw(), faceGallery: 'x' }, { now: NOW }).codes).toContain('forbidden_content');
    expect(validateFeed({ ...feedRaw(), notes: 'x' }, { now: NOW }).codes).toContain('unknown_field');
    const partial = feedRaw();
    delete partial.feedId;
    expect(validateFeed(partial, { now: NOW }).codes).toContain('missing_feedId');
    expect(validateFeed(null).codes).toEqual(['not_an_object']);
  });
  it('limits registry actions by role and audits them', () => {
    const audit = createAuditLog({ now: () => at(0) });
    const reg = createFeedRegistry(audit, { now: () => NOW });
    expect(() => reg.register(feedRaw(), { actorId: 'a', role: 'operator' })).toThrow(/may not/);
    expect(() => reg.register(feedRaw({ purposes: ['face_recognition'] }), { actorId: 'a', role: 'admin' })).toThrow(/prohibited/);
    reg.register(feedRaw(), { actorId: 'admin1', role: 'admin' });
    expect(() => reg.register(feedRaw(), { actorId: 'admin1', role: 'admin' })).toThrow(/already/);
    expect(() => reg.revoke('F1', { reasonCode: 'x', actorId: 'o', role: 'operator' })).toThrow(/may not/);
    expect(() => reg.revoke('F9', { reasonCode: 'x', actorId: 'p', role: 'privacy_officer' })).toThrow(/unknown/);
    expect(() => reg.revoke('F1', { reasonCode: '', actorId: 'p', role: 'privacy_officer' })).toThrow(/reason/);
    expect(reg.setMode('F1', 'manual', { reasonCode: 'camera_down', actorId: 'op', role: 'operator' }).mode).toBe('manual');
    expect(() => reg.setMode('F1', 'auto', { reasonCode: 'x', actorId: 'op', role: 'operator' })).toThrow(/mode/);
    expect(reg.get('F1').mode).toBe('manual');
    reg.revoke('F1', { reasonCode: 'permit_withdrawn', actorId: 'p', role: 'privacy_officer' });
    expect(reg.get('F1').revoked).toBe(true);
    expect(reg.list()).toHaveLength(1);
    expect(audit.verify().ok).toBe(true);
    expect(JSON.stringify(audit.entries())).not.toContain('admin1');
  });
});

describe('edge report validation', () => {
  it('accepts a clean aggregate report', () => {
    const v = validateEdgeReport(rep(), feed(), { now: NOW });
    expect(v.ok).toBe(true);
    expect(v.record.personCount).toBe(20);
  });
  it('rejects anything that could identify or track a person', () => {
    const bad = [{ faceEmbedding: [0.1] }, { trackId: 't1' }, { imageBase64: 'AAAA' }, { bboxes: [[1, 2, 3, 4]] }, { passengerId: 'p' }, { plateText: 'XX00' }, { gaitSignature: 'g' }, { photoUrl: 'http://x' }, { videoClip: 'v' }, { macAddress: 'aa' }];
    for (const extra of bad) {
      const v = validateEdgeReport({ ...rep(), ...extra }, feed(), { now: NOW });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('forbidden_content');
    }
    const nested = validateEdgeReport({ ...rep(), quality: { ...rep().quality, faceCount: 3 } }, feed(), { now: NOW });
    expect(nested.codes).toContain('forbidden_content');
    const slice = validateEdgeReport({ ...rep(), slice: { ...rep().slice, trackerId: 'x' } }, feed(), { now: NOW });
    expect(slice.codes).toContain('forbidden_content');
    expect(validateEdgeReport({ ...rep(), colour: 'red' }, feed(), { now: NOW }).codes).toContain('unknown_field');
  });
  it('requires frame discard, attestation, model version and a matching feed', () => {
    expect(validateEdgeReport(rep({ frameDiscarded: false }), feed(), { now: NOW }).codes).toContain('frames_not_discarded');
    expect(validateEdgeReport(rep({ attestation: 'b'.repeat(64) }), feed(), { now: NOW }).codes).toContain('attestation_mismatch');
    expect(validateEdgeReport(rep({ modelVersion: 'edge-v2' }), feed(), { now: NOW }).codes).toContain('model_version_mismatch');
    expect(validateEdgeReport(rep({ feedId: 'F2' }), feed(), { now: NOW }).codes).toContain('feed_mismatch');
    expect(validateEdgeReport(rep(), null, { now: NOW }).codes).toEqual(['unknown_feed']);
  });
  it('rejects revoked, expired and manual-mode feeds', () => {
    expect(validateEdgeReport(rep(), { ...feed(), revoked: true }, { now: NOW }).codes).toContain('feed_revoked');
    expect(validateEdgeReport(rep(), { ...feed(), authorisedUntilMs: NOW - 1 }, { now: NOW }).codes).toContain('authorisation_expired');
    expect(validateEdgeReport(rep(), { ...feed(), mode: 'manual' }, { now: NOW }).codes).toContain('feed_in_manual_mode');
  });
  it('rejects bad counts, times, enums and missing fields', () => {
    for (const c of [-1, 1.5, '5', 10000, NaN, null]) expect(validateEdgeReport(rep({ personCount: c }), feed(), { now: NOW }).ok).toBe(false);
    expect(validateEdgeReport(rep({ capturedAt: at(10 * MIN) }), feed(), { now: NOW }).codes).toContain('in_the_future');
    expect(validateEdgeReport(rep({ capturedAt: at(-5 * 60 * MIN) }), feed(), { now: NOW }).codes).toContain('too_old');
    expect(validateEdgeReport(rep({ capturedAt: 'soon' }), feed(), { now: NOW }).codes).toContain('bad_capturedAt');
    expect(validateEdgeReport(rep({ slice: { lighting: 'noon', weather: 'clear', cameraAngle: 'mid', device: 'd' } }), feed(), { now: NOW }).codes).toContain('bad_slice_lighting');
    expect(validateEdgeReport(rep({ slice: { lighting: 'day', weather: 'clear', cameraAngle: 'mid', device: '<x>' } }), feed(), { now: NOW }).codes).toContain('bad_slice_device');
    expect(validateEdgeReport(rep({ modelConfidence: 2 }), feed(), { now: NOW }).codes).toContain('bad_modelConfidence');
    expect(validateEdgeReport(rep({ quality: { ...rep().quality, occludedFraction: 3 } }), feed(), { now: NOW }).codes).toContain('bad_quality_occludedFraction');
    expect(validateEdgeReport(rep({ reportId: '../x' }), feed(), { now: NOW }).codes).toContain('bad_reportId');
    const partial = rep();
    delete partial.personCount;
    expect(validateEdgeReport(partial, feed(), { now: NOW }).codes).toContain('missing_personCount');
    expect(validateEdgeReport('x', feed()).codes).toEqual(['not_an_object']);
  });
  it('handles prototype-pollution style keys', () => {
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "reportId": "r1"}');
    expect(validateEdgeReport(evil, feed(), { now: NOW }).ok).toBe(false);
    expect({}.polluted).toBeUndefined();
  });
});

describe('ingest', () => {
  it('drops duplicates and over-frequent reports and audits forbidden content', () => {
    const audit = createAuditLog();
    const a = rep({ capturedAt: at(-5 * MIN) });
    const out = ingestReports([a, { ...a }, rep({ capturedAt: at(-5 * MIN + 2000) }), rep({ capturedAt: at(-4 * MIN) }), { ...rep(), trackId: 't' }, 'junk'], feed(), { now: NOW, audit });
    expect(out.accepted).toHaveLength(2);
    expect(out.rejected.map((r) => r.codes[0]).sort()).toEqual(['duplicate_report', 'forbidden_content', 'not_an_object', 'too_frequent']);
    expect(audit.entries()).toHaveLength(1);
    expect(audit.entries()[0].action).toBe('forbidden_content_rejected');
  });
  it('bounds a flood of reports', () => {
    const flood = Array.from({ length: 2000 }, () => rep({ capturedAt: at(-3 * MIN) }));
    const out = ingestReports(flood, feed(), { now: NOW });
    expect(out.accepted).toHaveLength(1);
    expect(out.rejected).toHaveLength(1999);
    expect(ingestReports(null, feed(), { now: NOW }).accepted).toEqual([]);
  });
});

describe('quality and capture guidance', () => {
  const q = (o = {}) => ({ ...rep().quality, ...o });
  it('passes a good frame and flags each problem with guidance', () => {
    expect(assessQuality(q(), feed())).toMatchObject({ usable: true, flags: [], guidance: [], score: 1 });
    expect(assessQuality(q({ occludedFraction: 0.8 }), feed()).flags).toContain('lens_blocked');
    expect(assessQuality(q({ blurVariance: 10 }), feed()).guidance).toContain('refocus_or_stabilise_mount');
    expect(assessQuality(q({ meanLuma: 10 }), feed()).flags).toContain('too_dark');
    expect(assessQuality(q({ overexposedFraction: 0.6 }), feed()).flags).toContain('too_bright');
    expect(assessQuality(q({ widthPx: 320, heightPx: 240 }), feed()).flags).toContain('low_resolution');
    expect(assessQuality(q({ tiltDeg: 80 }), feed()).flags).toContain('angle_out_of_range');
    expect(assessQuality(q({ tiltDeg: 80 }), null).flags).not.toContain('angle_out_of_range');
    const many = assessQuality(q({ blurVariance: 1, meanLuma: 5, tiltDeg: 90, occludedFraction: 0.9 }), feed());
    expect(many.usable).toBe(false);
    expect(many.score).toBeLessThan(0.5);
  });
});

describe('levels and estimation', () => {
  it('maps ratios to levels at the exact band edges', () => {
    expect(levelFor(0)).toBe('light');
    expect(levelFor(0.4999)).toBe('light');
    expect(levelFor(0.5)).toBe('busy');
    expect(levelFor(0.8)).toBe('crowded');
    expect(levelFor(1)).toBe('overcrowded');
    expect(levelFor(2.5)).toBe('overcrowded');
    expect(levelFor(-1)).toBeNull();
    expect(levelFor(NaN)).toBeNull();
  });
  const est = (list, extra = {}, f = feed()) => estimateOccupancy({ reports: accepted(list, f), feed: f, now: NOW, ...extra });
  it('takes the median of recent usable reports and gives an interval', () => {
    const e = est([rep({ capturedAt: at(-6 * MIN), personCount: 18 }), rep({ capturedAt: at(-4 * MIN), personCount: 20 }), rep({ capturedAt: at(-2 * MIN), personCount: 22 })]);
    expect(e.status).toBe('estimated');
    expect(e.source).toBe('edge');
    expect(e.estimate.count).toBeCloseTo(20, 0);
    expect(e.estimate.interval[0]).toBeLessThan(20);
    expect(e.estimate.interval[1]).toBeGreaterThan(20);
    expect(e.level).toBe('light');
    expect(e.advisory).toMatchObject({ advisoryOnly: true, safetyCertification: false });
    expect(e.freshness.state).toBe('fresh');
    expect(e.capacity).toBe(80);
  });
  it('shows an uncertain level with both ends when the interval crosses a band edge', () => {
    const e = est([rep({ personCount: 40 })]);
    expect(e.level).toBe('uncertain');
    expect(e.estimate.levelRange[0]).not.toBe(e.estimate.levelRange[1]);
  });
  it('reaches a firm overcrowded level for a clearly full vehicle', () => {
    const e = est([rep({ capturedAt: at(-6 * MIN), personCount: 120 }), rep({ capturedAt: at(-4 * MIN), personCount: 124 }), rep({ capturedAt: at(-2 * MIN), personCount: 122 })]);
    expect(e.level).toBe('overcrowded');
  });
  it('drops a wild outlier when enough reports exist', () => {
    const list = [20, 21, 19, 20, 400].map((c, i) => rep({ capturedAt: at(-(9 - i * 2) * MIN), personCount: c }));
    const e = est(list);
    expect(e.estimate.outliersDropped).toBe(1);
    expect(e.estimate.count).toBeLessThan(25);
  });
  it('excludes reports with bad image quality and says how many', () => {
    const blurred = rep({ capturedAt: at(-3 * MIN), personCount: 70, quality: { ...rep().quality, blurVariance: 5 } });
    const e = est([blurred, rep({ capturedAt: at(-1 * MIN), personCount: 10 })]);
    expect(e.estimate.count).toBeCloseTo(10, 0);
    expect(e.qualityDropped).toBe(1);
  });
  it('gives no estimate, not a guess, when nothing usable exists', () => {
    const none = estimateOccupancy({ reports: [], feed: feed(), now: NOW });
    expect(none).toMatchObject({ status: 'no_estimate', level: 'unknown', source: 'none', reason: 'no_recent_reports', nextStep: 'send_field_observer_for_manual_count' });
    expect(none.freshness.state).toBe('missing');
    const bad = est([rep({ quality: { ...rep().quality, occludedFraction: 0.9 } })]);
    expect(bad.reason).toBe('no_usable_reports');
    const old = est([rep({ capturedAt: at(-40 * MIN) })]);
    expect(old.status).toBe('no_estimate');
    expect(estimateOccupancy({ reports: accepted([rep({ capturedAt: at(-3 * MIN) })]), feed: { ...feed(), revoked: true }, now: NOW }).reason).toBe('feed_revoked');
    expect(() => estimateOccupancy({ reports: [], now: NOW })).toThrow(/feed/);
  });
  it('applies calibration bias per slice', () => {
    const night = rep({ personCount: 30, slice: { lighting: 'night', weather: 'clear', cameraAngle: 'mid', device: 'dev1' } });
    const cal = { slices: { 'lighting:night': { bias: 1.5, relSd: 0.1 } } };
    expect(est([night], { calibration: cal }).estimate.count).toBeCloseTo(45, 0);
    expect(est([night], { calibration: { slices: {} } }).estimate.count).toBeCloseTo(30, 0);
  });
  it('widens the interval for harder conditions', () => {
    const easy = est([rep({ personCount: 30 })]);
    const hard = est([rep({ personCount: 30, slice: { lighting: 'night', weather: 'fog', cameraAngle: 'low', device: 'dev1' } })]);
    expect(hard.estimate.interval[1] - hard.estimate.interval[0]).toBeGreaterThan(easy.estimate.interval[1] - easy.estimate.interval[0]);
  });
  it('lets a newer human count override the edge value and keeps the edge value visible', () => {
    const f = feed();
    const audit = createAuditLog();
    const m = recordManualCount(f, { count: 70, countedAt: at(-30000), actorId: 'obs1', role: 'field_observer' }, audit, { now: NOW });
    const e = estimateOccupancy({ reports: accepted([rep({ personCount: 10 })], f), feed: f, now: NOW, manualCounts: [m] });
    expect(e.source).toBe('manual');
    expect(e.estimate.overridesEdge).toBe(true);
    expect(e.edge.count).toBeCloseTo(10, 0);
    expect(e.level).toBe('crowded');
    const old = { ...m, t: NOW - 20 * MIN };
    expect(estimateOccupancy({ reports: accepted([rep({ personCount: 10 })], f), feed: f, now: NOW, manualCounts: [old] }).source).toBe('edge');
    const older = { ...m, t: NOW - 5 * MIN };
    expect(estimateOccupancy({ reports: accepted([rep({ capturedAt: at(-1 * MIN), personCount: 10 })], f), feed: f, now: NOW, manualCounts: [older] }).source).toBe('edge');
  });
  it('uses only manual counts in manual mode', () => {
    const f = { ...feed(), mode: 'manual' };
    const none = estimateOccupancy({ reports: accepted([rep()]), feed: f, now: NOW });
    expect(none.reason).toBe('manual_mode_no_recent_count');
    const audit = createAuditLog();
    const m = recordManualCount(f, { count: 5, countedAt: at(-MIN), actorId: 'o', role: 'field_observer' }, audit, { now: NOW });
    expect(estimateOccupancy({ reports: [], feed: f, now: NOW, manualCounts: [m] })).toMatchObject({ source: 'manual', level: 'light' });
  });
  it('is deterministic', () => {
    const list = [rep({ capturedAt: at(-6 * MIN), personCount: 18 }), rep({ capturedAt: at(-3 * MIN), personCount: 25 })];
    expect(JSON.stringify(est(list))).toBe(JSON.stringify(est([...list].reverse())));
  });
  it('validates manual counts and roles', () => {
    const audit = createAuditLog();
    const f = feed();
    expect(() => recordManualCount(f, { count: 5, countedAt: at(-MIN), actorId: 'x', role: 'operator' }, audit, { now: NOW })).toThrow(/may not/);
    for (const c of [-1, 2.5, 9999, '5']) expect(() => recordManualCount(f, { count: c, countedAt: at(-MIN), actorId: 'x', role: 'field_observer' }, audit, { now: NOW })).toThrow(/count/);
    expect(() => recordManualCount(f, { count: 5, countedAt: at(60 * MIN), actorId: 'x', role: 'field_observer' }, audit, { now: NOW })).toThrow(/countedAt/);
    expect(audit.entries()).toHaveLength(0);
  });
});

describe('escalation', () => {
  const hist = (levels) => levels.map((l, i) => ({ t: NOW - (levels.length - 1 - i) * 8 * MIN, level: l }));
  it('raises one advisory ticket for sustained overcrowding and needs a human to acknowledge', () => {
    const audit = createAuditLog();
    const desk = createEscalationDesk(audit);
    expect(desk.evaluate('F1', hist(['overcrowded', 'crowded', 'overcrowded']), NOW)).toBeNull();
    expect(desk.evaluate('F1', hist(['overcrowded', 'overcrowded']), NOW)).toBeNull();
    const item = desk.evaluate('F1', hist(['overcrowded', 'overcrowded', 'overcrowded']), NOW);
    expect(item).toMatchObject({ status: 'open', to: 'transit_control' });
    expect(item.text).toMatch(/not a safety finding/);
    expect(desk.evaluate('F1', hist(['overcrowded', 'overcrowded', 'overcrowded']), NOW)).toBeNull();
    expect(() => desk.acknowledge(item.id, { actorId: 'x', role: 'public', reasonCode: 'seen' })).toThrow(/may not/);
    expect(() => desk.acknowledge(item.id, { actorId: 'x', role: 'operator', reasonCode: '' })).toThrow(/reason/);
    expect(() => desk.acknowledge('esc-9', { actorId: 'x', role: 'operator', reasonCode: 'seen' })).toThrow(/unknown/);
    expect(desk.acknowledge(item.id, { actorId: 'op', role: 'operator', reasonCode: 'dispatching_extra_bus' }, NOW).status).toBe('acknowledged');
    expect(() => desk.acknowledge(item.id, { actorId: 'op', role: 'operator', reasonCode: 'x' })).toThrow(/already/);
    expect(audit.verify().ok).toBe(true);
  });
  it('escalates an unacknowledged ticket to a supervisor after the deadline', () => {
    const desk = createEscalationDesk(createAuditLog());
    desk.evaluate('F1', hist(['overcrowded', 'overcrowded', 'overcrowded']), NOW);
    expect(desk.sweep(NOW + 10 * MIN)).toBe(0);
    expect(desk.sweep(NOW + 40 * MIN)).toBe(1);
    expect(desk.list()[0].status).toBe('escalated_to_supervisor');
  });
});

describe('public view', () => {
  const full = () => {
    const f = feed();
    return estimateOccupancy({ reports: accepted([rep({ personCount: 12 })], f), feed: f, now: NOW + 3 * MIN + 17000 });
  };
  it('shows a level band only, with no counts, feed ids or exact times', () => {
    const v = publicView(full());
    const text = JSON.stringify(v);
    expect(v.level).toBe('light');
    expect(v.updatedAt).toBe('2026-12-08T12:00:00Z');
    expect(v.basis).toBe('aggregate sensor count');
    expect(text).not.toMatch(/"F1"|dev1|personCount|"count"|"ratio"|edge-v1|AUTH|OP-2026/);
    expect(v.notice).toMatch(/No images or personal data/);
  });
  it('says unknown when there is no estimate and shows the range when uncertain', () => {
    const none = publicView(estimateOccupancy({ reports: [], feed: feed(), now: NOW }));
    expect(none).toMatchObject({ level: 'unknown', basis: 'none', freshness: 'out of date' });
    const f = feed();
    const unc = publicView(estimateOccupancy({ reports: accepted([rep({ personCount: 40 })], f), feed: f, now: NOW }));
    expect(unc.level).toBe('uncertain');
    expect(unc.levelRange).toHaveLength(2);
    expect(describeForScreenReader(unc).text).toMatch(/between \w+ and \w+/);
    expect(describeForScreenReader(none).text).toMatch(/not available/);
    expect(describeForScreenReader(publicView(full())).lang).toBe('en');
  });
});

describe('robustness evaluation', () => {
  const make = (rnd, nPer, noise = 0.1, nightNoise = 0.1) => {
    const out = [];
    for (const lighting of ['day', 'dusk', 'night']) for (const weather of ['clear', 'rain', 'fog']) for (const cameraAngle of ['low', 'mid', 'high']) {
      for (let i = 0; i < nPer; i += 1) {
        const truth = 5 + Math.floor(rnd() * 60);
        const sd = lighting === 'night' ? nightNoise : noise;
        out.push({ truth, estimate: Math.max(0, Math.round(truth * (1 + (rnd() - 0.5) * 2 * sd))), slice: { lighting, weather, cameraAngle, device: `dev${i % 2}` } });
      }
    }
    return out;
  };
  it('passes the gate on a well-behaved synthetic set and beats the constant baseline with an interval', () => {
    const r = evaluateRobustness(make(seededRandom(1), 8));
    expect(r.n).toBe(216);
    expect(r.gate.passes).toBe(true);
    expect(r.failingSlices).toEqual([]);
    expect(r.dims.lighting.night.within20Ci[0]).toBeLessThanOrEqual(r.dims.lighting.night.within20);
    expect(r.baseline.maeAdvantageOfEstimator.value).toBeGreaterThan(0);
    expect(r.baseline.maeAdvantageOfEstimator.ci95[0]).toBeGreaterThan(0);
    expect(r.caveat).toMatch(/supplied sample only/);
    expect(JSON.stringify(evaluateRobustness(make(seededRandom(1), 8)))).toBe(JSON.stringify(r));
  });
  it('fails the gate and names the failing slice when night is much worse', () => {
    const r = evaluateRobustness(make(seededRandom(2), 8, 0.05, 0.9));
    expect(r.gate.passes).toBe(false);
    expect(r.failingSlices).toContain('lighting:night');
    expect(r.gap).toBeGreaterThan(0.15);
  });
  it('fails the gate when a required slice has too few samples', () => {
    const r = evaluateRobustness(make(seededRandom(3), 8).filter((s) => s.slice.weather !== 'fog'));
    expect(r.gate.passes).toBe(false);
    expect(r.missingSlices).toContain('weather:fog');
    const tiny = evaluateRobustness(make(seededRandom(3), 1));
    expect(tiny.missingSlices.length).toBeGreaterThan(5);
    expect(() => evaluateRobustness([])).toThrow(CrowdingError);
  });
  it('fits calibration per slice and lists slices with too few samples', () => {
    const rnd = seededRandom(4);
    const samples = make(rnd, 8).map((s) => (s.slice.lighting === 'night' ? { ...s, estimate: Math.round(s.truth * 0.7) } : s));
    const cal = fitCalibration(samples);
    expect(cal.slices['lighting:night'].bias).toBeGreaterThan(1.3);
    expect(cal.slices['lighting:day'].bias).toBeLessThan(1.2);
    const sparse = fitCalibration(samples.slice(0, 30), { minN: 25 });
    expect(sparse.insufficient.length).toBeGreaterThan(0);
    expect(wilson(5, 10)).toHaveLength(2);
    expect(wilson(0, 0)).toBeNull();
  });
});

describe('retention and audit', () => {
  it('aggregates old reports to hourly medians, drops old aggregates and manual counts, keeps recent ones', () => {
    const old = (i, c) => ({ feedId: 'F1', t: NOW - 40 * DAY + i * MIN, personCount: c });
    const out = sweepRetention({
      reports: [old(0, 10), old(1, 20), old(2, 30), { feedId: 'F1', t: NOW - DAY, personCount: 5 }],
      aggregates: [{ feedId: 'F1', hour: at(-800 * DAY), medianCount: 3, reports: 4 }],
      manualCounts: [{ feedId: 'F1', t: NOW - 100 * DAY, count: 4 }, { feedId: 'F1', t: NOW - DAY, count: 4 }],
    }, NOW);
    expect(out.reports).toHaveLength(1);
    expect(out.aggregatedReports).toBe(3);
    expect(out.aggregates).toHaveLength(1);
    expect(out.aggregates[0]).toMatchObject({ medianCount: 20, reports: 3 });
    expect(out.manualCounts).toHaveLength(1);
  });
  it('limits roles and detects audit tampering', () => {
    expect(can('edge_device', 'submit_report')).toBe(true);
    expect(can('edge_device', 'view_estimates')).toBe(false);
    expect(can('operator', 'register_feed')).toBe(false);
    expect(can('admin', 'register_feed')).toBe(true);
    expect(can('auditor', 'view_audit')).toBe(true);
    expect(can('constructor', 'view_audit')).toBe(false);
    const audit = createAuditLog();
    audit.append({ action: 'a_one', role: 'admin', actorId: 'x' });
    audit.append({ action: 'a_two', role: 'admin', actorId: 'x', codes: ['why'] });
    const list = audit.entries();
    list[0].subject = 'tampered';
    expect(verifyAuditChain(list)).toEqual({ ok: false, brokenAt: 1 });
    expect(() => audit.append({ action: 'Bad Action', role: 'x', actorId: 'x' })).toThrow(/action/);
    expect(() => audit.append({ action: 'ok', role: 'x', actorId: 'x', codes: ['a b'] })).toThrow(/reason/);
  });
});
