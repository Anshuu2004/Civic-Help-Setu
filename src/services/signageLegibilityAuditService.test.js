import { describe, it, expect } from 'vitest';
import {
  SCRIPTS,
  LIMITATIONS,
  scriptOf,
  normaliseDigits,
  detectScripts,
  mixedScriptWords,
  captureGuidance,
  assessCaptureQuality,
  maskText,
  validateSignCapture,
  contrastRatio,
  scoreReadability,
  checkScripts,
  checkParity,
  prioritiseFinding,
  auditSign,
  manualChecklist,
  clusterSigns,
  compareSigns,
  authorize,
  planRetention,
  createAuditWorkspace,
  evaluateScriptDetection,
  evaluateRobustness,
  checkRobustness,
  angleBand,
  processSignCapture,
} from './signageLegibilityAuditService.js';

// All fixtures are synthetic. Text, coordinates and numbers are invented for tests.
// Source stays ASCII: non-ASCII text is written with \u escapes.
const NOW = '2026-12-08T10:00:00Z';
const HI_SCHOOL = '\u0938\u094d\u0915\u0942\u0932 \u0906\u0917\u0947'; // Devanagari words
const HI_200 = '\u0968\u0966\u0966'; // Devanagari digits for 200
const TA_WORD = '\u0baa\u0bb3\u0bcd\u0bb3\u0bbf'; // Tamil word
const GOOD_METRICS = { blurVariance: 250, meanBrightness: 120, glareFraction: 0.02, signAreaFraction: 0.4, skewDeg: 5, occlusionFraction: 0 };
const GOOD_VISUAL = { charHeightMm: 100, viewingDistanceM: 3, fgRgb: [0, 0, 0], bgRgb: [255, 255, 255], occlusionFraction: 0 };
const REQ = { scripts: ['Devanagari', 'Latin'] };
const REQUIREMENTS = { 'ward-7': REQ };

function region(id, text, over = {}) {
  return { regionId: id, text, confidence: 0.9, heightFraction: 0.12, ...over };
}

function raw(over = {}) {
  return {
    signId: 'S1',
    surveyId: 'SV-1',
    jurisdictionId: 'ward-7',
    capturedBy: 'sur-1',
    capturedAt: '2026-12-08T08:00:00Z',
    location: { lat: 12.9, lng: 77.6, accuracyM: 8 },
    signClass: 'direction',
    zone: 'standard',
    deviceClass: 'phone_mid',
    weather: 'clear',
    lighting: 'day',
    cameraAngleDeg: 10,
    metrics: GOOD_METRICS,
    visual: GOOD_VISUAL,
    ocrModelVersion: 'test-ocr-0.1',
    regions: [region('r1', `${HI_SCHOOL} ${HI_200}`), region('r2', 'SCHOOL AHEAD 200 m', { heightFraction: 0.1 })],
    ...over,
  };
}

function asset(over = {}) {
  const v = validateSignCapture(raw(over), NOW);
  if (!v.ok) throw new Error(v.issues.join(','));
  return v.asset;
}

const human = (role, id = 'u1', extra = {}) => ({ type: 'human', id, role, jurisdictionIds: ['ward-7'], ...extra });

describe('scripts and digits', () => {
  it('detects scripts by Unicode block', () => {
    expect(scriptOf('A'.codePointAt(0))).toBe('Latin');
    expect(scriptOf(0x0915)).toBe('Devanagari');
    expect(scriptOf(0x0b95)).toBe('Tamil');
    expect(scriptOf(0x0c15)).toBe('Telugu');
    expect(scriptOf(0x0627)).toBe('Arabic');
    expect(scriptOf('7'.codePointAt(0))).toBeNull();
    expect(scriptOf(0x0968)).toBeNull();
    expect(scriptOf(0x4e00)).toBeNull();
  });

  it('normalises digits of every supported script', () => {
    expect(normaliseDigits(HI_200)).toBe('200');
    expect(normaliseDigits('\u0662\u0660\u0660')).toBe('200');
    expect(normaliseDigits('\u06f2\u06f5')).toBe('25');
    expect(normaliseDigits('\u0be8\u0be6')).toBe('20');
    expect(normaliseDigits('Gate 7')).toBe('Gate 7');
  });

  it('reports scripts by share and primary', () => {
    const d = detectScripts(`${HI_SCHOOL} SCHOOL AHEAD`);
    expect(d.scripts).toContain('Devanagari');
    expect(d.scripts).toContain('Latin');
    expect(detectScripts('STOP').primary).toBe('Latin');
    expect(detectScripts('1234 -- ').primary).toBeNull();
    expect(detectScripts(TA_WORD).scripts).toEqual(['Tamil']);
  });

  it('ignores a script below the share threshold', () => {
    const d = detectScripts(`${'A'.repeat(30)}${TA_WORD}`);
    expect(d.scripts).toEqual(['Latin']);
  });

  it('counts words that mix scripts', () => {
    expect(mixedScriptWords('ab\u0915\u0916 ok')).toBe(1);
    expect(mixedScriptWords(`${HI_SCHOOL} STOP`)).toBe(0);
    expect(mixedScriptWords('a\u0915')).toBe(0);
  });

  it('lists all supported scripts', () => {
    expect(SCRIPTS).toContain('Malayalam');
    expect(SCRIPTS).toHaveLength(11);
  });
});

describe('capture guidance and quality', () => {
  it('offers manual mode and condition steps', () => {
    const g = captureGuidance({ lighting: 'backlit', weather: 'dust' });
    expect(g.manualModeAvailable).toBe(true);
    expect(g.steps).toContain('step_aside_so_the_sun_is_not_behind_the_sign');
    expect(g.steps).toContain('wipe_lens_and_recapture_when_visibility_improves');
    expect(g.steps).toContain('keep_people_and_vehicle_plates_out_of_frame');
  });

  it('passes good metrics and flags each failure with guidance', () => {
    expect(assessCaptureQuality(GOOD_METRICS).grade).toBe('ok');
    const q = assessCaptureQuality({ blurVariance: 5, meanBrightness: 30, glareFraction: 0.5, signAreaFraction: 0.05, skewDeg: 60, occlusionFraction: 0.7 });
    expect(q.reasons).toEqual(['blurry', 'too_dark', 'glare', 'sign_too_small_in_frame', 'sharp_angle', 'occluded']);
    expect(q.grade).toBe('retake_recommended');
    expect(q.guidance.every((g) => g.text.length > 0)).toBe(true);
  });

  it('marks very dark or tiny frames unusable and missing numbers unknown', () => {
    expect(assessCaptureQuality({ ...GOOD_METRICS, meanBrightness: 10 }).grade).toBe('unusable');
    expect(assessCaptureQuality({ ...GOOD_METRICS, signAreaFraction: 0.01 }).grade).toBe('unusable');
    expect(assessCaptureQuality(undefined).grade).toBe('unknown');
    expect(assessCaptureQuality({ ...GOOD_METRICS, blurVariance: 'x' }).grade).toBe('unknown');
  });

  it('is exact at thresholds and rejects bad policy', () => {
    expect(assessCaptureQuality({ ...GOOD_METRICS, blurVariance: 100 }).grade).toBe('ok');
    expect(assessCaptureQuality({ ...GOOD_METRICS, blurVariance: 99 }).reasons).toContain('blurry');
    expect(() => assessCaptureQuality(GOOD_METRICS, { policy: { maxGlareFraction: -1 } })).toThrow(/policy/);
  });

  it('bands angles', () => {
    expect(angleBand(5)).toBe('frontal');
    expect(angleBand(20)).toBe('oblique');
    expect(angleBand(60)).toBe('steep');
  });
});

describe('text privacy', () => {
  it('masks phone numbers, emails, ids and plates', () => {
    const m = maskText('Call 98765 43210 or help@example.org, id 1234 5678 9012, car KA 01 AB 1234');
    expect(m.masked).toBe(4);
    expect(m.text).not.toMatch(/98765|help@|1234 5678|KA 01/);
    expect(m.text).toContain('[masked]');
  });

  it('masks numbers written in other scripts too', () => {
    const m = maskText('\u096f\u096e\u096d\u096c\u096b \u096a\u0969\u0968\u0967\u0966');
    expect(m.masked).toBe(1);
  });

  it('keeps ordinary sign numbers and truncates long text', () => {
    expect(maskText('School 200 m').masked).toBe(0);
    const long = maskText('a'.repeat(500));
    expect(long.text).toHaveLength(120);
    expect(long.truncated).toBe(true);
  });

  it('never stores raw personal text in the asset', () => {
    const a = asset({ regions: [region('r1', 'Shop owner contact 98765 43210 mail a@b.co')] });
    expect(JSON.stringify(a)).not.toMatch(/98765|a@b\.co/);
    expect(a.regions[0].text).toContain('[masked]');
    expect(a.regions[0].textHash).toMatch(/^[0-9a-f]{14}$/);
  });
});

describe('capture validation', () => {
  it('accepts a good capture', () => {
    const v = validateSignCapture(raw(), NOW);
    expect(v.ok).toBe(true);
    expect(v.asset.regions).toHaveLength(2);
    expect(v.asset.regions[0].primaryScript).toBe('Devanagari');
    expect(v.asset.regions[1].primaryScript).toBe('Latin');
    expect(v.asset.redaction).toBe('not_needed');
    expect(v.asset.ocrModelVersion).toBe('test-ocr-0.1');
  });

  it('rejects bad fields', () => {
    expect(validateSignCapture(raw({ signId: '../x' }), NOW).issues).toContain('invalid_signId');
    expect(validateSignCapture(raw({ capturedAt: 'x' }), NOW).issues).toContain('invalid_capturedAt');
    expect(validateSignCapture(raw({ capturedAt: '2027-02-01T00:00:00Z' }), NOW).issues).toContain('captured_in_future');
    expect(validateSignCapture(raw({ capturedAt: '2020-01-01T00:00:00Z' }), NOW).issues).toContain('captured_too_old');
    expect(validateSignCapture(raw({ location: { lat: 200, lng: 0, accuracyM: 1 } }), NOW).issues).toContain('invalid_location');
    expect(validateSignCapture(raw({ signClass: 'blimp' }), NOW).issues).toContain('invalid_signClass');
    expect(validateSignCapture(raw({ zone: 'x' }), NOW).issues).toContain('invalid_zone');
    expect(validateSignCapture(raw({ weather: 'snow' }), NOW).issues).toContain('invalid_weather');
    expect(validateSignCapture(raw({ regions: 'text' }), NOW).issues).toContain('invalid_regions');
    expect(validateSignCapture(null, NOW).ok).toBe(false);
  });

  it('rejects legal-outcome and identity fields at any depth', () => {
    for (const key of ['fineAmount', 'violation', 'isIllegal', 'legalStatus', 'ownerName', 'occupantId', 'challanNo']) {
      expect(validateSignCapture(raw({ [key]: 'x' }), NOW).issues).toEqual(['prohibited_outcome']);
    }
    expect(validateSignCapture(raw({ visual: { ...GOOD_VISUAL, penalty: 1 } }), NOW).issues).toEqual(['prohibited_outcome']);
  });

  it('drops unknown and personal-looking keys and counts them', () => {
    const v = validateSignCapture(raw({ contactName: 'X', note: 'free', exifGps: '1,2' }), NOW);
    expect(v.ok).toBe(true);
    expect(v.droppedKeys).toBe(3);
    expect(v.personalKeysDropped).toBe(2);
    expect(JSON.stringify(v.asset)).not.toMatch(/contactName|free|exif/);
  });

  it('removes person, face, vehicle and plate regions without recording them', () => {
    const regions = [
      region('p1', 'x', { objectClass: 'person' }),
      region('p2', 'x', { objectClass: 'license_plate' }),
      region('p3', 'x', { objectClass: 'vehicle' }),
      region('r1', 'STOP'),
    ];
    const v = validateSignCapture(raw({ regions }), NOW);
    expect(v.prohibitedRegions).toBe(3);
    expect(v.asset.regions.map((r) => r.regionId)).toEqual(['r1']);
    expect(v.asset.redaction).toBe('pending');
  });

  it('counts malformed regions', () => {
    const regions = [region('a', 'x', { confidence: 2 }), region('b', 'x', { heightFraction: 0 }), region('c', 5), null, region('d', 'x'.repeat(3000))];
    const v = validateSignCapture(raw({ regions }), NOW);
    expect(v.invalidRegions).toBe(5);
    expect(v.asset.regions).toEqual([]);
  });

  it('drops invalid visual measurements instead of guessing', () => {
    expect(validateSignCapture(raw({ visual: { ...GOOD_VISUAL, fgRgb: [0, 0] } }), NOW).asset.visual).toBeNull();
    expect(validateSignCapture(raw({ visual: { ...GOOD_VISUAL, charHeightMm: -1 } }), NOW).asset.visual).toBeNull();
    expect(validateSignCapture(raw({ visual: { ...GOOD_VISUAL, bgRgb: [0, 0, 300] } }), NOW).asset.visual).toBeNull();
  });

  it('flags low location accuracy', () => {
    expect(validateSignCapture(raw({ location: { lat: 1, lng: 1, accuracyM: 400 } }), NOW).flags).toEqual(['low_location_accuracy']);
  });
});

describe('readability', () => {
  it('computes WCAG contrast', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBe(contrastRatio([255, 255, 255], [0, 0, 0]));
  });

  it('scores a clear sign readable', () => {
    const r = scoreReadability(asset());
    expect(r.band).toBe('readable');
    expect(r.parts.contrastRatio).toBe(21);
    expect(r.parts.legibleDistanceM).toBe(4);
  });

  it('reports low contrast, small text and occlusion', () => {
    const low = scoreReadability(asset({ visual: { ...GOOD_VISUAL, fgRgb: [120, 120, 120], bgRgb: [140, 140, 140] } }));
    expect(low.reasons).toContain('low_contrast');
    expect(low.band).not.toBe('readable');
    const small = scoreReadability(asset({ visual: { ...GOOD_VISUAL, charHeightMm: 25, viewingDistanceM: 10 } }));
    expect(small.reasons).toContain('too_small_for_distance');
    const occ = scoreReadability(asset({ visual: { ...GOOD_VISUAL, occlusionFraction: 0.6 } }));
    expect(occ.reasons).toContain('occluded');
    expect(occ.band).toBe('degraded');
  });

  it('can reach unreadable and never relies on missing data', () => {
    const bad = scoreReadability(asset({ visual: { ...GOOD_VISUAL, charHeightMm: 25, viewingDistanceM: 10, fgRgb: [120, 120, 120], bgRgb: [140, 140, 140], occlusionFraction: 0.9 }, regions: [region('r1', 'STOP', { confidence: 0.2 })] }));
    expect(bad.band).toBe('unreadable');
    expect(scoreReadability(asset({ visual: undefined })).band).toBe('not_assessed');
    expect(scoreReadability(asset({ regions: [] })).band).toBe('not_assessed');
  });
});

describe('multilingual checks', () => {
  it('finds all required scripts', () => {
    const s = checkScripts(asset(), REQ);
    expect(s.state).toBe('complete');
    expect(s.found).toEqual(['Devanagari', 'Latin']);
  });

  it('reports a possibly missing script only when the image and OCR are trustworthy', () => {
    const one = asset({ regions: [region('r1', 'SCHOOL AHEAD')] });
    expect(checkScripts(one, REQ)).toMatchObject({ state: 'possibly_missing', missing: ['Devanagari'] });
    const lowConf = asset({ regions: [region('r1', 'SCHOOL AHEAD'), region('r2', HI_SCHOOL, { confidence: 0.3 })] });
    expect(checkScripts(lowConf, REQ).state).toBe('uncertain');
    const blurry = asset({ regions: [region('r1', 'SCHOOL AHEAD')], metrics: { ...GOOD_METRICS, blurVariance: 10 } });
    expect(checkScripts(blurry, REQ).state).toBe('uncertain');
  });

  it('needs a local requirement and valid script names', () => {
    expect(checkScripts(asset(), null).state).toBe('requirements_unknown');
    expect(checkScripts(asset(), { scripts: [] }).state).toBe('requirements_unknown');
    expect(checkScripts(asset(), { scripts: ['Klingon'] }).state).toBe('requirements_unknown');
    expect(checkScripts(asset({ regions: [] }), REQ).state).toBe('no_text_found');
  });

  it('flags numbers that disagree between scripts', () => {
    expect(checkParity(asset(), REQ)).toEqual([]);
    const bad = asset({ regions: [region('r1', `${HI_SCHOOL} ${HI_200}`), region('r2', 'SCHOOL AHEAD 250 m', { heightFraction: 0.1 })] });
    expect(checkParity(bad, REQ)).toContain('number_mismatch');
  });

  it('flags a much smaller required secondary script', () => {
    const small = asset({ regions: [region('r1', HI_SCHOOL), region('r2', 'SCHOOL AHEAD', { heightFraction: 0.05 })] });
    expect(checkParity(small, REQ)).toContain('secondary_script_small:Latin');
    const edge = asset({ regions: [region('r1', HI_SCHOOL, { heightFraction: 0.1 }), region('r2', 'SCHOOL AHEAD', { heightFraction: 0.06 })] });
    expect(checkParity(edge, REQ)).toEqual([]);
  });

  it('flags mixed-script words', () => {
    expect(checkParity(asset({ regions: [region('r1', 'ab\u0915\u0916')] }), REQ)).toContain('mixed_script_word');
  });
});

describe('audit routing and findings', () => {
  it('sends a complete sign to a sample check and still needs a human', () => {
    const r = auditSign(asset(), REQ);
    expect(r.route).toBe('sample_check');
    expect(r.findings).toEqual([]);
    expect(r.requiresHumanReview).toBe(true);
    expect(r.translationStatus).toBe('unverified');
    expect(r.legalWordingStatus).toBe('not_assessed');
  });

  it('routes a missing script to human review with priority', () => {
    const a = asset({ signClass: 'warning', zone: 'school_zone', regions: [region('r1', 'SCHOOL AHEAD')] });
    const r = auditSign(a, REQ);
    expect(r.route).toBe('human_review');
    expect(r.findings[0].code).toBe('script_missing');
    expect(r.findings[0].priority).toMatchObject({ score: 85, band: 'high' });
    expect(r.legalReviewNeeded).toBe(true);
  });

  it('uses manual inspection with no OCR, unavailable OCR, no requirement or no text', () => {
    expect(auditSign(asset({ ocrModelVersion: undefined }), REQ).reason).toBe('no_ocr_configured');
    expect(auditSign(asset(), REQ, { ocrAvailable: false }).reason).toBe('ocr_unavailable');
    expect(auditSign(asset(), null).reason).toBe('requirements_unknown');
    expect(auditSign(asset({ regions: [] }), REQ).reason).toBe('no_text_found');
    expect(auditSign(asset({ metrics: undefined }), REQ).reason).toBe('quality_unknown');
  });

  it('asks for a retake when unusable and sends uncertain OCR to a human', () => {
    expect(auditSign(asset({ metrics: { ...GOOD_METRICS, meanBrightness: 5 } }), REQ).route).toBe('retake');
    const u = auditSign(asset({ regions: [region('r1', 'SCHOOL AHEAD'), region('r2', HI_SCHOOL, { confidence: 0.3 })] }), REQ);
    expect(u.route).toBe('human_review');
    expect(u.reason).toBe('uncertain_ocr');
    expect(u.findings.map((f) => f.code)).not.toContain('script_missing');
  });

  it('prioritises by zone, class and finding, not by OCR confidence', () => {
    expect(prioritiseFinding('mixed_script_word', { zone: 'standard', signClass: 'shop_front' })).toMatchObject({ score: 10, band: 'low' });
    expect(prioritiseFinding('secondary_script_small:Latin', { zone: 'transit_hub', signClass: 'direction' }).score).toBe(40);
    const lo = auditSign(asset({ regions: [region('r1', 'SCHOOL AHEAD', { confidence: 0.65 })] }), REQ);
    const hi = auditSign(asset({ regions: [region('r1', 'SCHOOL AHEAD', { confidence: 0.99 })] }), REQ);
    expect(lo.findings[0].priority.score).toBe(hi.findings[0].priority.score);
  });

  it('is deterministic and shows limitations and override', () => {
    const a = asset();
    expect(JSON.stringify(auditSign(a, REQ))).toBe(JSON.stringify(auditSign(a, REQ)));
    const r = auditSign(a, REQ);
    expect(r.display.limitations).toEqual([...LIMITATIONS]);
    expect(r.display.humanOverride.actions).toEqual(['approve', 'reject', 'correct']);
    expect(r.display.manualInspectionModeAvailable).toBe(true);
  });

  it('builds a manual checklist', () => {
    const c = manualChecklist(REQ);
    expect(c.items).toContain('is_devanagari_script_present');
    expect(c.items).toContain('do_numbers_agree_between_scripts');
    expect(manualChecklist(null).items.length).toBeGreaterThan(0);
  });

  it('never carries owner, fine or legal verdict fields', () => {
    expect(JSON.stringify(auditSign(asset(), REQ))).not.toMatch(/"(fine|penalty|violation|illegal|owner|occupant|verdict)/i);
  });
});

describe('clustering and before/after', () => {
  const at = (id, iso, over = {}) => asset({ signId: id, capturedAt: iso, ...over });

  it('clusters captures of the same sign and keeps different ones apart', () => {
    const c = clusterSigns([at('B', '2026-12-08T08:05:00Z'), at('A', '2026-12-08T08:00:00Z'), at('C', '2026-12-08T08:10:00Z', { regions: [region('r1', 'ENTRY GATE ONLY')] })]);
    expect(c).toEqual([
      { representative: 'A', members: ['A', 'B'], size: 2 },
      { representative: 'C', members: ['C'], size: 1 },
    ]);
  });

  it('keeps distant signs separate and ignores input order', () => {
    const far = at('F', '2026-12-08T08:01:00Z', { location: { lat: 12.95, lng: 77.6, accuracyM: 5 } });
    const list = [at('A', '2026-12-08T08:00:00Z'), far];
    expect(clusterSigns(list)).toHaveLength(2);
    expect(clusterSigns([...list].reverse())).toEqual(clusterSigns(list));
  });

  it('clusters near-identical text by token overlap', () => {
    const a = at('A', '2026-12-08T08:00:00Z', { regions: [region('r1', 'SCHOOL AHEAD SLOW DOWN PLEASE')] });
    const b = at('B', '2026-12-08T08:02:00Z', { regions: [region('r1', 'SCHOOL AHEAD SLOW DOWN PLEASE NOW')] });
    expect(clusterSigns([a, b])).toHaveLength(1);
  });

  it('compares a later capture and lists added scripts', () => {
    const before = at('B', '2026-12-01T08:00:00Z', { regions: [region('r1', 'SCHOOL AHEAD')] });
    const after = at('A', '2026-12-08T08:00:00Z');
    const r = compareSigns(before, after, REQ);
    expect(r.comparable).toBe(true);
    expect(r.scriptsAdded).toEqual(['Devanagari']);
    expect(r.scriptsRemoved).toEqual([]);
    expect(r.textChanged).toBe(true);
    expect(r.trust).toBe('normal');
    expect(r.advisoryOnly).toBe(true);
  });

  it('adds caveats and refuses incomparable pairs', () => {
    const a = at('B', '2026-12-01T08:00:00Z');
    expect(compareSigns(a, at('A', '2026-12-08T08:00:00Z', { lighting: 'night', weather: 'rain' }), REQ).caveats).toEqual(['different_lighting', 'different_weather']);
    expect(compareSigns(at('A', '2026-12-08T08:00:00Z'), a, REQ).reasons).toContain('after_not_later_than_before');
    expect(compareSigns(a, at('A', '2026-12-08T08:00:00Z', { location: { lat: 13, lng: 77.6, accuracyM: 5 } }), REQ).reasons).toContain('different_location');
  });
});

describe('permissions and retention', () => {
  const a = asset();
  const pending = asset({ regions: [region('p1', 'x', { objectClass: 'person' }), region('r1', 'STOP')] });

  it('requires humans, roles, jurisdiction and redaction', () => {
    expect(authorize({ type: 'model', id: 'm', role: 'supervisor' }, 'decide_translation', a).reason).toBe('human_required');
    expect(authorize(human('surveyor'), 'decide_translation', a).reason).toBe('role_not_permitted');
    expect(authorize(human('translator_reviewer'), 'decide_translation', a).allowed).toBe(true);
    expect(authorize(human('translator_reviewer'), 'decide_legal', a).allowed).toBe(false);
    expect(authorize(human('legal_reviewer'), 'decide_legal', a).allowed).toBe(true);
    expect(authorize({ ...human('supervisor'), jurisdictionIds: ['ward-9'] }, 'escalate', a).reason).toBe('outside_jurisdiction');
    expect(authorize(human('translator_reviewer'), 'view_redacted', pending).reason).toBe('redaction_required');
    expect(authorize(human('surveyor', 'sur-2'), 'view_own_raw', a).reason).toBe('not_own_capture');
    expect(authorize(human('surveyor', 'sur-1'), 'view_own_raw', a).allowed).toBe(true);
    expect(authorize(human('auditor'), 'view_audit').allowed).toBe(true);
  });

  it('plans retention with an evidence hold', () => {
    expect(planRetention(a, '2026-12-08T10:00:00Z').rawMedia.action).toBe('keep');
    expect(planRetention(a, '2027-01-10T10:00:00Z').rawMedia.action).toBe('delete_now');
    expect(planRetention(a, '2030-01-01T00:00:00Z').record.action).toBe('delete_now');
    const held = asset({ evidenceHold: true });
    expect(planRetention(held, '2030-01-01T00:00:00Z').rawMedia).toEqual({ action: 'hold', reason: 'evidence_hold' });
    expect(planRetention(held, '2030-01-01T00:00:00Z').record.action).toBe('keep');
    expect(planRetention(a, '2026-12-08T10:00:00Z').storedText).toBe('masked_text_hash_and_scripts_only');
    expect(() => planRetention(a, 'bad')).toThrow(/valid time/);
  });
});

describe('review workspace', () => {
  function setup(over = {}) {
    const ws = createAuditWorkspace({ now: NOW });
    const a = asset(over);
    const r = auditSign(a, REQ);
    const items = ws.enqueue(r, a);
    return { ws, a, items };
  }

  it('queues a translation item, plus a legal-wording item for regulatory signs', () => {
    expect(setup().items).toHaveLength(1);
    const reg = setup({ signClass: 'government_notice' });
    expect(reg.items.map((i) => i.subjectId)).toEqual(['S1', 'S1.legal']);
    expect(reg.items[1].requiredRole).toBe('legal_reviewer');
  });

  it('does not queue a retake', () => {
    const ws = createAuditWorkspace({ now: NOW });
    const a = asset({ metrics: { ...GOOD_METRICS, meanBrightness: 1 } });
    expect(() => ws.enqueue(auditSign(a, REQ), a)).toThrow(/retake/);
  });

  it('needs reviewer competence in the scripts under review', () => {
    const { ws } = setup();
    const tamilOnly = human('translator_reviewer', 'tr-1', { scripts: ['Tamil'] });
    expect(() => ws.decide('S1', tamilOnly, 'approve', 'looks consistent')).toThrow(/competence/);
    const ok = human('translator_reviewer', 'tr-2', { scripts: ['Devanagari'] });
    expect(ws.decide('S1', ok, 'approve', 'looks consistent').status).toBe('approved');
  });

  it('applies jurisdiction, humans, roles and reasons', () => {
    const { ws } = setup();
    const dev = { scripts: ['Devanagari'] };
    expect(() => ws.decide('S1', { ...human('translator_reviewer', 'x', dev), jurisdictionIds: ['ward-9'] }, 'approve', 'looks consistent')).toThrow(/jurisdiction/);
    expect(() => ws.decide('S1', { type: 'model', id: 'm', role: 'translator_reviewer', jurisdictionIds: ['ward-7'], scripts: ['Devanagari'] }, 'approve', 'looks consistent')).toThrow(/human/);
    expect(() => ws.decide('S1', human('auditor', 'a', dev), 'approve', 'looks consistent')).toThrow(/cannot decide/);
    expect(() => ws.decide('S1', human('translator_reviewer', 'x', dev), 'approve', 'ok')).toThrow(/reason/);
    expect(() => ws.decide('NOPE', human('translator_reviewer', 'x', dev), 'approve', 'looks consistent')).toThrow(/no such item/);
  });

  it('keeps legal wording with legal reviewers only', () => {
    const { ws } = setup({ signClass: 'government_notice' });
    expect(() => ws.decide('S1.legal', human('supervisor', 's1'), 'approve', 'wording checked')).toThrow(/cannot decide/);
    expect(ws.decide('S1.legal', human('legal_reviewer', 'lr-1'), 'approve', 'wording checked').status).toBe('approved');
  });

  it('refuses corrections holding legal outcomes and supports appeal by a different person', () => {
    const { ws } = setup();
    const rev = human('translator_reviewer', 'tr-1', { scripts: ['Devanagari'] });
    expect(() => ws.decide('S1', rev, 'correct', 'wrong script', { fineAmount: 1 })).toThrow(/legal outcome/);
    ws.decide('S1', rev, 'reject', 'text not matching');
    ws.queue.appeal('S1', 'appellant-ref', 'please recheck this');
    expect(() => ws.queue.resolveAppeal('S1', rev, 'overturn')).toThrow(/different person/);
    expect(ws.queue.resolveAppeal('S1', human('supervisor', 'sup-1'), 'overturn').status).toBe('approved');
  });

  it('keeps a verifiable audit log without text, coordinates or free-text reasons', () => {
    const { ws } = setup();
    ws.decide('S1', human('translator_reviewer', 'tr-1', { scripts: ['Devanagari'] }), 'approve', 'private reasoning words here');
    expect(ws.audit.verify().ok).toBe(true);
    const text = JSON.stringify(ws.audit.all());
    expect(text).not.toMatch(/private reasoning|12\.9|77\.6|SCHOOL AHEAD/);
    expect(ws.audit.all().map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
  });
});

describe('evaluation and robustness', () => {
  it('reports per-script precision and recall and withholds thin slices', () => {
    const samples = [];
    for (let i = 0; i < 12; i += 1) samples.push({ truthScripts: ['Latin', 'Tamil'], predictedScripts: i === 0 ? ['Latin'] : ['Latin', 'Tamil'] });
    for (let i = 0; i < 3; i += 1) samples.push({ truthScripts: ['Telugu'], predictedScripts: ['Telugu'] });
    samples.push({ truthScripts: ['Latin'], predictedScripts: null });
    const rep = evaluateScriptDetection(samples, { minSupport: 10 });
    expect(rep.perScript.Tamil.recall).toBeCloseTo(11 / 12, 5);
    expect(rep.perScript.Tamil.precision).toBe(1);
    expect(rep.perScript.Telugu.insufficientSupport).toBe(true);
    expect(rep.perScript.Telugu.recall).toBeNull();
    expect(rep.abstained).toBe(1);
    expect(rep.note).toMatch(/not a claim/);
    expect(() => evaluateScriptDetection([])).toThrow(/non-empty/);
  });

  const dims = { weather: ['clear', 'rain', 'fog'], lighting: ['day', 'dusk', 'night'], deviceClass: ['phone_low', 'phone_mid', 'phone_high'], angleBand: ['frontal', 'oblique', 'steep'] };
  function make({ n = 120, weak = null } = {}) {
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const truth = i % 2 === 0 ? 'readable' : 'poor';
      const pick = (arr) => arr[i % arr.length];
      const s = { truth, predicted: truth, weather: pick(dims.weather), lighting: pick(dims.lighting), deviceClass: pick(dims.deviceClass), angleBand: pick(dims.angleBand) };
      if (weak && s[weak.dim] === weak.value) s.predicted = null;
      out.push(s);
    }
    return out;
  }

  it('passes with balanced strong synthetic samples', () => {
    expect(checkRobustness(evaluateRobustness(make()))).toEqual({ pass: true, problems: [] });
  });

  it('fails closed on missing coverage, thin slices and gaps', () => {
    expect(checkRobustness(evaluateRobustness(make().filter((s) => s.lighting !== 'night'))).problems).toContain('lighting:night:coverage_missing');
    expect(checkRobustness(evaluateRobustness(make({ n: 24 }))).problems).toContain('weather:clear:insufficient_support');
    const gap = checkRobustness(evaluateRobustness(make({ weak: { dim: 'weather', value: 'fog' } })));
    expect(gap.pass).toBe(false);
    expect(gap.problems).toContain('weather:fog:recall_below_target');
    expect(gap.problems).toContain('weather:recall_gap_exceeds_limit');
  });

  it('rejects empty samples', () => {
    expect(() => evaluateRobustness([])).toThrow(/non-empty/);
  });
});

describe('end to end and abuse cases', () => {
  it('processes a good capture', () => {
    const r = processSignCapture(raw(), REQUIREMENTS, { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.result.route).toBe('sample_check');
    expect(r.retention.rawMedia.action).toBe('keep');
    expect(r.manualChecklist).toBeNull();
  });

  it('gives a manual checklist when the jurisdiction has no requirement', () => {
    const r = processSignCapture(raw(), {}, { now: NOW });
    expect(r.result.reason).toBe('requirements_unknown');
    expect(r.manualChecklist.items.length).toBeGreaterThan(0);
  });

  it('returns only issue codes for a rejected capture', () => {
    expect(processSignCapture(raw({ fineAmount: 5 }), REQUIREMENTS, { now: NOW })).toEqual({ ok: false, issues: ['prohibited_outcome'] });
  });

  it('treats injection-like OCR text as plain text and does not pollute prototypes', () => {
    const r = processSignCapture(raw({ regions: [region('r1', "'; DROP TABLE signs;-- <script>alert(1)</script>")], __proto__: { polluted: true } }), REQUIREMENTS, { now: NOW });
    expect(r.ok).toBe(true);
    expect({}.polluted).toBeUndefined();
    expect(r.asset.regions[0].scripts).toEqual(['Latin']);
  });

  it('handles huge counts of regions without throwing and does not mutate input', () => {
    const regions = Array.from({ length: 300 }, (_, i) => region(`r${i}`, `LINE ${i}`));
    const input = raw({ regions });
    const copy = JSON.stringify(input);
    expect(processSignCapture(input, REQUIREMENTS, { now: NOW }).ok).toBe(true);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(processSignCapture(raw(), REQUIREMENTS, { now: NOW }))).toBe(JSON.stringify(processSignCapture(raw(), REQUIREMENTS, { now: NOW })));
  });
});
