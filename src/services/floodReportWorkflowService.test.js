import { describe, expect, it } from 'vitest';
import {
  buildAssessment,
  buildPublicAreaSummaries,
  chainAuditEntry,
  correctAssessment,
  createFloodRegistry,
  createReportRecord,
  decideAssessment,
  describeRegistry,
  effectiveStatus,
  findPersonalData,
  jurisdictionCovers,
  markSuperseded,
  notificationsFor,
  prepareAuditEntry,
  reportStatusView,
  supersedeTargets,
  toOfficerAssessment,
  toPublicAssessment,
  validateFloodReportInput,
  verifyAuditChain,
} from './floodReportWorkflowService.js';
import { FLOOD_UI_MESSAGES, describeFloodCode, floodText, resolveFloodLocale } from './floodReportingI18n.js';

// All areas, markers and readings are SYNTHETIC (src/data/floodDepthReportingSeed.js).
const NOW = '2026-12-08T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const ago = (m) => new Date(NOW_MS - m * 60000).toISOString();
const registry = createFloodRegistry();
const area = (id) => registry.getArea(id);
const human = (role, id = `officer-${role}`) => ({ type: 'human', id, role });

const markerInput = (over = {}) => ({
  areaId: 'demo-ward-01',
  siteId: 'RS-W01-UNDERPASS',
  observedAt: ago(10),
  measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 70, readingToleranceCm: 5 },
  ...over,
});
const visualInput = (over = {}) => ({ areaId: 'demo-ward-02', observedAt: ago(5), measurement: { type: 'visual', band: 'knee' }, ...over });

let seq = 0;
function report(input) {
  const v = validateFloodReportInput(input, { now: NOW, registry });
  if (!v.ok) throw new Error(JSON.stringify(v.errors));
  seq += 1;
  return createReportRecord(v.report, { id: `FDR-${String(seq).padStart(20, '0')}`, now: NOW });
}
const noEvidence = { sensors: [], rain: null, elevation: null, provenance: [] };
const heavyRain = { sensors: [], rain: { mmPerHour: 42, observedAt: ago(15) }, elevation: { siteM: 101.2, localMeanM: 102.0 }, provenance: [] };
const assess = (areaId, reports, evidence = noEvidence, id = 'FDA-a1') =>
  buildAssessment({ id, area: area(areaId), reports, evidence, registry, now: NOW });

describe('report validation', () => {
  it('accepts a marker reading and a visual observation and normalises them', () => {
    const m = validateFloodReportInput(markerInput({ landmark: '  Near the <b>school</b> gate ' }), { now: NOW, registry });
    expect(m.ok).toBe(true);
    expect(m.report).toMatchObject({ areaId: 'demo-ward-01', jurisdiction: 'demo-city-north', siteId: 'RS-W01-UNDERPASS', landmark: 'Near the school gate' });
    const v = validateFloodReportInput(visualInput(), { now: NOW, registry });
    expect(v.report.measurement).toEqual({ type: 'visual', band: 'knee' });
    expect(v.report.siteId).toBeNull();
  });
  it('defaults the reading tolerance and refuses values outside the allowed options', () => {
    const input = markerInput();
    delete input.measurement.readingToleranceCm;
    expect(validateFloodReportInput(input, { now: NOW, registry }).report.measurement.readingToleranceCm).toBe(5);
    const bad = validateFloodReportInput(markerInput({ measurement: { ...markerInput().measurement, readingToleranceCm: 7 } }), { now: NOW, registry });
    expect(bad.errors).toContainEqual({ field: 'measurement.readingToleranceCm', code: 'invalid_tolerance' });
  });
  it('rejects unknown areas, sites from another area, bad times and bad readings', () => {
    const errorsOf = (input) => validateFloodReportInput(input, { now: NOW, registry }).errors;
    expect(errorsOf(markerInput({ areaId: 'nowhere' }))).toContainEqual({ field: 'areaId', code: 'unknown_area' });
    expect(errorsOf(markerInput({ siteId: 'RS-W07-BRIDGE' }))).toContainEqual({ field: 'siteId', code: 'unknown_site' });
    expect(errorsOf(markerInput({ observedAt: 'yesterday' }))).toContainEqual({ field: 'observedAt', code: 'invalid_time' });
    expect(errorsOf(markerInput({ observedAt: ago(-30) }))).toContainEqual({ field: 'observedAt', code: 'in_future' });
    expect(errorsOf(markerInput({ observedAt: ago(49 * 60) }))).toContainEqual({ field: 'observedAt', code: 'too_old' });
    expect(errorsOf(markerInput({ measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 130 } })))
      .toContainEqual({ field: 'measurement.visibleAboveWaterCm', code: 'out_of_range' });
    expect(errorsOf(markerInput({ measurement: { type: 'reference', referenceObjectId: 'nope', visibleAboveWaterCm: 10 } })))
      .toContainEqual({ field: 'measurement.referenceObjectId', code: 'unknown_reference_object' });
    expect(errorsOf(visualInput({ measurement: { type: 'visual', band: 'neck' } }))).toContainEqual({ field: 'measurement.band', code: 'invalid_band' });
    expect(errorsOf(visualInput({ measurement: { type: 'photo' } }))).toContainEqual({ field: 'measurement', code: 'invalid_measurement' });
    expect(errorsOf(visualInput({ measurement: { type: 'reference', referenceObjectId: 'x', visibleAboveWaterCm: 1 } }))).toContainEqual({ field: 'siteId', code: 'unknown_site' });
    expect(errorsOf(visualInput({ landmark: 'x'.repeat(81) }))).toContainEqual({ field: 'landmark', code: 'too_long' });
    expect(errorsOf(visualInput({ severity: 'high' }))).toContainEqual({ field: 'severity', code: 'unexpected_field' });
    expect(validateFloodReportInput(null, { now: NOW, registry }).errors).toEqual([{ field: 'body', code: 'invalid_body' }]);
  });
  it('refuses personal data in keys and in the landmark text, without echoing it', () => {
    const cases = [
      visualInput({ reporterName: 'A' }),
      visualInput({ phone: '9876543210' }),
      visualInput({ photo: 'data:image/png;base64,AAAA' }),
      visualInput({ lat: 26.8 }),
      visualInput({ landmark: 'call 98765 43210' }),
      visualInput({ landmark: 'mail me at a@b.in' }),
      visualInput({ landmark: 'House no 42, lane 3' }),
      visualInput({ landmark: 'id 1234 5678 9012' }),
      visualInput({ measurement: { type: 'visual', band: 'knee', contactEmail: 'x' } }),
    ];
    for (const input of cases) {
      const r = validateFloodReportInput(input, { now: NOW, registry });
      expect(r.ok, JSON.stringify(input)).toBe(false);
      expect(r.personalData).toBe(true);
      expect(JSON.stringify(r.errors)).not.toMatch(/98765|a@b|1234 5678/);
    }
    expect(findPersonalData({ landmark: 'Near bus stop 12' }, ['landmark'])).toEqual([]);
  });
});

describe('assessment (uses the estimation service)', () => {
  it('turns a resident marker reading into a depth range that always needs a human', () => {
    const r = report(markerInput());
    const a = assess('demo-ward-01', [r], heavyRain);
    expect(a.advisory.depthRangeCm).toEqual({ lowCm: 35, highCm: 65, lowerBoundOnly: false });
    expect(a.advisory.level).toBe('warning');
    expect(a.advisory.possibleLevel).toBe('emergency_candidate');
    expect(a.status).toBe('pending_approval');
    expect(a.advisory.requiredApproverRole).toBe('emergency_officer');
    expect(a.advisory.reviewFlags).toContain('citizen_reading_unverified');
    expect(a.advisory.sources.map((s) => s.kind)).toEqual(['reference_reading', 'rainfall', 'elevation']);
    expect(a.reportIds).toEqual([r.id]);
    expect(a.published).toBeNull();
  });
  it('never auto-publishes a low level that rests on a resident reading', () => {
    const shallow = report(markerInput({ measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 105, readingToleranceCm: 2 } }));
    const a = assess('demo-ward-01', [shallow]);
    expect(['info', 'watch']).toContain(a.advisory.level);
    expect(a.status).toBe('pending_review');
    expect(a.advisory.requiredApproverRole).toBe('duty_officer');
  });
  it('keeps reports without a marker as observations capped at watch', () => {
    const a = assess('demo-ward-02', [report(visualInput()), report(visualInput({ measurement: { type: 'visual', band: 'above_waist' } }))]);
    expect(a.advisory.depthRangeCm).toBeNull();
    expect(a.advisory.level).toBe('watch');
    expect(a.advisory.reviewFlags).toContain('uncalibrated_photo_only');
    expect(a.status).toBe('pending_review');
  });
  it('publishes official gauge-only evidence at info or watch without a human, as the service allows', () => {
    const gauge = { ...noEvidence, sensors: [{ sensorId: 'G-W07-DRAIN', depthCm: 18, observedAt: ago(8) }] };
    const a = assess('demo-ward-07', [], gauge);
    expect(a.advisory.level).toBe('watch');
    expect(a.status).toBe('published');
    expect(a.published.approvedBy).toBeNull();
  });
  it('drops a reading whose marker calibration expired, lists it, and keeps it as an observation', () => {
    const r = report({ areaId: 'demo-ward-09', siteId: 'RS-W09-CULVERT', observedAt: ago(5), measurement: { type: 'reference', referenceObjectId: 'culvert-post', visibleAboveWaterCm: 10, readingToleranceCm: 5 } });
    const a = assess('demo-ward-09', [r]);
    expect(a.advisory.excludedSources).toContainEqual({ kind: 'reference_reading', id: r.id, reasons: ['calibration_expired'] });
    expect(a.advisory.depthRangeCm).toBeNull();
    expect(a.advisory.level).toBe('watch');
    expect(a.fusedSummary.photoReports).toBe(1);
  });
  it('excludes stale readings and ignores reports outside the window or another area', () => {
    const stale = report(markerInput({ observedAt: ago(150) }));
    const old = { ...report(markerInput()), observedAt: ago(7 * 60) };
    const other = report(visualInput());
    const a = assess('demo-ward-01', [stale, old, other]);
    expect(a.reportIds).toEqual([stale.id]);
    expect(a.advisory.excludedSources).toContainEqual({ kind: 'reference_reading', id: stale.id, reasons: ['stale'] });
    expect(a.status).toBe('no_advisory');
  });
  it('reports expiry from validUntil', () => {
    const a = assess('demo-ward-01', [report(markerInput())], heavyRain);
    expect(effectiveStatus(a, NOW)).toBe('pending_approval');
    expect(effectiveStatus(a, NOW_MS + 31 * 60000)).toBe('expired');
  });
});

describe('human decisions reuse the service review queue', () => {
  const pendingWarning = () => assess('demo-ward-01', [report(markerInput())], heavyRain, 'FDA-warn');

  it('lets an emergency officer approve a warning and publishes it with an accessible alert', () => {
    const { record, auditEvents } = decideAssessment(pendingWarning(), human('emergency_officer'), { decision: 'approve', note: 'Confirmed by patrol' }, NOW);
    expect(record.status).toBe('published');
    expect(record.published.approvedBy).toBe('officer-emergency_officer');
    expect(record.decision).toMatchObject({ decision: 'approve', role: 'emergency_officer', noteLength: 19 });
    expect(JSON.stringify(record)).not.toContain('Confirmed by patrol');
    expect(auditEvents.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    const view = toOfficerAssessment(record, { now: NOW, registry });
    expect(view.alert.role).toBe('alert');
    expect(view.alert.text).toMatch(/does not give evacuation orders/);
  });
  it('refuses a duty officer, a system actor, a short note, personal data and a bad decision', () => {
    const rec = pendingWarning();
    const code = (fn) => {
      try {
        fn();
      } catch (e) {
        return `${e.code}:${e.status}`;
      }
      return 'no error';
    };
    expect(code(() => decideAssessment(rec, human('duty_officer'), { decision: 'approve', note: 'looks fine' }, NOW))).toBe('forbidden:403');
    expect(code(() => decideAssessment(rec, { type: 'system', id: 'bot', role: 'emergency_officer' }, { decision: 'approve', note: 'auto ok' }, NOW))).toBe('human_required:403');
    expect(code(() => decideAssessment(rec, human('emergency_officer'), { decision: 'approve', note: 'ok' }, NOW))).toBe('note_required:400');
    expect(code(() => decideAssessment(rec, human('emergency_officer'), { decision: 'approve', note: 'call 9876543210' }, NOW))).toBe('personal_data:400');
    expect(code(() => decideAssessment(rec, human('emergency_officer'), { decision: 'evacuate', note: 'no such thing' }, NOW))).toBe('invalid_decision:400');
    expect(code(() => decideAssessment(rec, human('emergency_officer'), { decision: 'approve', note: 'too late now' }, NOW_MS + 31 * 60000))).toBe('expired:409');
    const done = decideAssessment(rec, human('emergency_officer'), { decision: 'reject', note: 'Marker misread' }, NOW).record;
    expect(done.status).toBe('rejected');
    expect(code(() => decideAssessment(done, human('emergency_officer'), { decision: 'approve', note: 'second go' }, NOW))).toBe('not_pending:409');
  });
  it('lets a duty officer decide a watch that came from observations', () => {
    const rec = assess('demo-ward-02', [report(visualInput())]);
    expect(decideAssessment(rec, human('duty_officer'), { decision: 'approve', note: 'Seen on patrol' }, NOW).record.status).toBe('published');
  });
});

describe('corrections re-run the grading rules', () => {
  const pendingWarning = () => assess('demo-ward-01', [report(markerInput())], heavyRain, 'FDA-corr');

  it('lowers a warning to a watch, keeps the original and the validity window', () => {
    const rec = pendingWarning();
    const { record } = correctAssessment(rec, human('emergency_officer'), { lowCm: 15, highCm: 25, note: 'Water receded at marker' }, NOW);
    expect(record.status).toBe('published');
    expect(record.advisory.level).toBe('watch');
    expect(record.advisory.reasons).toContain('corrected_by_officer');
    expect(record.advisory.validUntil).toBe(rec.advisory.validUntil);
    expect(record.correction.from).toEqual({ level: 'warning', depthRangeCm: rec.advisory.depthRangeCm });
    expect(record.correction.to.depthRangeCm).toEqual({ lowCm: 15, highCm: 25, lowerBoundOnly: false });
    expect(record.originalAdvisory.level).toBe('warning');
  });
  it('still needs an emergency officer to correct something that needed one', () => {
    expect(() => correctAssessment(pendingWarning(), human('duty_officer'), { lowCm: 15, highCm: 25, note: 'Water receded' }, NOW)).toThrow('forbidden');
  });
  it('cannot go above the evidence, cannot be used for "none", and validates the range', () => {
    const watch = assess('demo-ward-02', [report(visualInput())]);
    expect(() => correctAssessment(watch, human('emergency_officer'), { lowCm: 40, highCm: 50, note: 'Looks deeper' }, NOW)).toThrow('correction_exceeds_evidence');
    expect(() => correctAssessment(pendingWarning(), human('emergency_officer'), { lowCm: 0, highCm: 2, note: 'Dry now really' }, NOW)).toThrow('correction_to_none_use_reject');
    expect(() => correctAssessment(pendingWarning(), human('emergency_officer'), { lowCm: 30, highCm: 10, note: 'bad range' }, NOW)).toThrow('invalid_range');
  });
  it('keeps the emergency rule: no emergency level without two independent kinds', () => {
    const noRain = assess('demo-ward-01', [report(markerInput({ measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 30, readingToleranceCm: 2 } }))]);
    expect(noRain.advisory.level).toBe('warning');
    expect(noRain.advisory.possibleLevel).toBe('emergency_candidate');
    const { record } = correctAssessment(noRain, human('emergency_officer'), { lowCm: 80, highCm: 95, note: 'Confirmed deeper' }, NOW);
    expect(record.advisory.level).toBe('warning');
    expect(record.advisory.reasons).toContain('emergency_needs_two_independent_evidence_kinds');
  });
});

describe('superseding, audit chain and notifications', () => {
  it('replaces older open assessments and older published ones only', () => {
    const older = { id: 'FDA-1', areaId: 'demo-ward-01', status: 'pending_review', createdAt: ago(20), version: 1, history: [] };
    const published = { ...older, id: 'FDA-2', status: 'published' };
    const otherArea = { ...older, id: 'FDA-3', areaId: 'demo-ward-02' };
    const fresh = { id: 'FDA-9', areaId: 'demo-ward-01', status: 'pending_review', createdAt: NOW, version: 1 };
    expect(supersedeTargets([older, published, otherArea], fresh).map((r) => r.id)).toEqual(['FDA-1']);
    expect(supersedeTargets([older, published], { ...fresh, status: 'published', version: 2 }).map((r) => r.id)).toEqual(['FDA-2']);
    expect(supersedeTargets([published], { ...fresh, status: 'no_advisory' })).toEqual([]);
    expect(markSuperseded(older, 'FDA-9', NOW)).toMatchObject({ status: 'superseded', supersededBy: 'FDA-9', version: 2 });
  });
  it('sanitises audit details with the service log and detects tampering', () => {
    const e = prepareAuditEntry('flood.report_received', 'u-abc', 'FDR-1', { areaId: 'demo-ward-01', phone: '9876543210', reporterName: 'X', lat: 1 }, NOW);
    expect(e.detail).toEqual({ areaId: 'demo-ward-01' });
    const one = chainAuditEntry(null, e);
    const two = chainAuditEntry(one, { ...e, subjectId: 'FDR-2' });
    expect(verifyAuditChain([one, two])).toEqual({ ok: true, brokenAt: null });
    expect(verifyAuditChain([one, { ...two, subjectId: 'FDR-3' }])).toEqual({ ok: false, brokenAt: 2 });
  });
  it('notifies officers for pending items and the public only for published ones', () => {
    let n = 0;
    const newId = () => `FDN-${++n}`;
    const warn = assess('demo-ward-01', [report(markerInput())], heavyRain);
    expect(notificationsFor(warn, { newId, now: NOW })).toEqual([expect.objectContaining({ audience: 'officers', kind: 'approval_needed', level: 'warning' })]);
    const pub = decideAssessment(warn, human('emergency_officer'), { decision: 'approve', note: 'Confirmed' }, NOW).record;
    expect(notificationsFor(pub, { newId, now: NOW })).toEqual([expect.objectContaining({ audience: 'public', kind: 'advisory_published' })]);
  });
});

describe('views', () => {
  it('hides the level of an advisory under review from the public', () => {
    const rec = assess('demo-ward-01', [report(markerInput())], heavyRain);
    const pub = toPublicAssessment(rec, { now: NOW, registry });
    expect(pub.status).toBe('pending_approval');
    expect(pub.level).toBeUndefined();
    expect(pub.depthRangeCm).toBeUndefined();
  });
  it('shows range, uncertainty, evidence and an alert in the reader language once published', () => {
    const rec = decideAssessment(assess('demo-ward-01', [report(markerInput())], heavyRain), human('emergency_officer'), { decision: 'approve', note: 'Confirmed' }, NOW).record;
    const en = toPublicAssessment(rec, { now: NOW, registry });
    expect(en).toMatchObject({ level: 'warning', depthRangeCm: { lowCm: 35, highCm: 65 }, uncertainty: { rangeWidthCm: 30, possibleLevel: 'emergency_candidate' } });
    expect(en.sources.every((s) => !('id' in s))).toBe(true);
    expect(en.alert.text).toMatch(/Flood warning at Demo Ward 1, Riverside/);
    const hi = toPublicAssessment(rec, { now: NOW, registry, locale: 'hi' });
    expect(hi.alert.locale).toBe('hi');
    expect(hi.alert.heading).toContain('डेमो वार्ड 1');
    expect(hi.alert.text).toContain('निकासी के आदेश नहीं');
    expect(toPublicAssessment(rec, { now: NOW_MS + 31 * 60000, registry }).alert).toBeNull();
  });
  it('tells the report holder how their report was used', () => {
    const marker = report(markerInput());
    const visual = report({ ...visualInput(), areaId: 'demo-ward-01' });
    const rec = assess('demo-ward-01', [marker, visual], heavyRain);
    expect(reportStatusView(marker, rec, { now: NOW, registry }).usedAs).toBe('depth_reading');
    expect(reportStatusView(visual, rec, { now: NOW, registry }).usedAs).toBe('observation_only');
    const pending = reportStatusView(marker, null, { now: NOW, registry });
    expect(pending.usedAs).toBe('pending');
    expect(pending.timeline).toEqual([{ step: 'received', at: NOW }]);
    const expiredCal = report({ areaId: 'demo-ward-09', siteId: 'RS-W09-CULVERT', observedAt: ago(5), measurement: { type: 'reference', referenceObjectId: 'culvert-post', visibleAboveWaterCm: 10, readingToleranceCm: 5 } });
    const v = reportStatusView(expiredCal, assess('demo-ward-09', [expiredCal]), { now: NOW, registry });
    expect(v).toMatchObject({ usedAs: 'excluded', excludedReasons: ['calibration_expired'] });
  });
  it('summarises every area with report locations but no landmarks', () => {
    const marker = report({ ...markerInput(), landmark: 'Near the temple' });
    const rec = decideAssessment(assess('demo-ward-01', [marker], heavyRain), human('emergency_officer'), { decision: 'approve', note: 'Confirmed' }, NOW).record;
    const rows = buildPublicAreaSummaries({ assessments: [rec], reports: [marker, report(visualInput())], registry, now: NOW });
    expect(rows).toHaveLength(4);
    const w1 = rows.find((r) => r.areaId === 'demo-ward-01');
    expect(w1.current.level).toBe('warning');
    expect(w1.reportLocations).toEqual([{ siteId: 'RS-W01-UNDERPASS', label: 'Market underpass depth post', markerReadings: 1, observations: 0 }]);
    expect(JSON.stringify(rows)).not.toContain('temple');
    expect(rows.find((r) => r.areaId === 'demo-ward-02').reportLocations[0]).toMatchObject({ siteId: null, observations: 1 });
  });
  it('describes the registry with calibration status for the form', () => {
    const d = describeRegistry(registry, { now: NOW, locale: 'hi' });
    expect(d.sites.find((s) => s.siteId === 'RS-W09-CULVERT').calibrationStatus).toBe('expired');
    expect(d.areas[0].label).toContain('वार्ड');
    expect(d.visualBands).toContain('knee');
  });
});

describe('jurisdiction and text helpers', () => {
  it('matches officer scope exactly, case-insensitively, and never for an empty scope', () => {
    expect(jurisdictionCovers('*', 'demo-city-north')).toBe(true);
    expect(jurisdictionCovers('demo-city-north, demo-city-south', 'DEMO-CITY-SOUTH')).toBe(true);
    expect(jurisdictionCovers('demo-city-north', 'demo-city-south')).toBe(false);
    expect(jurisdictionCovers('', 'demo-city-north')).toBe(false);
    expect(jurisdictionCovers(undefined, 'demo-city-north')).toBe(false);
  });
  it('has a Hindi string for every English key and falls back to English otherwise', () => {
    const missing = Object.keys(FLOOD_UI_MESSAGES.en).filter((k) => !(k in FLOOD_UI_MESSAGES.hi));
    expect(missing).toEqual([]);
    expect(resolveFloodLocale('ta')).toBe('en');
    expect(resolveFloodLocale('hi-IN')).toBe('hi');
    expect(floodText('ta', 'tab.report')).toBe('Report flooding');
    expect(floodText('hi', 'depthRange', { low: 5, high: 10 })).toBe('गहराई 5 से 10 सेमी');
    expect(describeFloodCode('en', 'fused_depth_35_to_65_cm')).toBe('Combined depth estimate 35 to 65 cm');
    expect(describeFloodCode('en', 'fused_depth_60_to_unbounded_cm')).toMatch(/At least 60 cm/);
    expect(describeFloodCode('en', 'some_new_code')).toBe('some_new_code');
  });
});
