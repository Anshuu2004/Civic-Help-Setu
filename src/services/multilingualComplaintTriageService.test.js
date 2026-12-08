import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  ComplaintTriageError,
  DEFAULT_DEPARTMENTS,
  REVIEW_ROLES,
  RULES_VERSION,
  applyRules,
  checkLanguageCoverage,
  createAuditLog,
  createFeedbackStore,
  createReviewQueue,
  detectScript,
  driftReport,
  evaluatePredictions,
  expectedCalibrationError,
  explainPrediction,
  extractFeatures,
  fitTemperature,
  normalizeText,
  populationStabilityIndex,
  predictProbabilities,
  predictScores,
  redactText,
  requestClosure,
  stableHash,
  trainNaiveBayes,
  triageComplaint,
} from './multilingualComplaintTriageService';

// SYNTHETIC toy vocabularies, generated with a seeded PRNG. They only exercise the code
// paths (scripts, redaction, calibration, routing). They are NOT a measure of how well
// any real model handles Hindi, Tamil or any other language.
const NOW = '2026-12-08T10:00:00.000Z';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VOCAB = {
  en: {
    road_damage: ['pothole', 'road', 'crater', 'asphalt', 'crack'],
    water_supply: ['water', 'tap', 'pipe', 'supply', 'pressure'],
    sanitation_waste: ['garbage', 'waste', 'dump', 'smell', 'bin'],
    street_lighting: ['streetlight', 'lamp', 'dark', 'bulb', 'pole'],
    drainage_flooding: ['drain', 'sewer', 'overflow', 'clogged', 'puddle'],
    other: ['noise', 'sign', 'park', 'bench', 'tree'],
    common: ['near', 'the', 'is', 'broken', 'please', 'fix', 'since', 'days'],
  },
  hi: {
    road_damage: ['\u0917\u0921\u094d\u0922\u093e', '\u0938\u0921\u093c\u0915', '\u0926\u0930\u093e\u0930'],
    water_supply: ['\u092a\u093e\u0928\u0940', '\u0928\u0932', '\u092a\u093e\u0907\u092a'],
    sanitation_waste: ['\u0915\u091a\u0930\u093e', '\u0917\u0902\u0926\u0917\u0940', '\u0921\u092c\u094d\u092c\u093e'],
    street_lighting: ['\u092c\u0924\u094d\u0924\u0940', '\u0916\u0902\u092d\u093e', '\u0905\u0902\u0927\u0947\u0930\u093e'],
    drainage_flooding: ['\u0928\u093e\u0932\u0940', '\u092d\u0930\u093e\u0935', '\u0905\u0935\u0930\u0941\u0926\u094d\u0927'],
    other: ['\u092a\u0947\u095c', '\u0936\u094b\u0930', '\u092c\u0947\u0902\u091a'],
    common: ['\u092a\u093e\u0938', '\u0939\u0948', '\u0915\u0943\u092a\u092f\u093e', '\u0920\u0940\u0915'],
  },
  ta: {
    road_damage: ['\u0b9a\u0bbe\u0bb2\u0bc8', '\u0b95\u0bc1\u0bb4\u0bbf', '\u0baa\u0bb3\u0bcd\u0bb3\u0bae\u0bcd'],
    water_supply: ['\u0ba4\u0ba3\u0bcd\u0ba3\u0bc0\u0bb0\u0bcd', '\u0b95\u0bc1\u0bb4\u0bbe\u0baf\u0bcd', '\u0b95\u0bc1\u0b9f\u0bbf\u0ba8\u0bc0\u0bb0\u0bcd'],
    sanitation_waste: ['\u0b95\u0bc1\u0baa\u0bcd\u0baa\u0bc8', '\u0ba4\u0bc1\u0bb0\u0bcd\u0ba8\u0bbe\u0bb1\u0bcd\u0bb1\u0bae\u0bcd', '\u0ba4\u0bca\u0b9f\u0bcd\u0b9f\u0bbf'],
    street_lighting: ['\u0bb5\u0bbf\u0bb3\u0b95\u0bcd\u0b95\u0bc1', '\u0b95\u0bae\u0bcd\u0baa\u0bae\u0bcd', '\u0b87\u0bb0\u0bc1\u0bb3\u0bcd'],
    drainage_flooding: ['\u0b9a\u0bbe\u0b95\u0bcd\u0b95\u0b9f\u0bc8', '\u0bb5\u0bc6\u0bb3\u0bcd\u0bb3\u0bae\u0bcd', '\u0b85\u0b9f\u0bc8\u0baa\u0bcd\u0baa\u0bc1'],
    other: ['\u0bae\u0bb0\u0bae\u0bcd', '\u0b9a\u0ba4\u0bcd\u0ba4\u0bae\u0bcd', '\u0baa\u0bc2\u0b99\u0bcd\u0b95\u0bbe'],
    common: ['\u0b85\u0bb0\u0bc1\u0b95\u0bbf\u0bb2\u0bcd', '\u0b87\u0bb2\u0bcd\u0bb2\u0bc8', '\u0ba4\u0baf\u0bb5\u0bc1'],
  },
};

function makeSamples(lang, perCat, seed) {
  const rnd = mulberry32(seed);
  const v = VOCAB[lang];
  const out = [];
  for (const category of CATEGORIES) {
    for (let i = 0; i < perCat; i += 1) {
      const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
      const words = [pick(v[category]), pick(v.common), pick(v[category]), pick(v.common), pick(v[category])];
      out.push({ text: words.join(' '), category, language: lang });
    }
  }
  return out;
}

const TRAIN = [...makeSamples('en', 40, 1), ...makeSamples('hi', 40, 2), ...makeSamples('ta', 40, 3)];
const VALID = [...makeSamples('en', 12, 11), ...makeSamples('hi', 12, 12), ...makeSamples('ta', 12, 13)];
const TEST = [...makeSamples('en', 15, 21), ...makeSamples('hi', 15, 22), ...makeSamples('ta', 15, 23)];

const base = trainNaiveBayes(TRAIN, { version: 'toy-nb-1' });
const model = fitTemperature(base, VALID);
const JURISDICTION = { 'ward-1': { departments: { ...DEFAULT_DEPARTMENTS, road_damage: 'dept.roads_ward1' } }, 'ward-2': {} };
const officer = { type: 'human', id: 'officer-1', role: 'triage_officer' };
const supervisor = { type: 'human', id: 'sup-1', role: 'supervisor' };

describe('text handling', () => {
  it('normalises case, spaces and Indic digits', () => {
    expect(normalizeText('  HeLLo   World \u0967\u0968\u0969 ')).toBe('hello world 123');
    expect(() => normalizeText(5)).toThrow(ComplaintTriageError);
    expect(normalizeText('a'.repeat(5000)).length).toBe(2000);
  });
  it('detects scripts and lists candidate languages without over-claiming', () => {
    expect(detectScript('broken streetlight')).toMatchObject({ script: 'latin', candidates: ['en'], mixed: false });
    const hi = detectScript(VOCAB.hi.road_damage.join(' '));
    expect(hi.script).toBe('devanagari');
    expect(hi.candidates).toEqual(['hi', 'mr', 'ne']);
    expect(detectScript(VOCAB.ta.water_supply[0]).script).toBe('tamil');
    expect(detectScript('12345 !!!')).toMatchObject({ script: 'unknown', letters: 0 });
  });
  it('flags mixed-script text', () => {
    const d = detectScript(`water ${VOCAB.hi.water_supply[0]} ${VOCAB.hi.water_supply[1]} pipe`);
    expect(d.mixed).toBe(true);
  });
  it('redacts contact details and identifiers in any digit script', () => {
    const r = redactText('call 98765 43210 or mail someone@example.org see https://example.org/x ref AB-12345678 @handle_1 \u096f\u096e\u096d\u096c\u096b\u096a\u0969\u0968\u0967\u0966');
    expect(r.text).not.toMatch(/\d{6}/);
    expect(r.text).not.toContain('@example');
    expect(r.text).not.toContain('https');
    expect(r.counts).toMatchObject({ email: 1, url: 1, handle: 1 });
    expect(r.counts.long_number).toBeGreaterThanOrEqual(2);
    expect(r.redactedAny).toBe(true);
    expect(redactText('plain pothole text').redactedAny).toBe(false);
  });
  it('extracts bounded character n-grams', () => {
    const f = extractFeatures('road');
    expect(f.has(' r')).toBe(true);
    expect(f.has('road')).toBe(true);
    expect(f.has('oad ')).toBe(true);
  });
});

describe('training, calibration and privacy of the model', () => {
  it('trains deterministically and stores counts, not text', () => {
    const again = trainNaiveBayes(TRAIN, { version: 'toy-nb-1' });
    expect(JSON.stringify(again)).toBe(JSON.stringify(base));
    const blob = JSON.stringify(base);
    expect(blob).not.toContain('please fix since');
    expect(base.trainedScripts).toMatchObject({ latin: 240, devanagari: 240, tamil: 240 });
    expect(base.droppedRareFeatures).toBeGreaterThanOrEqual(0);
  });
  it('redacts training text and records only redaction counts', () => {
    const m = trainNaiveBayes([...TRAIN, { text: 'pothole call 9876543210 now', category: 'road_damage' }], { version: 'toy-nb-2' });
    expect(m.redactionCounts.long_number).toBe(1);
    expect(JSON.stringify(m)).not.toContain('9876543210');
  });
  it('drops rare n-grams so unique strings are not memorised', () => {
    const m = trainNaiveBayes([...TRAIN, { text: 'zzqxunique', category: 'other' }], { version: 'toy-nb-3' });
    expect(m.features.zzqx).toBeUndefined();
  });
  it('rejects bad training input', () => {
    expect(() => trainNaiveBayes([], { version: 'v' })).toThrow(/non-empty/);
    expect(() => trainNaiveBayes(TRAIN, {})).toThrow(/version/);
    expect(() => trainNaiveBayes([{ text: 'x', category: 'nope' }], { version: 'v' })).toThrow(/unknown category/);
  });
  it('classifies the toy test set well in every toy language (code-path check only)', () => {
    for (const lang of ['en', 'hi', 'ta']) {
      const rows = TEST.filter((s) => s.language === lang);
      const hit = rows.filter((s) => predictProbabilities(model, s.text).category === s.category).length;
      expect(hit / rows.length).toBeGreaterThan(0.9);
    }
  });
  it('produces probabilities that sum to one', () => {
    const p = predictProbabilities(model, 'pothole road crater');
    expect(Object.values(p.probs).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(p.category).toBe('road_damage');
    expect(Object.keys(predictScores(model, 'x'))).toEqual(CATEGORIES);
  });
  it('temperature scaling does not worsen calibration on held-out toy data', () => {
    const before = expectedCalibrationError(base, TEST);
    const after = expectedCalibrationError(model, TEST);
    expect(after).toBeLessThanOrEqual(before + 1e-9);
    expect([0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6]).toContain(model.temperature);
    expect(model.calibration.method).toBe('temperature_scaling');
  });
  it('needs enough validation data', () => {
    expect(() => fitTemperature(base, VALID.slice(0, 3))).toThrow(/at least 10/);
  });
  it('explains with the strongest supporting n-grams', () => {
    const p = predictProbabilities(model, 'pothole crater road');
    const e = explainPrediction(model, 'pothole crater road', p.category, p.runnerUp);
    expect(e.length).toBeGreaterThan(0);
    expect(e.length).toBeLessThanOrEqual(5);
    expect(e[0].weight).toBeGreaterThan(0);
  });
});

describe('deterministic rules', () => {
  it('detects emergency keywords in English and Hindi', () => {
    expect(applyRules('there is a gas leak near the school').emergencyHits).toEqual(['gas leak']);
    expect(applyRules('\u0906\u0917 \u0932\u0917\u0940 \u0939\u0948').emergencyHits).toEqual(['\u0906\u0917']);
    expect(applyRules('nothing urgent here').emergencyHits).toEqual([]);
  });
  it('detects statutory categories', () => {
    expect(applyRules('official asked for a bribe').statutoryCategories).toEqual(['corruption_report']);
    expect(applyRules('this is an RTI request').statutoryCategories).toEqual(['information_request']);
    expect(applyRules('a stranger tried to harass me').statutoryCategories).toEqual(['harassment_or_safety']);
  });
});

describe('triage', () => {
  const t = (text, over = {}) => triageComplaint({ complaintId: 'c-1', text, wardId: 'ward-1', ...over }, { model, jurisdiction: JURISDICTION });
  it('routes a confident suggestion to the ward department for confirmation, never closing', () => {
    const r = t('pothole road crater near the road fix please');
    expect(r.suggestion).toMatchObject({ category: 'road_damage', suggestedOnly: true, calibrated: true, department: 'dept.roads_ward1' });
    expect(r.queue).toBe('dept.roads_ward1.intake');
    expect(r.closureAllowed).toBe(false);
    expect(r.versions).toMatchObject({ model: 'toy-nb-1', rules: RULES_VERSION });
    expect(r.explanation.length).toBeGreaterThan(0);
  });
  it('sends emergency keywords to the emergency queue whatever the model says', () => {
    const r = t('pothole road crater and a gas leak near the road');
    expect(r.queue).toBe('human.emergency_review');
    expect(r.priority).toBe(0);
    expect(r.reasons).toContain('emergency_keyword');
  });
  it('sends statutory complaints to human review', () => {
    const r = t('water tap pipe supply but an official demanded a bribe');
    expect(r.queue).toBe('human.statutory_review');
    expect(r.rules.statutoryCategories).toEqual(['corruption_report']);
  });
  it('sends unknown or missing wards to jurisdiction review', () => {
    expect(t('pothole road crater', { wardId: 'ward-99' }).queue).toBe('human.jurisdiction_review');
    expect(t('pothole road crater', { wardId: undefined }).reasons).toContain('ward_missing');
  });
  it('uses default departments for a ward without overrides', () => {
    expect(t('pothole road crater near road', { wardId: 'ward-2' }).queue).toBe('dept.roads.intake');
  });
  it('sends low and medium confidence to humans', () => {
    const lowModel = { ...model, temperature: 50 };
    const r = triageComplaint({ complaintId: 'c-2', text: 'pothole road crater', wardId: 'ward-1' }, { model: lowModel, jurisdiction: JURISDICTION });
    expect(r.queue.startsWith('human.')).toBe(true);
    expect(['low_confidence', 'medium_confidence', 'small_margin_between_categories']).toContain(r.reasons.find((x) => /confidence|margin/.test(x)));
  });
  it('sends unsupported scripts and unreadable text to the language queue', () => {
    const r = t(`${VOCAB.hi.road_damage[0]}`.replace(/./g, '\u0e01'));
    expect(r.queue).toBe('human.language_review');
    expect(r.flags).toContain('unrecognised_script');
    const bn = t('\u0995\u09be\u099c \u09b0\u09be\u09b8\u09cd\u09a4\u09be');
    expect(bn.queue).toBe('human.language_review');
    expect(bn.flags).toContain('script_not_covered_by_model');
    const digits = t('12345 67890 !!!');
    expect(digits.queue).toBe('human.language_review');
    expect(digits.flags).toContain('no_readable_text');
  });
  it('handles Hindi and Tamil toy complaints through the same path', () => {
    expect(t(VOCAB.hi.water_supply.join(' ')).suggestion.category).toBe('water_supply');
    expect(t(VOCAB.ta.street_lighting.join(' ')).suggestion.category).toBe('street_lighting');
    expect(t(VOCAB.hi.water_supply.join(' ')).language.note).toBe('language_inferred_from_script_only');
  });
  it('falls back to a human queue when the model is missing or throws', () => {
    const none = triageComplaint({ complaintId: 'c-3', text: 'pothole road', wardId: 'ward-1' }, { jurisdiction: JURISDICTION });
    expect(none.queue).toBe('human.language_review');
    const broken = triageComplaint({ complaintId: 'c-4', text: 'pothole road', wardId: 'ward-1' }, { model, jurisdiction: JURISDICTION, classify: () => { throw new Error('down'); } });
    expect(broken.flags).toContain('model_unavailable');
    expect(broken.queue).toBe('human.general_triage');
    const junk = triageComplaint({ complaintId: 'c-5', text: 'pothole road', wardId: 'ward-1' }, { model, jurisdiction: JURISDICTION, classify: () => ({ category: 'made_up', confidence: 1 }) });
    expect(junk.flags).toContain('model_unavailable');
  });
  it('accepts a replacement classifier with the same shape', () => {
    const r = triageComplaint({ complaintId: 'c-6', text: 'pothole road', wardId: 'ward-1' }, { model, jurisdiction: JURISDICTION, classify: () => ({ category: 'water_supply', confidence: 0.95, margin: 0.9 }) });
    expect(r.suggestion.category).toBe('water_supply');
    expect(r.explanation).toEqual([]);
  });
  it('keeps contact details out of the result except in redacted training candidate text', () => {
    const r = t('pothole road crater call 9876543210 or a@b.org');
    const blob = JSON.stringify(r);
    expect(blob).not.toContain('9876543210');
    expect(blob).not.toContain('a@b.org');
    expect(r.redaction.counts).toMatchObject({ email: 1 });
    expect(r.trainingCandidate.usableOnlyAfterHumanLabel).toBe(true);
  });
  it('rejects malformed input', () => {
    expect(() => triageComplaint({ complaintId: '../x', text: 'a' }, { model })).toThrow(/complaintId/);
    expect(() => triageComplaint({ complaintId: 'c', text: '   ' }, { model })).toThrow(/non-empty/);
    expect(() => triageComplaint(null, { model })).toThrow(ComplaintTriageError);
    expect(() => triageComplaint({ complaintId: 'c', text: 'a'.repeat(20001) }, { model })).toThrow(/20000/);
  });
  it('is deterministic', () => {
    expect(JSON.stringify(t('pothole road crater'))).toBe(JSON.stringify(t('pothole road crater')));
  });
});

describe('closure needs a human', () => {
  const emergency = triageComplaint({ complaintId: 'c-9', text: 'fire near the pole', wardId: 'ward-1' }, { model, jurisdiction: JURISDICTION });
  it('requires a human officer, a reason, and a supervisor for emergencies', () => {
    expect(() => requestClosure(emergency, { type: 'system', id: 'bot', role: 'triage_officer' }, 'auto closing it now')).toThrow(/human/);
    expect(() => requestClosure(emergency, { type: 'human', id: 'x', role: 'citizen' }, 'a long enough reason')).toThrow(/cannot decide/);
    expect(() => requestClosure(emergency, officer, 'short')).toThrow(/reason/);
    expect(() => requestClosure(emergency, officer, 'resolved on site, verified')).toThrow(/supervisor/);
    expect(requestClosure(emergency, supervisor, 'resolved on site, verified')).toMatchObject({ status: 'closed_by_human', by: 'sup-1' });
  });
});

describe('feedback loop', () => {
  it('stores only human corrections with redacted text and reports override rate', () => {
    const audit = createAuditLog();
    const store = createFeedbackStore({ audit, now: NOW });
    expect(store.record(officer, { complaintId: 'c-1', suggestedCategory: 'road_damage', finalCategory: 'drainage_flooding', redactedText: 'drain overflow call 9876543210' })).toEqual({ overridden: true });
    store.record(officer, { complaintId: 'c-2', suggestedCategory: 'water_supply', finalCategory: 'water_supply', redactedText: 'water tap' });
    expect(store.stats()).toEqual({ total: 2, overridden: 1, overrideRate: 0.5 });
    const samples = store.trainingSamples();
    expect(samples).toHaveLength(2);
    expect(JSON.stringify(samples)).not.toContain('9876543210');
    expect(audit.all().map((e) => e.type)).toEqual(['feedback.recorded', 'feedback.recorded']);
    expect(audit.verify().ok).toBe(true);
  });
  it('rejects non-humans, unknown categories, empty text and duplicates', () => {
    const store = createFeedbackStore({ now: NOW });
    const ok = { complaintId: 'c-1', suggestedCategory: null, finalCategory: 'other', redactedText: 'tree' };
    expect(() => store.record({ type: 'system', id: 'bot', role: 'triage_officer' }, ok)).toThrow(/human/);
    expect(() => store.record(officer, { ...ok, finalCategory: 'nope' })).toThrow(/unknown category/);
    expect(() => store.record(officer, { ...ok, redactedText: ' ' })).toThrow(/redacted text/);
    store.record(officer, ok);
    expect(() => store.record(officer, ok)).toThrow(/already recorded/);
    expect(createFeedbackStore({ now: NOW }).stats().overrideRate).toBeNull();
  });
  it('can retrain from feedback', () => {
    const store = createFeedbackStore({ now: NOW });
    CATEGORIES.forEach((c, i) => store.record(officer, { complaintId: `c-${i}`, suggestedCategory: null, finalCategory: c, redactedText: `${VOCAB.en[c][0]} ${VOCAB.en[c][1]} ${VOCAB.en[c][0]}` }));
    const m = trainNaiveBayes([...TRAIN, ...store.trainingSamples()], { version: 'toy-nb-fb' });
    expect(m.totalDocs).toBe(TRAIN.length + 6);
  });
});

describe('drift monitoring', () => {
  const win = (over = {}) => ({ n: 200, categories: { road_damage: 60, water_supply: 50, other: 90 }, scripts: { latin: 150, devanagari: 50 }, meanConfidence: 0.8, overrideRate: 0.1, ...over });
  it('computes PSI of zero for identical tables and positive for shifts', () => {
    expect(populationStabilityIndex({ a: 5, b: 5 }, { a: 5, b: 5 })).toBe(0);
    expect(populationStabilityIndex({ a: 9, b: 1 }, { a: 1, b: 9 })).toBeGreaterThan(1);
    expect(populationStabilityIndex({}, { a: 1 })).toBeNull();
  });
  it('reports stable, watch and alert states', () => {
    expect(driftReport(win(), win()).status).toBe('stable');
    expect(driftReport(win(), win({ categories: { road_damage: 100, water_supply: 35, other: 65 } })).status).toBe('watch');
    const a = driftReport(win(), win({ categories: { road_damage: 190, water_supply: 5, other: 5 }, meanConfidence: 0.6, overrideRate: 0.4 }));
    expect(a.status).toBe('alert');
    expect(a.alerts).toEqual(expect.arrayContaining(['category_mix_shifted', 'confidence_shifted', 'human_override_rate_high']));
    expect(a.action).toBe('review_samples_and_consider_retraining');
  });
  it('flags a language-mix shift and refuses small windows', () => {
    expect(driftReport(win(), win({ scripts: { latin: 20, devanagari: 180 } })).alerts).toContain('language_mix_shifted');
    expect(driftReport(win(), win({ n: 10 })).status).toBe('insufficient_data');
    expect(driftReport(null, win()).status).toBe('insufficient_data');
  });
});

describe('language evaluation', () => {
  function toySamples() {
    return TEST.map((s) => ({ truth: s.category, predicted: predictProbabilities(model, s.text).category, subgroup: s.language, quality: 'ok' }));
  }
  it('reports per-language metrics and passes the coverage gate on toy data', () => {
    const r = evaluatePredictions(toySamples(), { classes: CATEGORIES });
    expect(Object.keys(r.bySubgroup)).toEqual(['en', 'hi', 'ta']);
    expect(checkLanguageCoverage(r, ['en', 'hi', 'ta'])).toEqual({ pass: true, problems: [] });
  });
  it('fails closed when a required language is missing or thin', () => {
    const r = evaluatePredictions(toySamples().filter((s) => s.subgroup !== 'ta'), { classes: CATEGORIES });
    expect(checkLanguageCoverage(r, ['en', 'ta', 'bn']).problems).toEqual(['ta:no_samples', 'bn:no_samples']);
    const thin = evaluatePredictions(toySamples().filter((s) => s.subgroup === 'en').concat(toySamples().filter((s) => s.subgroup === 'hi').slice(0, 4)), { classes: CATEGORIES });
    expect(checkLanguageCoverage(thin, ['hi']).problems).toEqual(['hi:insufficient_support']);
  });
  it('flags a weak language', () => {
    const s = toySamples().map((x) => (x.subgroup === 'hi' ? { ...x, predicted: 'other' } : x));
    expect(checkLanguageCoverage(evaluatePredictions(s, { classes: CATEGORIES }), ['hi']).pass).toBe(false);
  });
});

describe('review queue wiring', () => {
  it('lets a complainant appeal a human decision and a second officer resolve it', () => {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: NOW, roles: REVIEW_ROLES });
    queue.enqueue({ subjectId: 'c-1', requiredRole: 'triage_officer', summary: { queue: 'human.review_suggested' } });
    queue.decide('c-1', officer, 'correct', 'category should be drainage', { category: 'drainage_flooding' });
    queue.appeal('c-1', 'complainant-ref', 'my complaint was misfiled');
    expect(() => queue.resolveAppeal('c-1', officer, 'overturn')).toThrow(/different person/);
    queue.resolveAppeal('c-1', supervisor, 'uphold');
    expect(queue.get('c-1').appeal.status).toBe('upheld');
    expect(audit.verify().ok).toBe(true);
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
    expect(() => evaluatePredictions('x')).toThrow(ComplaintTriageError);
  });
});
