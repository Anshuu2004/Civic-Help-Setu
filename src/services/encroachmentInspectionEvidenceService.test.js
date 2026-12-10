import { describe, it, expect } from 'vitest';
import {
  OBJECT_CLASSES,
  LIMITATIONS,
  angleBand,
  captureGuidance,
  assessImageQuality,
  validateCapture,
  routeCapture,
  buildDisplay,
  clusterDuplicates,
  compareBeforeAfter,
  authorize,
  planRetention,
  buildEscalation,
  createInspectionWorkspace,
  evaluateRobustness,
  checkRobustness,
  processCapture,
} from './encroachmentInspectionEvidenceService.js';

// All fixtures are synthetic. Coordinates, ids and numbers are invented for tests.
const NOW = '2026-12-08T10:00:00Z';
const GOOD_METRICS = { blurVariance: 250, meanBrightness: 120, contrastStd: 45, glareFraction: 0.02, widthPx: 3000, heightPx: 2000, tiltDeg: 3 };

function raw(over = {}) {
  return {
    assetId: 'A1',
    inspectionId: 'INS-1',
    jurisdictionId: 'ward-7',
    capturedBy: 'insp-1',
    capturedAt: '2026-12-08T08:00:00Z',
    location: { lat: 12.9, lng: 77.6, accuracyM: 8 },
    cameraHeadingDeg: 90,
    cameraAngleDeg: 10,
    deviceClass: 'phone_mid',
    weather: 'clear',
    lighting: 'day',
    surveyRef: 'SR/2026/14',
    metrics: GOOD_METRICS,
    modelVersion: 'test-model-0.1',
    detections: [{ detectionId: 'd1', objectClass: 'temporary_structure', confidence: 0.9, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }],
    ...over,
  };
}

function asset(over = {}) {
  const v = validateCapture(raw(over), NOW);
  if (!v.ok) throw new Error(v.issues.join(','));
  return v.asset;
}

const human = (role, id = 'u1', jurisdictionIds = ['ward-7']) => ({ type: 'human', id, role, jurisdictionIds });

describe('capture guidance and quality checks', () => {
  it('returns base steps and always offers manual mode', () => {
    const g = captureGuidance({});
    expect(g.manualModeAvailable).toBe(true);
    expect(g.steps).toContain('keep_people_and_vehicle_plates_out_of_frame');
    expect(g.steps).toContain('manual_inspection_mode_is_always_available');
  });

  it('adds condition-specific steps', () => {
    expect(captureGuidance({ lighting: 'night' }).steps).toContain('use_steady_support_and_avoid_flash_on_people');
    expect(captureGuidance({ lighting: 'backlit' }).steps).toContain('step_aside_so_the_sun_is_not_behind_the_object');
    expect(captureGuidance({ weather: 'fog' }).steps).toContain('wipe_lens_and_recapture_when_visibility_improves');
    expect(captureGuidance({ deviceClass: 'phone_low' }).steps).toContain('tap_to_focus_and_hold_still');
  });

  it('passes good metrics', () => {
    expect(assessImageQuality(GOOD_METRICS)).toEqual({ grade: 'ok', reasons: [], guidance: [] });
  });

  it('flags each failing measure with guidance', () => {
    const q = assessImageQuality({ ...GOOD_METRICS, blurVariance: 20, glareFraction: 0.4, tiltDeg: -40, contrastStd: 5, widthPx: 600, heightPx: 500 });
    expect(q.grade).toBe('retake_recommended');
    expect(q.reasons).toEqual(['blurry', 'low_contrast', 'glare', 'low_resolution', 'tilted']);
    expect(q.guidance.map((g) => g.code)).toContain('hold_steady');
    expect(q.guidance.every((g) => typeof g.text === 'string')).toBe(true);
  });

  it('marks near-black or tiny images unusable', () => {
    expect(assessImageQuality({ ...GOOD_METRICS, meanBrightness: 5 }).grade).toBe('unusable');
    expect(assessImageQuality({ ...GOOD_METRICS, widthPx: 200, heightPx: 3000 }).grade).toBe('unusable');
  });

  it('is exact at thresholds', () => {
    expect(assessImageQuality({ ...GOOD_METRICS, blurVariance: 100 }).grade).toBe('ok');
    expect(assessImageQuality({ ...GOOD_METRICS, blurVariance: 99.99 }).reasons).toContain('blurry');
    expect(assessImageQuality({ ...GOOD_METRICS, meanBrightness: 220 }).grade).toBe('ok');
    expect(assessImageQuality({ ...GOOD_METRICS, meanBrightness: 221 }).reasons).toContain('too_bright');
  });

  it('treats missing or non-numeric metrics as unknown, never ok', () => {
    expect(assessImageQuality(undefined).grade).toBe('unknown');
    expect(assessImageQuality({ blurVariance: 'high' }).grade).toBe('unknown');
    expect(assessImageQuality({ ...GOOD_METRICS, blurVariance: NaN }).grade).toBe('unknown');
  });

  it('rejects an invalid policy', () => {
    expect(() => assessImageQuality(GOOD_METRICS, { policy: { minBlurVariance: -1 } })).toThrow(/policy/);
    expect(() => assessImageQuality(GOOD_METRICS, { policy: { acceptConfidence: 0.4, reviewConfidence: 0.6 } })).toThrow(/reviewConfidence/);
  });

  it('bands camera angles', () => {
    expect(angleBand(0)).toBe('frontal');
    expect(angleBand(14.9)).toBe('frontal');
    expect(angleBand(15)).toBe('oblique');
    expect(angleBand(35)).toBe('steep');
    expect(angleBand(NaN)).toBe('steep');
  });
});

describe('capture validation and privacy gate', () => {
  it('accepts a good capture and normalises it', () => {
    const v = validateCapture(raw(), NOW);
    expect(v.ok).toBe(true);
    expect(v.asset.schemaVersion).toBe(1);
    expect(v.asset.angleBand).toBe('frontal');
    expect(v.asset.redaction).toBe('not_needed');
    expect(v.asset.quality.grade).toBe('ok');
    expect(v.asset.detections).toHaveLength(1);
  });

  it('rejects bad ids, times, location, enums and refs', () => {
    expect(validateCapture(raw({ assetId: '../x' }), NOW).issues).toContain('invalid_assetId');
    expect(validateCapture(raw({ capturedAt: 'nope' }), NOW).issues).toContain('invalid_capturedAt');
    expect(validateCapture(raw({ capturedAt: '2027-01-01T00:00:00Z' }), NOW).issues).toContain('captured_in_future');
    expect(validateCapture(raw({ capturedAt: '2020-01-01T00:00:00Z' }), NOW).issues).toContain('captured_too_old');
    expect(validateCapture(raw({ location: { lat: 91, lng: 0, accuracyM: 5 } }), NOW).issues).toContain('invalid_location');
    expect(validateCapture(raw({ location: { lat: 1, lng: 1 } }), NOW).issues).toContain('invalid_location_accuracy');
    expect(validateCapture(raw({ weather: 'snow' }), NOW).issues).toContain('invalid_weather');
    expect(validateCapture(raw({ lighting: 'x' }), NOW).issues).toContain('invalid_lighting');
    expect(validateCapture(raw({ deviceClass: 'toaster' }), NOW).issues).toContain('invalid_deviceClass');
    expect(validateCapture(raw({ cameraAngleDeg: 120 }), NOW).issues).toContain('invalid_cameraAngleDeg');
    expect(validateCapture(raw({ surveyRef: '<script>alert(1)</script>' }), NOW).issues).toContain('invalid_surveyRef');
    expect(validateCapture(raw({ perceptualHash: 'xyz' }), NOW).issues).toContain('invalid_perceptualHash');
    expect(validateCapture(null, NOW).ok).toBe(false);
    expect(validateCapture([], NOW).ok).toBe(false);
  });

  it('flags low location accuracy and a missing survey reference but keeps the capture', () => {
    const v = validateCapture(raw({ location: { lat: 12.9, lng: 77.6, accuracyM: 500 }, surveyRef: undefined }), NOW);
    expect(v.ok).toBe(true);
    expect(v.flags).toEqual(['low_location_accuracy', 'no_survey_reference']);
  });

  it('drops personal-looking and unknown keys and counts them', () => {
    const v = validateCapture(raw({ contactName: 'X', exifGps: '1,2', note: 'free text', imageDataUrl: 'data:...' }), NOW);
    expect(v.ok).toBe(true);
    expect(v.droppedKeys).toBe(4);
    expect(v.personalKeysDropped).toBe(3);
    expect(JSON.stringify(v.asset)).not.toMatch(/ownerName|exif|free text|data:/);
  });

  it('rejects any legal-outcome or identity field at any depth', () => {
    for (const key of ['fineAmount', 'violation', 'isIllegal', 'legalStatus', 'occupantName', 'ownerId', 'demolitionOrder', 'challanNo', 'unauthorizedStructure']) {
      expect(validateCapture(raw({ [key]: 'x' }), NOW).issues).toEqual(['prohibited_outcome']);
    }
    expect(validateCapture(raw({ metrics: { ...GOOD_METRICS, verdict: 1, penalty: 2 } }), NOW).issues).toEqual(['prohibited_outcome']);
  });

  it('removes person, face, vehicle and plate detections without recording them', () => {
    const dets = [
      { detectionId: 'p1', objectClass: 'person', confidence: 0.99, bbox: { x: 0, y: 0, w: 0.2, h: 0.5 } },
      { detectionId: 'p2', objectClass: 'License_Plate', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { detectionId: 'p3', objectClass: 'vehicle', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { detectionId: 'p4', objectClass: 'human_face', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { detectionId: 'd1', objectClass: 'barrier', confidence: 0.7, bbox: { x: 0.2, y: 0.2, w: 0.2, h: 0.2 } },
    ];
    const v = validateCapture(raw({ detections: dets }), NOW);
    expect(v.ok).toBe(true);
    expect(v.prohibitedDetections).toBe(4);
    expect(v.redactionRequired).toBe(true);
    expect(v.asset.detections.map((d) => d.detectionId)).toEqual(['d1']);
    expect(v.asset.redaction).toBe('pending');
    expect(JSON.stringify(v.asset)).not.toMatch(/p1|p2|person|plate/i);
  });

  it('never lets a capture with prohibited classes claim no redaction is needed', () => {
    const dets = [{ detectionId: 'p1', objectClass: 'person', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.2, h: 0.5 } }];
    expect(validateCapture(raw({ detections: dets, redaction: 'not_needed' }), NOW).asset.redaction).toBe('pending');
    expect(validateCapture(raw({ detections: dets, redaction: 'applied' }), NOW).asset.redaction).toBe('applied');
  });

  it('counts malformed detections and keeps only taxonomy classes', () => {
    const dets = [
      { detectionId: 'a', objectClass: 'laser_cat', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { detectionId: 'b', objectClass: 'barrier', confidence: 1.5, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { detectionId: 'c', objectClass: 'barrier', confidence: 0.5, bbox: { x: 0.9, y: 0, w: 0.5, h: 0.1 } },
      { detectionId: 'd', objectClass: 'barrier', confidence: 0.5, bbox: { x: 0, y: 0, w: 0, h: 0.1 } },
      null,
    ];
    const v = validateCapture(raw({ detections: dets }), NOW);
    expect(v.invalidDetections).toBe(5);
    expect(v.asset.detections).toEqual([]);
    expect(OBJECT_CLASSES).not.toContain('person');
  });
});

describe('routing and advisory display', () => {
  it('sends high confidence on a good image to priority human review', () => {
    const r = routeCapture(asset());
    expect(r.route).toBe('human_review_priority');
    expect(r.requiresHumanReview).toBe(true);
    expect(r.staffViewAllowed).toBe(true);
  });

  it('uses the confidence bands exactly', () => {
    const mk = (c) => asset({ detections: [{ detectionId: 'd', objectClass: 'barrier', confidence: c, bbox: { x: 0, y: 0, w: 0.2, h: 0.2 } }] });
    expect(routeCapture(mk(0.8)).counts.candidate).toBe(1);
    expect(routeCapture(mk(0.79)).counts.review).toBe(1);
    expect(routeCapture(mk(0.5)).counts.review).toBe(1);
    expect(routeCapture(mk(0.49)).counts.discarded).toBe(1);
    expect(routeCapture(mk(0.49)).route).toBe('manual_inspection');
    expect(routeCapture(mk(0.49)).reason).toBe('nothing_flagged');
  });

  it('downgrades to normal review when quality is not ok', () => {
    const r = routeCapture(asset({ metrics: { ...GOOD_METRICS, blurVariance: 10 } }));
    expect(r.route).toBe('human_review');
    expect(r.reason).toBe('quality_downgrade');
  });

  it('asks for a retake when unusable', () => {
    expect(routeCapture(asset({ metrics: { ...GOOD_METRICS, meanBrightness: 2 } })).route).toBe('retake');
  });

  it('uses manual inspection with no model, unavailable inference or unknown quality', () => {
    expect(routeCapture(asset({ modelVersion: undefined })).reason).toBe('no_model_configured');
    expect(routeCapture(asset(), { inferenceAvailable: false }).reason).toBe('inference_unavailable');
    expect(routeCapture(asset({ metrics: undefined })).reason).toBe('quality_unknown');
  });

  it('blocks staff view until redaction is applied', () => {
    const dets = [{ detectionId: 'p1', objectClass: 'person', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.2, h: 0.5 } }];
    expect(routeCapture(asset({ detections: dets })).staffViewAllowed).toBe(false);
    expect(routeCapture(asset({ detections: dets, redaction: 'failed' })).staffViewAllowed).toBe(false);
    expect(routeCapture(asset({ detections: dets, redaction: 'applied' })).staffViewAllowed).toBe(true);
  });

  it('is deterministic', () => {
    const a = asset();
    expect(JSON.stringify(routeCapture(a))).toBe(JSON.stringify(routeCapture(a)));
  });

  it('display shows confidence, uncertainty, limitations and human override', () => {
    const d = buildDisplay(routeCapture(asset()));
    expect(d.items[0].confidence).toBe(0.9);
    expect(d.items[0].uncertainty).toBe(0.1);
    expect(d.items[0].label).toBe('possible_object_not_a_legal_finding');
    expect(d.limitations).toEqual([...LIMITATIONS]);
    expect(d.humanOverride.available).toBe(true);
    expect(d.manualInspectionModeAvailable).toBe(true);
    expect(d.advisoryOnly).toBe(true);
    expect(d.modelVersion).toBe('test-model-0.1');
  });

  it('display never carries owner, occupant or legal wording fields', () => {
    expect(JSON.stringify(buildDisplay(routeCapture(asset())))).not.toMatch(/"(owner|occupant|fine|violation|illegal)/i);
  });
});

describe('duplicate clustering and before/after comparison', () => {
  const at = (id, iso, extra = {}) => asset({ assetId: id, capturedAt: iso, ...extra });

  it('clusters a burst by time and place when there is no hash', () => {
    const c = clusterDuplicates([at('B', '2026-12-08T08:00:10Z'), at('A', '2026-12-08T08:00:00Z'), at('C', '2026-12-08T09:30:00Z')]);
    expect(c).toEqual([
      { representative: 'A', members: ['A', 'B'], size: 2 },
      { representative: 'C', members: ['C'], size: 1 },
    ]);
  });

  it('uses the perceptual hash when both have one', () => {
    const same = clusterDuplicates([at('A', '2026-12-08T06:00:00Z', { perceptualHash: 'ffff0000ffff0000' }), at('B', '2026-12-08T07:00:00Z', { perceptualHash: 'ffff0000ffff0001' })]);
    expect(same).toHaveLength(1);
    const diff = clusterDuplicates([at('A', '2026-12-08T06:00:00Z', { perceptualHash: 'ffff0000ffff0000' }), at('B', '2026-12-08T06:00:05Z', { perceptualHash: '0000ffff0000ffff' })]);
    expect(diff).toHaveLength(2);
  });

  it('keeps far-apart places and long gaps separate', () => {
    const far = at('B', '2026-12-08T08:00:05Z', { location: { lat: 12.91, lng: 77.6, accuracyM: 5 } });
    expect(clusterDuplicates([at('A', '2026-12-08T08:00:00Z'), far])).toHaveLength(2);
    expect(clusterDuplicates([at('A', '2026-12-06T08:00:00Z', { perceptualHash: 'aaaaaaaaaaaaaaaa' }), at('B', '2026-12-08T08:00:00Z', { perceptualHash: 'aaaaaaaaaaaaaaaa' })])).toHaveLength(2);
  });

  it('is independent of input order and chains transitively', () => {
    const list = [at('A', '2026-12-08T06:00:00Z', { perceptualHash: '0000000000000000' }), at('B', '2026-12-08T06:10:00Z', { perceptualHash: '00000000000000ff' }), at('C', '2026-12-08T06:20:00Z', { perceptualHash: '000000000000ffff' })];
    const a = clusterDuplicates(list);
    const b = clusterDuplicates([...list].reverse());
    expect(a).toEqual(b);
    expect(a[0].members).toEqual(['A', 'B', 'C']);
  });

  const before = () => at('BEF', '2026-12-01T08:00:00Z');
  const after = (extra = {}) => at('AFT', '2026-12-08T08:00:00Z', extra);

  it('compares comparable captures and reports flagged-class changes only', () => {
    const empty = after({ detections: [] });
    const r = compareBeforeAfter(before(), empty);
    expect(r.comparable).toBe(true);
    expect(r.changes).toEqual([{ objectClass: 'temporary_structure', before: 1, after: 0, change: 'fewer_flagged' }]);
    expect(r.trust).toBe('normal');
    expect(r.advisoryOnly).toBe(true);
    expect(r.note).toMatch(/human inspector/);
  });

  it('lists caveats that reduce trust', () => {
    const r = compareBeforeAfter(before(), after({ lighting: 'night', weather: 'rain', deviceClass: 'phone_low', cameraAngleDeg: 50 }));
    expect(r.caveats).toEqual(['different_lighting', 'different_weather', 'different_device', 'different_camera_angle']);
    expect(r.trust).toBe('reduced');
  });

  it('refuses incomparable pairs', () => {
    expect(compareBeforeAfter(after(), before()).reasons).toContain('after_not_later_than_before');
    expect(compareBeforeAfter(before(), after({ location: { lat: 12.95, lng: 77.6, accuracyM: 5 } })).reasons).toContain('different_location');
    expect(compareBeforeAfter(before(), after({ cameraHeadingDeg: 270 })).reasons).toContain('different_viewpoint');
  });
});

describe('permissions, retention and escalation', () => {
  const a = asset();
  const pending = asset({ detections: [{ detectionId: 'p1', objectClass: 'person', confidence: 0.9, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } }] });

  it('requires a human actor', () => {
    expect(authorize({ type: 'model', id: 'm1', role: 'supervisor' }, 'decide', a).reason).toBe('human_required');
    expect(authorize(null, 'decide', a).allowed).toBe(false);
    expect(authorize({ type: 'human', id: '../x', role: 'reviewer' }, 'decide', a).allowed).toBe(false);
  });

  it('applies the role matrix', () => {
    expect(authorize(human('field_inspector'), 'decide', a).reason).toBe('role_not_permitted');
    expect(authorize(human('reviewer'), 'decide', a).allowed).toBe(true);
    expect(authorize(human('reviewer'), 'resolve_appeal', a).allowed).toBe(false);
    expect(authorize(human('supervisor'), 'resolve_appeal', a).allowed).toBe(true);
    expect(authorize(human('auditor'), 'decide', a).allowed).toBe(false);
    expect(authorize(human('auditor'), 'view_audit').allowed).toBe(true);
    expect(authorize(human('nobody'), 'view_audit').allowed).toBe(false);
  });

  it('scopes by jurisdiction', () => {
    expect(authorize(human('reviewer', 'u1', ['ward-9']), 'decide', a).reason).toBe('outside_jurisdiction');
    expect(authorize({ type: 'human', id: 'u1', role: 'reviewer' }, 'decide', a).reason).toBe('outside_jurisdiction');
  });

  it('lets only the capturing inspector view raw media', () => {
    expect(authorize(human('field_inspector', 'insp-1'), 'view_own_raw', a).allowed).toBe(true);
    expect(authorize(human('field_inspector', 'insp-2'), 'view_own_raw', a).reason).toBe('not_own_capture');
    expect(authorize(human('supervisor'), 'view_own_raw', a).allowed).toBe(false);
  });

  it('blocks staff viewing until redaction is applied', () => {
    expect(authorize(human('reviewer'), 'view_redacted', pending).reason).toBe('redaction_required');
    expect(authorize(human('reviewer'), 'view_redacted', a).allowed).toBe(true);
  });

  it('plans raw media retention by state', () => {
    expect(planRetention(a, null, '2026-12-08T10:00:00Z').rawMedia.action).toBe('keep');
    expect(planRetention(a, null, '2027-01-08T00:00:00Z').rawMedia.action).toBe('delete_now');
    const rej = planRetention(a, { decision: 'reject', decidedAt: '2026-12-08T09:00:00Z' }, '2026-12-16T00:00:00Z');
    expect(rej.rawMedia.action).toBe('delete_now');
    expect(planRetention(a, { decision: 'approve', decidedAt: '2026-12-08T09:00:00Z' }, '2026-12-16T00:00:00Z').rawMedia.action).toBe('keep');
  });

  it('pauses deletion under an evidence hold and eventually deletes the record', () => {
    const held = asset({ evidenceHold: true });
    expect(planRetention(held, null, '2030-01-01T00:00:00Z').rawMedia).toEqual({ action: 'hold', reason: 'evidence_hold' });
    expect(planRetention(held, null, '2030-01-01T00:00:00Z').record.action).toBe('keep');
    expect(planRetention(a, null, '2030-01-01T00:00:00Z').record.action).toBe('delete_now');
    expect(() => planRetention(a, null, 'bad')).toThrow(/valid time/);
  });

  it('builds an escalation only from a human decision and never a legal finding', () => {
    expect(() => buildEscalation({ subjectId: 'A1', status: 'pending' })).toThrow(/human approved/);
    expect(() => buildEscalation({ subjectId: 'A1', status: 'rejected' })).toThrow(/human approved/);
    expect(() => buildEscalation({ subjectId: 'A1', status: 'approved', appeal: { status: 'open' } })).toThrow(/appeal/);
    const e = buildEscalation({ subjectId: 'A1', status: 'approved' });
    expect(e.action).toBe('request_site_inspection');
    expect(e.level).toBe('field_inspector_site_visit');
    expect(e.note).toMatch(/No notice, fine, removal or legal finding/);
    expect(buildEscalation({ subjectId: 'A1', status: 'corrected' }, { clusterSize: 3 }).level).toBe('supervisor');
    expect(buildEscalation({ subjectId: 'A1', status: 'approved' }, { urgentSafety: true }).level).toBe('supervisor_same_day');
  });
});

describe('workspace: review, appeal and audit', () => {
  function setup() {
    const ws = createInspectionWorkspace({ now: NOW });
    const a = asset();
    const routing = routeCapture(a);
    ws.enqueue(routing, a);
    return { ws, a };
  }

  it('does not queue a capture that needs a retake', () => {
    const ws = createInspectionWorkspace({ now: NOW });
    const a = asset({ metrics: { ...GOOD_METRICS, meanBrightness: 1 } });
    expect(() => ws.enqueue(routeCapture(a), a)).toThrow(/retake/);
  });

  it('lets only humans in the right role decide, with a written reason', () => {
    const { ws } = setup();
    expect(() => ws.decide('A1', { type: 'model', id: 'm', role: 'reviewer' }, 'approve', 'looks fine')).toThrow(/human/);
    expect(() => ws.decide('A1', human('auditor'), 'approve', 'looks fine')).toThrow(/cannot decide/);
    expect(() => ws.decide('A1', human('reviewer'), 'approve', 'ok')).toThrow(/reason/);
    const item = ws.decide('A1', human('reviewer'), 'approve', 'confirmed by photo set');
    expect(item.status).toBe('approved');
  });

  it('refuses corrections that hold legal outcomes or identities', () => {
    const { ws } = setup();
    expect(() => ws.decide('A1', human('reviewer'), 'correct', 'wrong class', { fineAmount: 100 })).toThrow(/legal outcome/);
    expect(() => ws.decide('A1', human('reviewer'), 'correct', 'wrong class', { occupantName: 'x' })).toThrow(/legal outcome/);
    expect(ws.decide('A1', human('reviewer'), 'correct', 'wrong class', { objectClass: 'barrier' }).status).toBe('corrected');
  });

  it('supports appeal resolved by a different person', () => {
    const { ws } = setup();
    ws.decide('A1', human('reviewer', 'rev-1'), 'reject', 'not an object');
    ws.queue.appeal('A1', 'appellant-ref', 'I disagree with this');
    expect(() => ws.queue.resolveAppeal('A1', human('reviewer', 'rev-1'), 'overturn')).toThrow(/different person/);
    expect(ws.queue.resolveAppeal('A1', human('supervisor', 'sup-1'), 'overturn').status).toBe('approved');
  });

  it('keeps a verifiable audit log with no image content, free text or location', () => {
    const { ws } = setup();
    ws.decide('A1', human('reviewer', 'rev-1'), 'approve', 'a long written reason with private words');
    const events = ws.audit.all();
    expect(events.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    expect(ws.audit.verify().ok).toBe(true);
    const text = JSON.stringify(events);
    expect(text).not.toMatch(/private words|12\.9|77\.6|mediaRef/);
  });
});

describe('robustness evaluation', () => {
  const dims = {
    weather: ['clear', 'rain', 'fog'],
    lighting: ['day', 'dusk', 'night'],
    deviceClass: ['phone_low', 'phone_mid', 'phone_high'],
    angleBand: ['frontal', 'oblique', 'steep'],
  };

  // Synthetic samples. `hit` decides which slice the model gets right.
  function make({ n = 12, weak = null } = {}) {
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const truth = i % 2 === 0 ? 'barrier' : 'signboard';
      const pick = (arr) => arr[i % arr.length];
      const s = { truth, predicted: truth, weather: pick(dims.weather), lighting: pick(dims.lighting), deviceClass: pick(dims.deviceClass), angleBand: pick(dims.angleBand), quality: 'ok' };
      if (weak && s[weak.dim] === weak.value && i % weak.every === 0) s.predicted = null;
      out.push(s);
    }
    return out;
  }

  it('passes with strong, balanced synthetic samples', () => {
    const rep = evaluateRobustness(make({ n: 120 }), { minSupport: 10 });
    expect(checkRobustness(rep)).toEqual({ pass: true, problems: [] });
  });

  it('fails closed on missing coverage', () => {
    const rep = evaluateRobustness(make({ n: 120 }).filter((s) => s.weather !== 'fog'));
    expect(checkRobustness(rep).problems).toContain('weather:fog:coverage_missing');
  });

  it('fails closed on thin slices', () => {
    const rep = evaluateRobustness(make({ n: 24 }), { minSupport: 10 });
    expect(checkRobustness(rep).problems).toContain('weather:clear:insufficient_support');
  });

  it('reports a recall gap across slices', () => {
    const rep = evaluateRobustness(make({ n: 120, weak: { dim: 'lighting', value: 'night', every: 1 } }));
    const res = checkRobustness(rep);
    expect(res.pass).toBe(false);
    expect(res.problems).toContain('lighting:night:recall_below_target');
    expect(res.problems).toContain('lighting:recall_gap_exceeds_limit');
  });

  it('rejects empty input and states what the numbers mean', () => {
    expect(() => evaluateRobustness([])).toThrow(/non-empty/);
    expect(evaluateRobustness(make({ n: 30 })).note).toMatch(/not a claim about real-world performance/);
  });
});

describe('end to end and abuse cases', () => {
  it('processes a good capture', () => {
    const r = processCapture(raw(), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.routing.route).toBe('human_review_priority');
    expect(r.display.advisoryOnly).toBe(true);
    expect(r.retention.rawMedia.action).toBe('keep');
  });

  it('returns only issue codes for a rejected capture', () => {
    const r = processCapture(raw({ fineAmount: 500, capturedBy: 'x y' }), { now: NOW });
    expect(r).toEqual({ ok: false, issues: ['prohibited_outcome'] });
  });

  it('ignores injection-like text in references and keys', () => {
    const r = processCapture(raw({ surveyRef: "'; DROP TABLE assets;--" }), { now: NOW });
    expect(r.ok).toBe(false);
    expect(r.issues).toContain('invalid_surveyRef');
    const r2 = processCapture(raw({ __proto__: { polluted: true }, constructor: 'x' }), { now: NOW });
    expect(r2.ok).toBe(true);
    expect({}.polluted).toBeUndefined();
  });

  it('is deterministic for the same input', () => {
    expect(JSON.stringify(processCapture(raw(), { now: NOW }))).toBe(JSON.stringify(processCapture(raw(), { now: NOW })));
  });

  it('does not mutate its input', () => {
    const input = raw();
    const copy = JSON.stringify(input);
    processCapture(input, { now: NOW });
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('never outputs legal or identity fields', () => {
    expect(JSON.stringify(processCapture(raw(), { now: NOW }))).not.toMatch(/"(fine|penalty|violation|illegal|owner|occupant|verdict)/i);
  });
});
