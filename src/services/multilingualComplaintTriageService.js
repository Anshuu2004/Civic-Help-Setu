/**
 * Multilingual civic complaint triage with calibrated suggestions (#2732).
 *
 * A pure, dependency-free core that suggests a category, urgency queue and
 * department for a complaint, keeps deterministic rules separate from the learned
 * model, and sends anything uncertain, urgent, statutory, out of jurisdiction or in
 * an unsupported language to a human queue. It has no storage, network or UI of its
 * own. The complaint workflow in src/services/complaintTriageWorkflowService.js (#2752)
 * connects it to the app. The existing grievance routing services are not changed.
 *
 * Layers (kept separate on purpose):
 *   1. Text handling       normalizeText, detectScript, redactText
 *   2. Learned model       trainNaiveBayes, predictScores, fitTemperature,
 *                          expectedCalibrationError (character n-gram Naive Bayes,
 *                          trained only on redacted text, replaceable behind `classify`)
 *   3. Deterministic rules emergency keywords, statutory categories, ward jurisdiction
 *   4. Triage              triageComplaint (dispositions, explanations, versions)
 *   5. Feedback loop       createFeedbackStore
 *   6. Drift monitoring    driftReport (PSI on categories and languages, confidence shift)
 *   7. Review queue, audit, evaluation   shared helpers below
 *
 * Rules enforced in code:
 *   - The model never closes a complaint. `closureAllowed` is always false; closing
 *     needs a human decision through the review queue.
 *   - Emergency keywords, statutory categories, unknown wards and unsupported
 *     languages always go to a human queue, whatever the model says.
 *   - Confidence is calibrated (temperature scaling fitted on a validation set), and
 *     low or medium confidence goes to a human queue.
 *   - Training data and feedback are redacted before use, rare n-grams are dropped
 *     from the model, and no raw complaint text is stored in results or audit events.
 *
 * All keyword lists, thresholds, departments and categories are PLACEHOLDERS for
 * tests and need review by native speakers and the responsible departments. This
 * file contains only ASCII; non-Latin text is written as escapes.
 */

export const MODEL_FAMILY = 'char-ngram-naive-bayes';
export const RULES_VERSION = 'complaint-triage-rules-1.0.0';
export const SCHEMA_VERSION = 1;

export const CATEGORIES = Object.freeze(['road_damage', 'water_supply', 'sanitation_waste', 'street_lighting', 'drainage_flooding', 'other']);

/** Placeholder department per category. A deployment supplies its own table per ward. */
export const DEFAULT_DEPARTMENTS = Object.freeze({
  road_damage: 'dept.roads',
  water_supply: 'dept.water',
  sanitation_waste: 'dept.sanitation',
  street_lighting: 'dept.electrical',
  drainage_flooding: 'dept.drainage',
  other: 'dept.general',
});

/** Categories with legal handling duties. Placeholder names; a legal team defines the real list. */
export const STATUTORY_CATEGORIES = Object.freeze(['information_request', 'harassment_or_safety', 'corruption_report']);

export const SCRIPTS = Object.freeze({
  latin: { ranges: [[0x41, 0x5a], [0x61, 0x7a], [0xc0, 0x24f]], languages: ['en'] },
  devanagari: { ranges: [[0x900, 0x97f]], languages: ['hi', 'mr', 'ne'] },
  bengali: { ranges: [[0x980, 0x9ff]], languages: ['bn', 'as'] },
  gurmukhi: { ranges: [[0xa00, 0xa7f]], languages: ['pa'] },
  gujarati: { ranges: [[0xa80, 0xaff]], languages: ['gu'] },
  odia: { ranges: [[0xb00, 0xb7f]], languages: ['or'] },
  tamil: { ranges: [[0xb80, 0xbff]], languages: ['ta'] },
  telugu: { ranges: [[0xc00, 0xc7f]], languages: ['te'] },
  kannada: { ranges: [[0xc80, 0xcff]], languages: ['kn'] },
  malayalam: { ranges: [[0xd00, 0xd7f]], languages: ['ml'] },
  arabic: { ranges: [[0x600, 0x6ff]], languages: ['ur'] },
});

/**
 * Emergency keyword stems (placeholder, needs native-speaker review). Non-Latin stems
 * are escapes: \u0906\u0917 is a Hindi word for fire, \u0917\u0948\u0938 is gas,
 * \u092c\u093e\u0922 is the stem of flood.
 */
export const EMERGENCY_KEYWORDS = Object.freeze([
  'fire', 'gas leak', 'live wire', 'electrocut', 'drowning', 'building collapse', 'collapsed', 'explosion', 'flood water entering',
  '\u0906\u0917', '\u0917\u0948\u0938 \u0932\u0940\u0915', '\u092c\u093e\u0922',
]);

/** Keyword stems for statutory categories (placeholder, English only, needs legal review). */
export const STATUTORY_KEYWORDS = Object.freeze({
  information_request: ['right to information', ' rti '],
  harassment_or_safety: ['harass', 'molest', 'stalk', 'threaten'],
  corruption_report: ['bribe', 'corruption', 'kickback'],
});

export const DEFAULT_POLICY = Object.freeze({
  maxTextLength: 2000,
  ngramMin: 2,
  ngramMax: 4,
  minFeatureCount: 2,
  alpha: 0.5,
  highConfidence: 0.85,
  lowConfidence: 0.5,
  minMargin: 0.15,
  temperatureGrid: Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6]),
  explanationFeatures: 5,
  psi: Object.freeze({ watch: 0.1, alert: 0.25 }),
  confidenceShiftAlert: 0.1,
  overrideRateAlert: 0.3,
  minDriftSamples: 50,
});


/* ------------------------------------------------------------------ shared helpers */

export class ComplaintTriageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ComplaintTriageError';
    this.code = code;
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

function fail(code, message) {
  throw new ComplaintTriageError(code, message);
}

function isFiniteNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid_time', `${field} must be a valid time`);
  return ms;
}

function checkId(value, field) {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail('invalid_id', `${field} must match ${ID_RE}`);
  return value;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

/** Non-cryptographic 53-bit hash (cyrb53). Tamper-evidence for tests; use a real signature in production. */
export function stableHash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/* ------------------------------------------------------------------ audit log */

const PII_KEY_RE = /(name|email|phone|mobile|address|aadhaar|image|photo|face|plate|token|password|secret|gps|lat|lng|lon|text|body|crop)/i;

/** Hash-chained append-only audit log. Detail keys that look personal are dropped. */
export function createAuditLog(options = {}) {
  const events = [];
  const sign = options.sign || ((s) => stableHash(s));
  function sanitize(detail) {
    const clean = {};
    for (const [k, v] of Object.entries(detail || {})) {
      if (PII_KEY_RE.test(k)) continue;
      if (typeof v === 'string') clean[k] = v.slice(0, 200);
      else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
    }
    return clean;
  }
  return {
    append(type, actorId, subjectId, detail, at) {
      if (typeof type !== 'string' || !/^[a-z_.]{3,48}$/.test(type)) fail('invalid_event', 'event type must be snake_case');
      const prevHash = events.length ? events[events.length - 1].hash : 'genesis';
      const body = {
        seq: events.length + 1,
        at: iso(toMs(at, 'at')),
        type,
        actorId: String(actorId).slice(0, 64),
        subjectId: String(subjectId).slice(0, 64),
        detail: sanitize(detail),
        prevHash,
      };
      const event = { ...body, hash: sign(JSON.stringify(body)) };
      events.push(event);
      return event;
    },
    all: () => events.map((e) => ({ ...e })),
    /** Recompute the chain; returns the first broken sequence number or null. */
    verify() {
      let prev = 'genesis';
      for (const e of events) {
        const { hash, ...body } = e;
        if (body.prevHash !== prev || sign(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: e.seq };
        prev = hash;
      }
      return { ok: true, brokenAt: null };
    },
  };
}

/* ------------------------------------------------------------------ review queue */

function assertHuman(actor, allowedRoles) {
  if (!actor || actor.type !== 'human' || typeof actor.id !== 'string' || !ID_RE.test(actor.id)) fail('human_required', 'a human actor is required');
  if (!allowedRoles.includes(actor.role)) fail('forbidden', `role ${actor.role} cannot decide this item`);
}

/**
 * Human review queue. `roles` maps a required role to the roles allowed to decide
 * (for example `{ reviewer: ['reviewer', 'supervisor'] }`). Only `type: 'human'`
 * actors can decide; a system or model actor never can. Decisions need a written
 * reason. A decided item can be appealed and the appeal must be resolved by a
 * different person.
 */
export function createReviewQueue({ audit, now, roles }) {
  const items = new Map();
  const clock = () => toMs(typeof now === 'function' ? now() : now, 'now');
  return {
    enqueue({ subjectId, requiredRole, summary }) {
      checkId(subjectId, 'subjectId');
      if (!roles[requiredRole]) fail('invalid_role', 'unknown required role');
      if (items.has(subjectId)) fail('duplicate', 'subject already queued');
      const item = { subjectId, requiredRole, summary: summary || {}, status: 'pending', decision: null, correction: null, appeal: null };
      items.set(subjectId, item);
      audit.append('review.enqueued', 'system', subjectId, { requiredRole, ...(summary || {}) }, clock());
      return { ...item };
    },
    list: (status) => [...items.values()].filter((i) => !status || i.status === status).map((i) => ({ ...i })),
    get: (subjectId) => (items.has(subjectId) ? { ...items.get(subjectId) } : null),
    decide(subjectId, actor, decision, note, correction) {
      const item = items.get(subjectId);
      if (!item) fail('not_found', 'no such item');
      if (item.status !== 'pending') fail('not_pending', `item is ${item.status}`);
      assertHuman(actor, roles[item.requiredRole]);
      if (!['approve', 'reject', 'correct'].includes(decision)) fail('invalid_decision', 'decision must be approve, reject or correct');
      if (typeof note !== 'string' || note.trim().length < 5) fail('note_required', 'a reason of at least 5 characters is required');
      if (decision === 'correct') {
        if (!correction || typeof correction !== 'object') fail('correction_required', 'a correction object is required');
        item.correction = { ...correction };
      }
      item.status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'corrected';
      item.decision = { by: actor.id, role: actor.role, decision, at: iso(clock()) };
      audit.append(`review.${item.status}`, actor.id, subjectId, { role: actor.role, noteLength: note.length }, clock());
      return { ...item };
    },
    /** Anyone affected may appeal. The appeal text is stored as a length only. */
    appeal(subjectId, appellantRef, reasonText) {
      const item = items.get(subjectId);
      if (!item || item.status === 'pending') fail('not_appealable', 'only decided items can be appealed');
      if (item.appeal) fail('already_appealed', 'an appeal already exists');
      if (typeof reasonText !== 'string' || reasonText.trim().length < 5) fail('note_required', 'appeal reason is required');
      item.appeal = { status: 'open', at: iso(clock()) };
      audit.append('review.appealed', String(appellantRef), subjectId, { reasonLength: reasonText.length }, clock());
      return { ...item };
    },
    resolveAppeal(subjectId, actor, outcome) {
      const item = items.get(subjectId);
      if (!item || !item.appeal || item.appeal.status !== 'open') fail('no_open_appeal', 'no open appeal');
      assertHuman(actor, roles[item.requiredRole]);
      if (actor.id === item.decision.by) fail('four_eyes', 'appeal must be resolved by a different person');
      if (!['uphold', 'overturn'].includes(outcome)) fail('invalid_decision', 'outcome must be uphold or overturn');
      item.appeal = { status: outcome === 'uphold' ? 'upheld' : 'overturned', by: actor.id, at: iso(clock()) };
      if (outcome === 'overturn') item.status = item.status === 'approved' ? 'rejected' : 'approved';
      audit.append('review.appeal_resolved', actor.id, subjectId, { outcome }, clock());
      return { ...item };
    },
  };
}

/* ------------------------------------------------------------------ evaluation */

function ratio(a, b) {
  return b === 0 ? null : a / b;
}

function classMetrics(rows, cls) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const r of rows) {
    if (r.predicted === cls && r.truth === cls) tp += 1;
    else if (r.predicted === cls) fp += 1;
    else if (r.truth === cls) fn += 1;
  }
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const f1 = precision === null || recall === null || precision + recall === 0 ? null : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1, tp, fp, fn, support: tp + fn };
}

function sliceMetrics(rows, classes, minSupport) {
  const out = { n: rows.length, abstained: rows.filter((r) => r.predicted === null).length, perClass: {} };
  for (const c of classes) out.perClass[c] = classMetrics(rows, c);
  const answered = rows.filter((r) => r.predicted !== null);
  out.accuracyOnAnswered = ratio(answered.filter((r) => r.predicted === r.truth).length, answered.length);
  out.coverage = ratio(answered.length, rows.length);
  if (rows.length < minSupport) {
    out.insufficientSupport = true;
    out.accuracyOnAnswered = null;
    for (const c of classes) Object.assign(out.perClass[c], { precision: null, recall: null, f1: null });
  }
  return out;
}

/**
 * Evaluate predictions against labels. Each sample is
 * `{ truth, predicted, subgroup, quality }`; `predicted: null` means the system
 * abstained and sent the case to a human. Reports precision and recall per class,
 * per subgroup and for the low-quality slice. Slices below `minSupport` get no
 * numbers. The result describes only the samples given.
 */
export function evaluatePredictions(samples, { classes, minSupport = 10 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  const labels = classes || [...new Set(samples.map((s) => s.truth))].sort();
  const rows = samples.map((s) => ({
    truth: s.truth,
    predicted: s.predicted === undefined ? null : s.predicted,
    subgroup: s.subgroup || 'unspecified',
    quality: s.quality === 'low' ? 'low' : 'ok',
  }));
  const bySubgroup = {};
  for (const g of [...new Set(rows.map((r) => r.subgroup))].sort()) bySubgroup[g] = sliceMetrics(rows.filter((r) => r.subgroup === g), labels, minSupport);
  return {
    classes: labels,
    overall: sliceMetrics(rows, labels, minSupport),
    bySubgroup,
    lowQuality: sliceMetrics(rows.filter((r) => r.quality === 'low'), labels, minSupport),
    goodQuality: sliceMetrics(rows.filter((r) => r.quality === 'ok'), labels, minSupport),
    minSupport,
    note: 'Metrics describe only the supplied samples. They are not a claim about real-world performance.',
  };
}


function policyOf(overrides) {
  return overrides ? { ...DEFAULT_POLICY, ...overrides, psi: { ...DEFAULT_POLICY.psi, ...(overrides.psi || {}) } } : DEFAULT_POLICY;
}

/* ------------------------------------------------------------ 1. text */

/** Indic and Arabic-Indic digits to ASCII so number patterns work in every script. */
function asciiDigits(text) {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    const zeros = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
    const z = zeros.find((s) => c >= s && c <= s + 9);
    out += z === undefined ? ch : String(c - z);
  }
  return out;
}

export function normalizeText(text, policy = DEFAULT_POLICY) {
  if (typeof text !== 'string') fail('invalid_text', 'text must be a string');
  return asciiDigits(text.normalize('NFKC')).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, policy.maxTextLength);
}

/**
 * Detect the dominant script by counting letters. Language is only inferred from the
 * script (for example Devanagari could be Hindi, Marathi or Nepali), so the result
 * lists `candidates` and never claims a single language where the script is shared.
 */
export function detectScript(text) {
  const counts = {};
  let letters = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    for (const [name, def] of Object.entries(SCRIPTS)) {
      if (def.ranges.some(([a, b]) => c >= a && c <= b)) {
        counts[name] = (counts[name] || 0) + 1;
        letters += 1;
        break;
      }
    }
  }
  if (letters === 0) return { script: 'unknown', candidates: [], share: 0, mixed: false, letters: 0 };
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const [script, n] = ranked[0];
  const share = Math.round((n / letters) * 1000) / 1000;
  return { script, candidates: [...SCRIPTS[script].languages], share, mixed: ranked.length > 1 && share < 0.9, letters };
}

const REDACTIONS = [
  ['email', /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[email]'],
  ['url', /(?:https?:\/\/|www\.)\S+/gi, '[url]'],
  ['long_number', /(?<![a-z])(?:\+?\d[\s-]?){10,16}(?!\d)/gi, '[number]'],
  ['handle', /(?<![a-z0-9])@[a-z0-9_]{3,}/gi, '[handle]'],
  ['id_like', /\b[a-z]{2,5}[- ]?\d{6,}\b/gi, '[id]'],
];

/** Replace redaction tokens so they do not count as language text. */
export function stripRedactionTokens(text) {
  return text.replace(/\[(?:email|url|number|handle|id)\]/g, ' ');
}

/** Remove contact details and identifiers. Returns redacted text and counts by kind. */
export function redactText(text, policy = DEFAULT_POLICY) {
  let out = asciiDigits(String(text).normalize('NFKC')).slice(0, policy.maxTextLength);
  const counts = {};
  for (const [kind, re, token] of REDACTIONS) {
    out = out.replace(re, () => {
      counts[kind] = (counts[kind] || 0) + 1;
      return token;
    });
  }
  return { text: out, counts, redactedAny: Object.keys(counts).length > 0 };
}

/* ------------------------------------------------------------ 2. model */

/** Character n-grams over padded words, counted. */
export function extractFeatures(text, policy = DEFAULT_POLICY) {
  const feats = new Map();
  for (const word of normalizeText(text, policy).split(' ')) {
    if (!word) continue;
    const padded = ` ${word} `;
    for (let n = policy.ngramMin; n <= policy.ngramMax; n += 1) {
      for (let i = 0; i + n <= padded.length; i += 1) {
        const g = padded.slice(i, i + n);
        feats.set(g, (feats.get(g) || 0) + 1);
      }
    }
  }
  return feats;
}

/**
 * Train a multinomial Naive Bayes on labelled samples `{ text, category, language }`.
 * Text is redacted first. N-grams seen fewer than `minFeatureCount` times in total
 * are dropped so the model cannot memorise rare strings. The model holds counts
 * only, never the training text.
 */
export function trainNaiveBayes(samples, { version, categories = CATEGORIES, policy: overrides } = {}) {
  const policy = policyOf(overrides);
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  if (typeof version !== 'string' || !/^[A-Za-z0-9._-]{1,48}$/.test(version)) fail('invalid_version', 'model version is required');
  const cats = [...categories];
  const docCount = Object.fromEntries(cats.map((c) => [c, 0]));
  const featCount = Object.fromEntries(cats.map((c) => [c, new Map()]));
  const totals = new Map();
  const languages = {};
  const redaction = {};
  for (const s of samples) {
    if (!s || !cats.includes(s.category)) fail('invalid_samples', `unknown category ${s && s.category}`);
    const red = redactText(s.text, policy);
    for (const [k, v] of Object.entries(red.counts)) redaction[k] = (redaction[k] || 0) + v;
    docCount[s.category] += 1;
    const lang = detectScript(stripRedactionTokens(red.text)).script;
    languages[lang] = (languages[lang] || 0) + 1;
    for (const [g, n] of extractFeatures(red.text, policy)) {
      featCount[s.category].set(g, (featCount[s.category].get(g) || 0) + n);
      totals.set(g, (totals.get(g) || 0) + n);
    }
  }
  const keep = new Set([...totals].filter(([, n]) => n >= policy.minFeatureCount).map(([g]) => g));
  const features = {};
  const catTotals = {};
  for (const c of cats) {
    let t = 0;
    for (const [g, n] of featCount[c]) {
      if (!keep.has(g)) continue;
      (features[g] = features[g] || {})[c] = n;
      t += n;
    }
    catTotals[c] = t;
  }
  return {
    family: MODEL_FAMILY,
    version,
    categories: cats,
    docCount,
    totalDocs: samples.length,
    catTotals,
    vocabSize: keep.size,
    features,
    alpha: policy.alpha,
    temperature: 1,
    trainedScripts: languages,
    redactionCounts: redaction,
    droppedRareFeatures: totals.size - keep.size,
    ngram: [policy.ngramMin, policy.ngramMax],
  };
}

/** Raw log scores per category. */
export function predictScores(model, text, policy = DEFAULT_POLICY) {
  const feats = extractFeatures(redactText(text, policy).text, policy);
  const scores = {};
  for (const c of model.categories) {
    let s = Math.log((model.docCount[c] + 1) / (model.totalDocs + model.categories.length));
    const denom = model.catTotals[c] + model.alpha * model.vocabSize;
    for (const [g, n] of feats) {
      const row = model.features[g];
      if (!row) continue;
      s += n * Math.log(((row[c] || 0) + model.alpha) / denom);
    }
    scores[c] = s;
  }
  return scores;
}

function softmax(scores, temperature) {
  const keys = Object.keys(scores);
  const max = Math.max(...keys.map((k) => scores[k]));
  const exps = keys.map((k) => Math.exp((scores[k] - max) / temperature));
  const sum = exps.reduce((a, b) => a + b, 0);
  return Object.fromEntries(keys.map((k, i) => [k, exps[i] / sum]));
}

/** Calibrated class probabilities and the top two categories. */
export function predictProbabilities(model, text, policy = DEFAULT_POLICY) {
  const probs = softmax(predictScores(model, text, policy), model.temperature || 1);
  const ranked = Object.entries(probs).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { probs, category: ranked[0][0], confidence: ranked[0][1], runnerUp: ranked[1] ? ranked[1][0] : null, margin: ranked[0][1] - (ranked[1] ? ranked[1][1] : 0) };
}

/** Mean negative log likelihood of the true category under a temperature. */
function nll(model, samples, temperature, policy) {
  let total = 0;
  for (const s of samples) {
    const p = softmax(predictScores(model, s.text, policy), temperature)[s.category];
    total -= Math.log(Math.max(p, 1e-12));
  }
  return total / samples.length;
}

/**
 * Temperature scaling: choose the temperature from a grid that minimises validation
 * log loss. Returns a new model; the validation set must be separate from training.
 */
export function fitTemperature(model, validation, overrides) {
  const policy = policyOf(overrides);
  if (!Array.isArray(validation) || validation.length < 10) fail('invalid_samples', 'need at least 10 validation samples');
  let best = { t: 1, loss: Infinity };
  for (const t of policy.temperatureGrid) {
    const loss = nll(model, validation, t, policy);
    if (loss < best.loss - 1e-12) best = { t, loss };
  }
  return { ...model, temperature: best.t, calibration: { method: 'temperature_scaling', validationSamples: validation.length, validationLogLoss: Math.round(best.loss * 10000) / 10000 } };
}

/** Expected calibration error with equal-width bins over top-1 confidence. */
export function expectedCalibrationError(model, samples, { bins = 10, policy: overrides } = {}) {
  const policy = policyOf(overrides);
  const rows = Array.from({ length: bins }, () => ({ n: 0, conf: 0, hit: 0 }));
  for (const s of samples) {
    const p = predictProbabilities(model, s.text, policy);
    const b = Math.min(bins - 1, Math.floor(p.confidence * bins));
    rows[b].n += 1;
    rows[b].conf += p.confidence;
    rows[b].hit += p.category === s.category ? 1 : 0;
  }
  let ece = 0;
  for (const r of rows) if (r.n) ece += (r.n / samples.length) * Math.abs(r.hit / r.n - r.conf / r.n);
  return Math.round(ece * 10000) / 10000;
}

/** The features that pushed the top category above the runner-up, for explanation. */
export function explainPrediction(model, text, category, runnerUp, policy = DEFAULT_POLICY) {
  const feats = extractFeatures(redactText(text, policy).text, policy);
  const contrib = [];
  for (const [g, n] of feats) {
    const row = model.features[g];
    if (!row || g.trim().length < 2) continue;
    const a = Math.log(((row[category] || 0) + model.alpha) / (model.catTotals[category] + model.alpha * model.vocabSize));
    const b = runnerUp ? Math.log(((row[runnerUp] || 0) + model.alpha) / (model.catTotals[runnerUp] + model.alpha * model.vocabSize)) : 0;
    contrib.push({ feature: g.trim(), weight: Math.round(n * (a - b) * 1000) / 1000 });
  }
  return contrib.filter((c) => c.weight > 0).sort((x, y) => y.weight - x.weight || (x.feature < y.feature ? -1 : 1)).slice(0, policy.explanationFeatures);
}

/* ------------------------------------------------------------ 3. rules */

/** Deterministic checks that run before and independently of the model. */
export function applyRules(text, policy = DEFAULT_POLICY) {
  const n = ` ${normalizeText(text, policy)} `;
  const emergency = EMERGENCY_KEYWORDS.filter((k) => n.includes(k)).sort();
  const statutory = Object.entries(STATUTORY_KEYWORDS).filter(([, ks]) => ks.some((k) => n.includes(k))).map(([c]) => c).sort();
  return { emergencyHits: emergency, statutoryCategories: statutory };
}

/* ------------------------------------------------------------ 4. triage */

/**
 * Triage one complaint. Returns a suggestion and a queue, never a closure.
 * `jurisdiction` maps wardId to `{ departments?: { category: deptId } }`; a ward not
 * in the table is out of jurisdiction. `classify` is an optional replacement for the
 * built-in model with the same return shape as `predictProbabilities`.
 * `classifyScripts` (optional) lists the scripts `classify` was built for, for example
 * `['latin']`. Text in one of those scripts counts as covered even without a trained
 * model. Left out, only `model.trainedScripts` decides coverage, as before.
 */
export function triageComplaint(input, { model, jurisdiction, classify, classifyScripts, policy: overrides } = {}) {
  const policy = policyOf(overrides);
  if (!input || typeof input.complaintId !== 'string' || !ID_RE.test(input.complaintId)) fail('invalid_id', 'complaintId is required');
  if (typeof input.text !== 'string' || input.text.trim().length === 0 || input.text.length > 20000) fail('invalid_text', 'text must be a non-empty string up to 20000 characters');
  const redaction = redactText(input.text, policy);
  const lang = detectScript(stripRedactionTokens(redaction.text));
  const rules = applyRules(redaction.text, policy);
  const reasons = [];
  const flags = [];
  let queue = null;
  let priority = 3;

  if (rules.emergencyHits.length) {
    queue = 'human.emergency_review';
    priority = 0;
    reasons.push('emergency_keyword');
  }
  if (rules.statutoryCategories.length) {
    queue = queue || 'human.statutory_review';
    priority = Math.min(priority, 1);
    reasons.push('statutory_category');
  }

  let prediction = null;
  const classifyCovers = typeof classify === 'function' && Array.isArray(classifyScripts) && classifyScripts.includes(lang.script);
  const supported = classifyCovers || (model && model.trainedScripts && model.trainedScripts[lang.script] >= 10);
  if (!lang.letters) {
    flags.push(/\p{L}/u.test(stripRedactionTokens(redaction.text)) ? 'unrecognised_script' : 'no_readable_text');
    reasons.push('language_unknown');
    queue = queue || 'human.language_review';
  } else if (lang.mixed) {
    flags.push('mixed_script');
  }
  if (!supported && lang.letters) {
    flags.push('script_not_covered_by_model');
    reasons.push('language_not_supported_by_model');
    queue = queue || 'human.language_review';
  }
  if (supported || typeof classify === 'function') {
    try {
      prediction = typeof classify === 'function' ? classify(redaction.text) : predictProbabilities(model, redaction.text, policy);
      if (!prediction || !CATEGORIES.includes(prediction.category) || !isFiniteNum(prediction.confidence)) {
        prediction = null;
        flags.push('model_unavailable');
      }
    } catch {
      prediction = null;
      flags.push('model_unavailable');
    }
  }
  if (!prediction && !flags.includes('model_unavailable') && !queue) flags.push('model_unavailable');
  if (!prediction && flags.includes('model_unavailable')) {
    reasons.push('model_unavailable_rules_only');
    queue = queue || 'human.general_triage';
  }

  const ward = jurisdiction && input.wardId ? jurisdiction[input.wardId] : null;
  if (!ward) {
    reasons.push(input.wardId ? 'ward_not_in_jurisdiction_table' : 'ward_missing');
    queue = queue || 'human.jurisdiction_review';
  }

  let department = null;
  const suggestedOnly = true;
  if (prediction) {
    const depts = (ward && ward.departments) || DEFAULT_DEPARTMENTS;
    department = depts[prediction.category] || null;
    if (!queue) {
      if (prediction.confidence < policy.lowConfidence) {
        queue = 'human.general_triage';
        reasons.push('low_confidence');
      } else if (prediction.confidence < policy.highConfidence || (prediction.margin !== undefined && prediction.margin < policy.minMargin)) {
        queue = 'human.review_suggested';
        reasons.push(prediction.confidence < policy.highConfidence ? 'medium_confidence' : 'small_margin_between_categories');
      } else if (!department) {
        queue = 'human.general_triage';
        reasons.push('no_department_for_category');
      } else {
        queue = `${department}.intake`;
        reasons.push('high_confidence_suggestion_for_department_confirmation');
      }
    }
  }

  const explanation = prediction && model && !classify && prediction.runnerUp !== undefined
    ? explainPrediction(model, redaction.text, prediction.category, prediction.runnerUp, policy)
    : [];
  return {
    complaintId: input.complaintId,
    language: { script: lang.script, candidates: lang.candidates, mixed: lang.mixed, note: lang.candidates.length > 1 ? 'language_inferred_from_script_only' : null },
    rules: { emergencyHits: rules.emergencyHits, statutoryCategories: rules.statutoryCategories },
    suggestion: prediction
      ? { category: prediction.category, confidence: Math.round(prediction.confidence * 1000) / 1000, margin: Math.round((prediction.margin || 0) * 1000) / 1000, department, suggestedOnly, calibrated: !!(model && model.calibration) }
      : null,
    queue,
    priority,
    reasons,
    flags,
    explanation,
    redaction: { counts: redaction.counts },
    closureAllowed: false,
    versions: { model: model ? model.version : 'none', modelFamily: model ? model.family : 'none', rules: RULES_VERSION, schema: SCHEMA_VERSION },
    trainingCandidate: { redactedText: redaction.text, script: lang.script, usableOnlyAfterHumanLabel: true },
  };
}

/** The only way to close: a human with the right role and a written reason. */
export function requestClosure(triage, actor, reason) {
  assertHuman(actor, ['triage_officer', 'supervisor']);
  if (typeof reason !== 'string' || reason.trim().length < 10) fail('note_required', 'a closure reason of at least 10 characters is required');
  if (triage.rules.emergencyHits.length && actor.role !== 'supervisor') fail('forbidden', 'only a supervisor can close an emergency-keyword complaint');
  return { complaintId: triage.complaintId, status: 'closed_by_human', by: actor.id, role: actor.role, reasonLength: reason.length };
}

/* ------------------------------------------------------------ 5. feedback */

/**
 * Store human corrections. Only human triage officers can add feedback. Text is
 * redacted again and kept only as redacted text with its script and labels.
 */
export function createFeedbackStore({ audit, now } = {}) {
  const rows = new Map();
  const clock = () => toMs(typeof now === 'function' ? now() : now, 'now');
  return {
    record(actor, { complaintId, suggestedCategory, finalCategory, redactedText }) {
      assertHuman(actor, ['triage_officer', 'supervisor']);
      checkId(complaintId, 'complaintId');
      if (!CATEGORIES.includes(finalCategory) || (suggestedCategory !== null && !CATEGORIES.includes(suggestedCategory))) fail('invalid_category', 'unknown category');
      if (typeof redactedText !== 'string' || !redactedText.trim()) fail('invalid_text', 'redacted text is required');
      if (rows.has(complaintId)) fail('duplicate', 'feedback already recorded for this complaint');
      const red = redactText(redactedText);
      rows.set(complaintId, { complaintId, suggestedCategory, finalCategory, text: red.text, script: detectScript(stripRedactionTokens(red.text)).script, by: actor.id, at: iso(clock()) });
      if (audit) audit.append('feedback.recorded', actor.id, complaintId, { overridden: suggestedCategory !== finalCategory, finalCategory }, clock());
      return { overridden: suggestedCategory !== finalCategory };
    },
    stats() {
      const all = [...rows.values()];
      const overridden = all.filter((r) => r.suggestedCategory !== r.finalCategory).length;
      return { total: all.length, overridden, overrideRate: all.length ? Math.round((overridden / all.length) * 1000) / 1000 : null };
    },
    trainingSamples: () => [...rows.values()].sort((a, b) => (a.complaintId < b.complaintId ? -1 : 1)).map((r) => ({ text: r.text, category: r.finalCategory })),
  };
}

/* ------------------------------------------------------------ 6. drift */

/** Population stability index between two count tables over the same keys. */
export function populationStabilityIndex(baseline, current) {
  const keys = [...new Set([...Object.keys(baseline), ...Object.keys(current)])].sort();
  const bt = keys.reduce((s, k) => s + (baseline[k] || 0), 0);
  const ct = keys.reduce((s, k) => s + (current[k] || 0), 0);
  if (bt === 0 || ct === 0) return null;
  let psi = 0;
  for (const k of keys) {
    const b = Math.max((baseline[k] || 0) / bt, 0.0001);
    const c = Math.max((current[k] || 0) / ct, 0.0001);
    psi += (c - b) * Math.log(c / b);
  }
  return Math.round(psi * 10000) / 10000;
}

/**
 * Compare a recent window with a baseline: category mix, script mix, mean calibrated
 * confidence and human override rate. Each window is
 * `{ n, categories: {cat: count}, scripts: {script: count}, meanConfidence, overrideRate }`.
 * Windows smaller than `minDriftSamples` give no verdict.
 */
export function driftReport(baseline, current, overrides) {
  const policy = policyOf(overrides);
  if (!baseline || !current || baseline.n < policy.minDriftSamples || current.n < policy.minDriftSamples) {
    return { status: 'insufficient_data', alerts: [], minDriftSamples: policy.minDriftSamples };
  }
  const level = (v) => (v === null ? 'unknown' : v >= policy.psi.alert ? 'alert' : v >= policy.psi.watch ? 'watch' : 'stable');
  const categoryPsi = populationStabilityIndex(baseline.categories, current.categories);
  const scriptPsi = populationStabilityIndex(baseline.scripts, current.scripts);
  const confShift = Math.round((current.meanConfidence - baseline.meanConfidence) * 1000) / 1000;
  const alerts = [];
  if (level(categoryPsi) === 'alert') alerts.push('category_mix_shifted');
  if (level(scriptPsi) === 'alert') alerts.push('language_mix_shifted');
  if (Math.abs(confShift) >= policy.confidenceShiftAlert) alerts.push('confidence_shifted');
  if (isFiniteNum(current.overrideRate) && current.overrideRate >= policy.overrideRateAlert) alerts.push('human_override_rate_high');
  const watching = level(categoryPsi) === 'watch' || level(scriptPsi) === 'watch';
  return {
    status: alerts.length ? 'alert' : watching ? 'watch' : 'stable',
    categoryPsi,
    scriptPsi,
    confidenceShift: confShift,
    overrideRate: current.overrideRate,
    alerts,
    action: alerts.length ? 'review_samples_and_consider_retraining' : 'none',
  };
}

/**
 * Check an `evaluatePredictions` report against language coverage targets. Fails
 * closed: each required language needs enough samples, and recall above the target.
 */
export function checkLanguageCoverage(report, requiredLanguages, { minRecall = 0.8 } = {}) {
  const problems = [];
  for (const lang of requiredLanguages) {
    const s = report.bySubgroup[lang];
    if (!s) problems.push(`${lang}:no_samples`);
    else if (s.insufficientSupport) problems.push(`${lang}:insufficient_support`);
    else {
      for (const [cls, m] of Object.entries(s.perClass)) if (m.support > 0 && m.recall !== null && m.recall < minRecall) problems.push(`${lang}:${cls}:recall_below_target`);
    }
  }
  return { pass: problems.length === 0, problems };
}

export const REVIEW_ROLES = Object.freeze({ triage_officer: ['triage_officer', 'supervisor'], supervisor: ['supervisor'] });
