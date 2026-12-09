/**
 * Public meeting minutes action-item extraction and follow-up tracker (#2801).
 *
 * A pure, deterministic, dependency-free core. It takes the TEXT of authorized
 * minutes or of an authorized transcript (speech-to-text is out of scope, the
 * transcript is an input), proposes action items (what, owner, due date), and
 * then walks every item through human verification, publication, follow-up and
 * correction/appeal. Nothing is published without an official approving it.
 *
 * Design rules:
 * - Extraction is rule based and explainable: every item carries the cues that
 *   fired, a confidence in [0,1], an uncertainty value and flags. It is a
 *   proposal for a human, never a decision.
 * - Raw minutes text is NOT stored. Only a hash of it and short redacted
 *   evidence snippets are kept (data minimisation).
 * - All state is plain JSON. Every function takes a state and returns a new
 *   state; the input state is never mutated. All dates are passed in (`asOf`),
 *   the module never reads the clock, so results are reproducible.
 * - Public and restricted data are separate projections.
 * - Every change appends to a hash-chained audit log (tamper evidence only,
 *   the hash is NOT cryptographic; see docs/meeting-action-item-tracker.md).
 *
 * Not wired into any page or API yet. ASCII only; Hindi text uses \u escapes.
 */

export const SCHEMA_VERSION = 1;
export const EXTRACTOR_VERSION = 'rules-2026-12-08';
export const ROLES = Object.freeze(['official', 'auditor', 'public']);
export const MINUTES_STATUS = Object.freeze({ DRAFT: 'DRAFT', CONFIRMED: 'CONFIRMED' });
export const ITEM_STATUS = Object.freeze({
  PROPOSED: 'PROPOSED',
  VERIFIED: 'VERIFIED',
  PUBLISHED: 'PUBLISHED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
});
export const FOLLOW_UP = Object.freeze({
  OPEN: 'OPEN',
  IN_PROGRESS: 'IN_PROGRESS',
  BLOCKED: 'BLOCKED',
  DEFERRED: 'DEFERRED',
  DONE: 'DONE',
  DUE_SOON: 'DUE_SOON',
  OVERDUE: 'OVERDUE',
});
export const AUTHORIZATION_BASES = Object.freeze([
  'OFFICIAL_RECORD',
  'AUTHORIZED_RECORDING',
  'PUBLIC_RECORD',
]);
export const CORRECTION_KINDS = Object.freeze([
  'WRONG_OWNER',
  'WRONG_DATE',
  'WRONG_TEXT',
  'PRIVACY',
  'OTHER',
]);
export const LIMITS = Object.freeze({
  maxTextChars: 200000,
  maxItemsPerMinutes: 500,
  maxEvidenceChars: 300,
  maxNoteChars: 500,
  dueSoonDays: 7,
  monthDays: 30,
  lowTranscriptConfidence: 0.8,
});
export const MODEL_LIMITATIONS = Object.freeze([
  'Items are proposals from fixed text rules, not a trained model; they miss actions phrased without the known cues.',
  'Owner detection only recognises a fixed list of offices and roles; named individuals are never assigned as owners.',
  'Relative dates ("within 15 days") are counted from the meeting date; a month is counted as 30 days.',
  'Numeric dates such as 03/04/2026 are read day first.',
  'Name and identifier redaction is heuristic and can miss unusual formats; an official must review before publication.',
  'A confidence value measures how many cues agreed, not the probability that the official record says this.',
  'The official minutes and the responsible office remain authoritative.',
]);

const LABELS = Object.freeze({
  en: {
    OPEN: 'Open',
    IN_PROGRESS: 'In progress',
    BLOCKED: 'Blocked',
    DEFERRED: 'Deferred',
    DONE: 'Done',
    DUE_SOON: 'Due soon',
    OVERDUE: 'Overdue',
    unassigned: 'Owner not stated',
    noDate: 'No due date stated',
    verified: 'Verified by an official',
  },
  hi: {
    OPEN: '\u0916\u0941\u0932\u093e',
    IN_PROGRESS: '\u092a\u094d\u0930\u0917\u0924\u093f \u092e\u0947\u0902',
    BLOCKED: '\u092c\u093e\u0927\u093f\u0924',
    DEFERRED: '\u0938\u094d\u0925\u0917\u093f\u0924',
    DONE: '\u092a\u0942\u0930\u094d\u0923',
    DUE_SOON: '\u091c\u0932\u094d\u0926 \u0926\u0947\u092f',
    OVERDUE: '\u0935\u093f\u0932\u0902\u092c\u093f\u0924',
    unassigned: '\u091c\u093f\u092e\u094d\u092e\u0947\u0926\u093e\u0930 \u0915\u093e \u0909\u0932\u094d\u0932\u0947\u0916 \u0928\u0939\u0940\u0902',
    noDate: '\u0938\u092e\u092f\u0938\u0940\u092e\u093e \u0915\u093e \u0909\u0932\u094d\u0932\u0947\u0916 \u0928\u0939\u0940\u0902',
    verified: '\u0905\u0927\u093f\u0915\u093e\u0930\u0940 \u0926\u094d\u0935\u093e\u0930\u093e \u0938\u0924\u094d\u092f\u093e\u092a\u093f\u0924',
  },
});

export class TrackerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TrackerError';
    this.code = code;
  }
}

/* ---------------------------------------------------------------- utilities */

/** Non-cryptographic 2x53-bit hash (cyrb53), hex. Deterministic tamper evidence only. */
export function hashString(input) {
  const s = String(input);
  const mix = (seed) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  };
  return mix(1) + mix(7);
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const pad2 = (n) => String(n).padStart(2, '0');

export function toIsoDate(y, m, d) {
  if (![y, m, d].every(Number.isInteger)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
}

export function parseIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? toIsoDate(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function requireDate(value, field) {
  const iso = parseIsoDate(value);
  if (!iso) throw new TrackerError('INVALID_DATE', `${field} must be a valid YYYY-MM-DD date`);
  return iso;
}

function safeHttpsUrl(value) {
  if (value === undefined || value === null || value === '') return null;
  let u;
  try {
    u = new URL(String(value));
  } catch {
    throw new TrackerError('INVALID_URL', 'source url is not a valid URL');
  }
  if (u.protocol !== 'https:' || u.username || u.password) {
    throw new TrackerError('INVALID_URL', 'source url must be https without credentials');
  }
  return u.toString();
}

function cleanLabel(value, field, max = 120) {
  const s = Array.from(String(value ?? ''), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim();
  if (!s) throw new TrackerError('INVALID_INPUT', `${field} is required`);
  if (s.length > max) throw new TrackerError('INVALID_INPUT', `${field} is longer than ${max} characters`);
  return s;
}

function checkActor(actor, allowed) {
  if (!actor || typeof actor !== 'object') throw new TrackerError('FORBIDDEN', 'actor is required');
  if (!ROLES.includes(actor.role)) throw new TrackerError('FORBIDDEN', 'unknown actor role');
  if (typeof actor.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(actor.id)) {
    throw new TrackerError('FORBIDDEN', 'actor id must be an opaque handle (letters, digits, _ and -)');
  }
  if (!allowed.includes(actor.role)) {
    throw new TrackerError('FORBIDDEN', `role ${actor.role} may not perform this action`);
  }
  return { role: actor.role, ref: `ref_${hashString(`actor:${actor.id}`).slice(0, 10)}` };
}

/* ---------------------------------------------------------------- redaction */

const REDACTIONS = [
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['AADHAAR', /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g],
  ['PAN', /\b[A-Z]{5}\d{4}[A-Z]\b/g],
  ['PHONE', /(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g],
  ['NAME', /\b(?:Shri|Smt|Sri|Mr|Mrs|Ms|Dr|Er)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g],
];

/** Heuristic personal-data redaction. Returns the text and per-kind counts (never the removed values). */
export function redactText(input) {
  let text = String(input ?? '');
  const counts = {};
  for (const [kind, re] of REDACTIONS) {
    text = text.replace(re, () => {
      counts[kind] = (counts[kind] || 0) + 1;
      return `[${kind}]`;
    });
  }
  return { text, counts };
}

/* --------------------------------------------------------------- extraction */

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const STRONG_CUES = [
  /\b(shall|must|resolved (?:to|that)|directed|instructed|decided to|agreed to|action item|action:|action required)\b/i,
  /\b(?:is|are) to (?:be )?[a-z]+/i,
  /\u0928\u093f\u0930\u094d\u0926\u0947\u0936|\u0915\u093e\u0930\u094d\u0930\u0935\u093e\u0908|\u0915\u0930\u0928\u093e \u0939\u094b\u0917\u093e|\u0915\u093f\u092f\u093e \u091c\u093e\u090f\u0917\u093e|\u0938\u0941\u0928\u093f\u0936\u094d\u091a\u093f\u0924/,
];
const WEAK_CUES = [/\b(will|should|requested to|asked to|proposed to|to be (?:completed|done|submitted|repaired|installed|cleared|reviewed|reported))\b/i];
const HEDGES = /\b(if possible|tentatively|may be considered|subject to|in principle|to be discussed|under consideration)\b/i;
const NON_ACTION = /^(?:present|absent|attendance|apologies|the (?:minutes|meeting) (?:of|was|were)|meeting (?:called|opened|adjourned|closed)|vote of thanks)\b/i;

const OWNER_ROLES = [
  ['Municipal Commissioner', /municipal commissioner/i],
  ['Deputy Commissioner', /deputy commissioner/i],
  ['Commissioner', /\bcommissioner\b|\u0906\u092f\u0941\u0915\u094d\u0924/i],
  ['Executive Engineer', /executive engineer|\u0915\u093e\u0930\u094d\u092f\u0915\u093e\u0930\u0940 \u0905\u092d\u093f\u092f\u0902\u0924\u093e/i],
  ['Assistant Engineer', /assistant engineer/i],
  ['Junior Engineer', /junior engineer/i],
  ['Block Development Officer', /block development officer|\u0916\u0902\u0921 \u0935\u093f\u0915\u093e\u0938 \u0905\u0927\u093f\u0915\u093e\u0930\u0940/i],
  ['Village Development Officer', /village development officer|\u0917\u094d\u0930\u093e\u092e \u0935\u093f\u0915\u093e\u0938 \u0905\u0927\u093f\u0915\u093e\u0930\u0940/i],
  ['Ward Officer', /ward officer/i],
  ['Health Officer', /health officer/i],
  ['Sanitary Inspector', /sanitary inspector/i],
  ['Revenue Officer', /revenue officer/i],
  ['Accounts Officer', /accounts officer/i],
  ['Panchayat Secretary', /panchayat secretary/i],
  ['Secretary', /\bsecretary\b|\u0938\u091a\u093f\u0935/i],
  ['Sarpanch', /\bsarpanch\b|\u0938\u0930\u092a\u0902\u091a/i],
  ['Mayor', /\bmayor\b/i],
  ['Chairperson', /\bchairperson\b/i],
];

function findDates(line, meetingDate) {
  const found = [];
  const flags = [];
  const push = (index, iso, invalid) => {
    if (iso) found.push({ index, iso });
    else if (invalid) flags.push('INVALID_DATE');
  };
  for (const m of line.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    push(m.index, toIsoDate(+m[1], +m[2], +m[3]), true);
  }
  for (const m of line.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}\\.?,?\\s+(\\d{4})\\b`, 'gi'))) {
    push(m.index, toIsoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]), true);
  }
  for (const m of line.matchAll(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'))) {
    push(m.index, toIsoDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]), true);
  }
  for (const m of line.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) {
    push(m.index, toIsoDate(+m[3], +m[2], +m[1]), true);
  }
  const rel = /\bwithin\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week|month)s?\b/i.exec(line);
  if (rel) {
    const n = /^\d+$/.test(rel[1]) ? Number(rel[1]) : NUMBER_WORDS[rel[1].toLowerCase()];
    const unit = rel[2].toLowerCase();
    const days = n * (unit === 'week' ? 7 : unit === 'month' ? LIMITS.monthDays : 1);
    found.push({ index: rel.index, iso: addDays(meetingDate, days), relative: true });
  }
  const distinct = [...new Set(found.map((f) => f.iso))];
  const nextMeeting = /\b(?:by|before|at)\s+(?:the\s+)?next\s+(?:general body\s+|committee\s+|gram sabha\s+)?meeting\b/i.test(line);
  if (distinct.length > 1) return { dueDate: null, dueKind: 'AMBIGUOUS', flags: [...flags, 'AMBIGUOUS_DATE'] };
  if (distinct.length === 1) {
    if (daysBetween(meetingDate, distinct[0]) < 0) {
      return { dueDate: null, dueKind: 'INVALID', flags: [...flags, 'DUE_BEFORE_MEETING'] };
    }
    return { dueDate: distinct[0], dueKind: found[0].relative ? 'RELATIVE' : 'EXPLICIT', flags };
  }
  if (nextMeeting) return { dueDate: null, dueKind: 'NEXT_MEETING', flags: [...flags, 'DUE_NEXT_MEETING'] };
  return { dueDate: null, dueKind: 'NONE', flags: [...flags, 'NO_DUE_DATE'] };
}

function findOwner(line) {
  const hits = [];
  let rest = line;
  for (const [label, re] of OWNER_ROLES) {
    const m = re.exec(rest);
    if (m) {
      hits.push({ label, index: line.search(re) });
      rest = rest.replace(re, ' '.repeat(m[0].length));
    }
  }
  hits.sort((a, b) => a.index - b.index);
  if (hits.length === 0) return { owner: null, flags: ['NO_OWNER'] };
  if (hits.length > 1) return { owner: null, ownerCandidates: hits.map((h) => h.label), flags: ['AMBIGUOUS_OWNER'] };
  return { owner: hits[0].label, flags: [] };
}

function cueStrength(line) {
  if (STRONG_CUES.some((re) => re.test(line))) return 'strong';
  if (WEAK_CUES.some((re) => re.test(line))) return 'weak';
  return null;
}

function bandFor(c) {
  if (c >= 0.75) return 'HIGH';
  if (c >= 0.5) return 'MEDIUM';
  return 'LOW';
}

/**
 * Pure extraction of candidate action items from text. No state, no storage.
 * Returns items in document order with explainable confidence.
 */
export function extractActionItems(text, { meetingDate, transcriptConfidence = 1 } = {}) {
  const md = requireDate(meetingDate, 'meetingDate');
  const body = String(text ?? '');
  if (body.length > LIMITS.maxTextChars) throw new TrackerError('TOO_LARGE', 'minutes text is too long');
  if (!(transcriptConfidence >= 0 && transcriptConfidence <= 1)) {
    throw new TrackerError('INVALID_INPUT', 'transcriptConfidence must be between 0 and 1');
  }
  const out = [];
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].replace(/^\s*(?:[-*\u2022]|\(?\d{1,3}[.)])\s*/, '').trim();
    if (!raw || NON_ACTION.test(raw)) continue;
    const strength = cueStrength(raw);
    if (!strength) continue;
    const owner = findOwner(raw);
    const due = findDates(raw, md);
    const flags = [...owner.flags, ...due.flags];
    const reasons = [strength === 'strong' ? 'strong action cue' : 'weak action cue'];
    let confidence = strength === 'strong' ? 0.5 : 0.3;
    if (owner.owner) { confidence += 0.2; reasons.push('single known owner role'); }
    if (due.dueDate) { confidence += 0.2; reasons.push(`${due.dueKind.toLowerCase()} due date`); }
    if (HEDGES.test(raw)) { confidence -= 0.15; flags.push('HEDGED'); reasons.push('hedging wording'); }
    if (transcriptConfidence < LIMITS.lowTranscriptConfidence) {
      flags.push('LOW_TRANSCRIPT_CONFIDENCE');
      reasons.push('low transcript confidence');
    }
    confidence = Math.max(0, Math.min(1, confidence * (transcriptConfidence < 1 ? transcriptConfidence : 1)));
    confidence = Math.round(confidence * 100) / 100;
    const red = redactText(raw);
    out.push({
      lineIndex: i,
      text: red.text.slice(0, LIMITS.maxEvidenceChars),
      redactions: red.counts,
      owner: owner.owner,
      ownerCandidates: owner.ownerCandidates || [],
      dueDate: due.dueDate,
      dueKind: due.dueKind,
      confidence,
      uncertainty: Math.round((1 - confidence) * 100) / 100,
      band: bandFor(confidence),
      flags: [...new Set(flags)],
      reasons,
    });
    if (out.length >= LIMITS.maxItemsPerMinutes) break;
  }
  return out;
}

/** Score extraction against hand-labelled gold line indexes (for evaluation runs). */
export function evaluateExtraction(predicted, gold) {
  const g = new Map(gold.map((x) => [x.lineIndex, x]));
  const p = new Map(predicted.map((x) => [x.lineIndex, x]));
  let tp = 0;
  let ownerOk = 0;
  let dueOk = 0;
  for (const [idx, item] of p) {
    const ref = g.get(idx);
    if (!ref) continue;
    tp += 1;
    if ((ref.owner ?? null) === (item.owner ?? null)) ownerOk += 1;
    if ((ref.dueDate ?? null) === (item.dueDate ?? null)) dueOk += 1;
  }
  const precision = p.size ? tp / p.size : 1;
  const recall = g.size ? tp / g.size : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const r = (n) => Math.round(n * 1000) / 1000;
  return {
    truePositives: tp,
    falsePositives: p.size - tp,
    falseNegatives: g.size - tp,
    precision: r(precision),
    recall: r(recall),
    f1: r(f1),
    ownerAccuracy: tp ? r(ownerOk / tp) : 1,
    dueDateAccuracy: tp ? r(dueOk / tp) : 1,
  };
}

/* -------------------------------------------------------------------- state */

export function createTrackerState() {
  return { schemaVersion: SCHEMA_VERSION, minutes: {}, items: {}, corrections: {}, audit: [], auditAnchor: null };
}

function appendAudit(state, who, action, targetId, detail, asOf) {
  const prev = state.audit.length ? state.audit[state.audit.length - 1].hash : state.auditAnchor || 'GENESIS';
  const seq = (state.audit.length ? state.audit[state.audit.length - 1].seq : state.auditSeq || 0) + 1;
  const body = { seq, at: asOf, actorRole: who.role, actorRef: who.ref, action, targetId, detail: detail || '' };
  state.audit.push({ ...body, prevHash: prev, hash: hashString(`${prev}|${JSON.stringify(body)}`) });
}

export function verifyAuditChain(state) {
  let prev = state.auditAnchor || 'GENESIS';
  for (const e of state.audit) {
    const { prevHash, hash, ...body } = e;
    if (prevHash !== prev || hash !== hashString(`${prev}|${JSON.stringify(body)}`)) {
      return { ok: false, brokenAtSeq: e.seq };
    }
    prev = hash;
  }
  return { ok: true, entries: state.audit.length };
}

function meetingKey(j, meetingDate) {
  return hashString(`${j.state}|${j.body}|${j.ward || ''}|${meetingDate}`).slice(0, 16);
}

/* ------------------------------------------------------------------- ingest */

/**
 * Register authorized minutes and add proposed items. Raw text is not retained.
 * Conflict rule for the same meeting: CONFIRMED beats DRAFT; for equal status
 * the higher version wins; an equal status and version with different content
 * is rejected as a conflict for human resolution. A winner marks the older
 * record's unpublished items SUPERSEDED and flags its published items for review.
 */
export function ingestMinutes(state, input, actor, asOf) {
  const who = checkActor(actor, ['official']);
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const inp = input || {};
  const auth = inp.authorization || {};
  if (!AUTHORIZATION_BASES.includes(auth.basis) || !auth.reference) {
    throw new TrackerError('NOT_AUTHORIZED', 'minutes need an authorization basis and reference');
  }
  const j = inp.jurisdiction || {};
  const jurisdiction = {
    state: cleanLabel(j.state, 'jurisdiction.state', 60),
    body: cleanLabel(j.body, 'jurisdiction.body', 100),
    ward: j.ward ? cleanLabel(j.ward, 'jurisdiction.ward', 60) : null,
  };
  const meetingDate = requireDate(inp.meetingDate, 'meetingDate');
  if (daysBetween(meetingDate, now) < 0) throw new TrackerError('INVALID_DATE', 'meetingDate is in the future');
  if (!Object.values(MINUTES_STATUS).includes(inp.status)) throw new TrackerError('INVALID_INPUT', 'status must be DRAFT or CONFIRMED');
  const version = inp.version === undefined ? 1 : inp.version;
  if (!Number.isInteger(version) || version < 1) throw new TrackerError('INVALID_INPUT', 'version must be a positive integer');
  const effectiveDate = inp.effectiveDate ? requireDate(inp.effectiveDate, 'effectiveDate') : meetingDate;
  if (daysBetween(meetingDate, effectiveDate) < 0) throw new TrackerError('INVALID_DATE', 'effectiveDate is before meetingDate');
  const source = {
    title: cleanLabel(inp.source && inp.source.title, 'source.title', 160),
    url: safeHttpsUrl(inp.source && inp.source.url),
    authorizationBasis: auth.basis,
    authorizationRef: cleanLabel(auth.reference, 'authorization.reference', 80),
  };
  const key = meetingKey(jurisdiction, meetingDate);
  const textHash = hashString(String(inp.text ?? ''));
  const minutesId = `min_${key}_v${version}_${inp.status === 'CONFIRMED' ? 'c' : 'd'}`;
  if (next.minutes[minutesId]) {
    if (next.minutes[minutesId].textHash === textHash) throw new TrackerError('DUPLICATE', 'these minutes were already ingested');
    throw new TrackerError('CONFLICT', 'same meeting, status and version with different content; a human must resolve');
  }
  const rank = (m) => (m.status === 'CONFIRMED' ? 1000 : 0) + m.version;
  const record = {
    minutesId, meetingKey: key, jurisdiction, meetingDate, status: inp.status, version, effectiveDate,
    source, textHash, language: ['en', 'hi', 'mixed'].includes(inp.language) ? inp.language : 'en',
    extractorVersion: EXTRACTOR_VERSION, ingestedAt: now, superseded: false, itemIds: [],
  };
  const sameMeeting = Object.values(next.minutes).filter((m) => m.meetingKey === key && !m.superseded);
  if (sameMeeting.some((m) => rank(m) > rank(record))) {
    throw new TrackerError('OUTRANKED', 'a higher ranked record for this meeting already exists');
  }
  const extracted = extractActionItems(inp.text, { meetingDate, transcriptConfidence: inp.transcriptConfidence ?? 1 });
  for (const e of extracted) {
    const id = `ai_${hashString(`${minutesId}|${e.lineIndex}|${e.text}`).slice(0, 16)}`;
    next.items[id] = {
      id, minutesId, meetingKey: key, ...e, status: ITEM_STATUS.PROPOSED, followUp: FOLLOW_UP.OPEN,
      history: [{ at: now, event: 'PROPOSED', byRole: who.role, byRef: who.ref }],
      needsReReview: false, hold: false, verifiedAt: null, publishedAt: null, deferrals: 0,
    };
    record.itemIds.push(id);
  }
  for (const old of sameMeeting) {
    old.superseded = true;
    next.minutes[old.minutesId].superseded = true;
    for (const id of old.itemIds) {
      const it = next.items[id];
      if (it.status === ITEM_STATUS.PUBLISHED) {
        it.needsReReview = true;
        it.history.push({ at: now, event: 'SUPERSEDING_RECORD_ARRIVED', byRole: who.role, byRef: who.ref });
      } else if (it.status === ITEM_STATUS.PROPOSED || it.status === ITEM_STATUS.VERIFIED) {
        it.status = ITEM_STATUS.SUPERSEDED;
        it.history.push({ at: now, event: 'SUPERSEDED', byRole: who.role, byRef: who.ref });
      }
    }
  }
  next.minutes[minutesId] = record;
  appendAudit(next, who, 'INGEST_MINUTES', minutesId, `status=${record.status} v${version} items=${extracted.length}`, now);
  return { state: next, minutesId, itemIds: record.itemIds, advisory: 'Proposals only; an official must verify each item.' };
}

/* --------------------------------------------------------------- human review */

/** Official decision on a proposed item: APPROVE, EDIT (then approve) or REJECT. */
export function reviewItem(state, itemId, review, actor, asOf) {
  const who = checkActor(actor, ['official']);
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const it = next.items[itemId];
  if (!it) throw new TrackerError('NOT_FOUND', 'item not found');
  if (it.status !== ITEM_STATUS.PROPOSED && !(it.status === ITEM_STATUS.PUBLISHED && it.needsReReview)) {
    throw new TrackerError('BAD_STATE', `item is ${it.status} and cannot be reviewed`);
  }
  const r = review || {};
  const note = r.note ? cleanLabel(redactText(r.note).text, 'note', LIMITS.maxNoteChars) : '';
  if (r.decision === 'REJECT') {
    if (!note) throw new TrackerError('INVALID_INPUT', 'a rejection needs a note');
    it.status = ITEM_STATUS.REJECTED;
  } else if (r.decision === 'APPROVE' || r.decision === 'EDIT') {
    if (r.decision === 'EDIT') {
      const e = r.edits || {};
      if (e.owner !== undefined) it.owner = e.owner === null ? null : cleanLabel(redactText(e.owner).text, 'owner', 80);
      if (e.dueDate !== undefined) {
        it.dueDate = e.dueDate === null ? null : requireDate(e.dueDate, 'dueDate');
        if (it.dueDate && daysBetween(next.minutes[it.minutesId].meetingDate, it.dueDate) < 0) {
          throw new TrackerError('INVALID_DATE', 'dueDate is before the meeting');
        }
        it.dueKind = it.dueDate ? 'EDITED' : 'NONE';
      }
      if (e.text !== undefined) it.text = cleanLabel(redactText(e.text).text, 'text', LIMITS.maxEvidenceChars);
      it.flags = it.flags.filter((f) => !['NO_OWNER', 'AMBIGUOUS_OWNER', 'NO_DUE_DATE', 'AMBIGUOUS_DATE', 'DUE_NEXT_MEETING', 'INVALID_DATE', 'DUE_BEFORE_MEETING'].includes(f) || (f === 'NO_OWNER' && !it.owner) || (f === 'NO_DUE_DATE' && !it.dueDate));
    }
    it.status = ITEM_STATUS.VERIFIED;
    it.verifiedAt = now;
    it.needsReReview = false;
  } else {
    throw new TrackerError('INVALID_INPUT', 'decision must be APPROVE, EDIT or REJECT');
  }
  it.history.push({ at: now, event: `REVIEW_${r.decision}`, byRole: who.role, byRef: who.ref, note });
  appendAudit(next, who, `REVIEW_${r.decision}`, itemId, note, now);
  return { state: next };
}

/** Publish a VERIFIED item. Needs CONFIRMED minutes with a citation, and no privacy hold. */
export function publishItem(state, itemId, actor, asOf) {
  const who = checkActor(actor, ['official']);
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const it = next.items[itemId];
  if (!it) throw new TrackerError('NOT_FOUND', 'item not found');
  const m = next.minutes[it.minutesId];
  if (it.status !== ITEM_STATUS.VERIFIED) throw new TrackerError('BAD_STATE', 'only VERIFIED items can be published');
  if (it.hold) throw new TrackerError('ON_HOLD', 'item is on a privacy hold');
  if (m.status !== MINUTES_STATUS.CONFIRMED) throw new TrackerError('MINUTES_NOT_CONFIRMED', 'minutes are still draft');
  if (m.superseded) throw new TrackerError('SUPERSEDED', 'a newer record for this meeting exists');
  if (/\[(?:EMAIL|AADHAAR|PAN|PHONE|NAME)\]/.test(it.text) && !it.history.some((h) => h.event === 'REVIEW_EDIT' || h.event === 'REVIEW_APPROVE')) {
    throw new TrackerError('BAD_STATE', 'redacted item needs a recorded review');
  }
  it.status = ITEM_STATUS.PUBLISHED;
  it.publishedAt = now;
  it.history.push({ at: now, event: 'PUBLISHED', byRole: who.role, byRef: who.ref });
  appendAudit(next, who, 'PUBLISH', itemId, '', now);
  return { state: next };
}

/* ---------------------------------------------------------------- follow-up */

export function effectiveFollowUp(item, asOf) {
  const now = requireDate(asOf, 'asOf');
  if (item.followUp === FOLLOW_UP.DONE) return FOLLOW_UP.DONE;
  if (item.dueDate) {
    const left = daysBetween(now, item.dueDate);
    if (left < 0) return FOLLOW_UP.OVERDUE;
    if (left <= LIMITS.dueSoonDays) return FOLLOW_UP.DUE_SOON;
  }
  return item.followUp;
}

/** Official updates progress on a PUBLISHED item. DONE needs a note; DEFERRED needs a later due date. */
export function updateFollowUp(state, itemId, update, actor, asOf) {
  const who = checkActor(actor, ['official']);
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const it = next.items[itemId];
  if (!it) throw new TrackerError('NOT_FOUND', 'item not found');
  if (it.status !== ITEM_STATUS.PUBLISHED) throw new TrackerError('BAD_STATE', 'only published items are tracked');
  const u = update || {};
  if (![FOLLOW_UP.OPEN, FOLLOW_UP.IN_PROGRESS, FOLLOW_UP.BLOCKED, FOLLOW_UP.DEFERRED, FOLLOW_UP.DONE].includes(u.status)) {
    throw new TrackerError('INVALID_INPUT', 'status must be OPEN, IN_PROGRESS, BLOCKED, DEFERRED or DONE');
  }
  const note = u.note ? cleanLabel(redactText(u.note).text, 'note', LIMITS.maxNoteChars) : '';
  if ((u.status === FOLLOW_UP.DONE || u.status === FOLLOW_UP.BLOCKED) && !note) {
    throw new TrackerError('INVALID_INPUT', `${u.status} needs a note`);
  }
  if (u.status === FOLLOW_UP.DEFERRED) {
    const nd = requireDate(u.newDueDate, 'newDueDate');
    if (it.dueDate && daysBetween(it.dueDate, nd) <= 0) throw new TrackerError('INVALID_DATE', 'newDueDate must be later than the current due date');
    if (!note) throw new TrackerError('INVALID_INPUT', 'a deferral needs a reason');
    it.history.push({ at: now, event: 'DUE_DATE_CHANGED', byRole: who.role, byRef: who.ref, from: it.dueDate, to: nd });
    it.dueDate = nd;
    it.dueKind = 'DEFERRED';
    it.deferrals += 1;
  }
  it.followUp = u.status;
  it.history.push({ at: now, event: `FOLLOW_UP_${u.status}`, byRole: who.role, byRef: who.ref, note });
  appendAudit(next, who, `FOLLOW_UP_${u.status}`, itemId, note, now);
  return { state: next };
}

/* ------------------------------------------------------------ corrections */

/** Anyone may file a correction. A PRIVACY report hides the item from the public view at once. */
export function fileCorrection(state, input, asOf) {
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const c = input || {};
  const it = next.items[c.itemId];
  if (!it) throw new TrackerError('NOT_FOUND', 'item not found');
  if (!CORRECTION_KINDS.includes(c.kind)) throw new TrackerError('INVALID_INPUT', 'unknown correction kind');
  const red = redactText(cleanLabel(c.description, 'description', 1000));
  const description = red.text.slice(0, LIMITS.maxNoteChars);
  let handle = null;
  if (c.handle !== undefined && c.handle !== null && c.handle !== '') {
    const hs = String(c.handle);
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(hs) || !/[A-Za-z]/.test(hs) || redactText(hs).text !== hs) throw new TrackerError('INVALID_INPUT', 'handle must be an opaque token, not contact details');
    handle = `h_${hashString(`handle:${c.handle}`).slice(0, 10)}`;
  }
  const id = `cor_${hashString(`${c.itemId}|${now}|${description}|${Object.keys(next.corrections).length}`).slice(0, 14)}`;
  next.corrections[id] = { id, itemId: c.itemId, kind: c.kind, description, handle, status: 'OPEN', filedAt: now, outcome: null, resolvedBy: null, appeal: null };
  if (c.kind === 'PRIVACY') {
    it.hold = true;
    it.history.push({ at: now, event: 'PRIVACY_HOLD', byRole: 'public', byRef: handle || 'anonymous' });
  }
  appendAudit(next, { role: 'public', ref: handle || 'anonymous' }, 'CORRECTION_FILED', id, c.kind, now);
  return { state: next, correctionId: id };
}

/** Official resolves a correction. ACCEPTED flags the item for re-review; a PRIVACY hold lifts only on REJECTED. */
export function resolveCorrection(state, correctionId, outcome, actor, asOf) {
  const who = checkActor(actor, ['official']);
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const c = next.corrections[correctionId];
  if (!c) throw new TrackerError('NOT_FOUND', 'correction not found');
  const o = outcome || {};
  if (!['ACCEPTED', 'REJECTED'].includes(o.outcome)) throw new TrackerError('INVALID_INPUT', 'outcome must be ACCEPTED or REJECTED');
  const note = cleanLabel(redactText(o.note).text, 'note', LIMITS.maxNoteChars);
  const appealOpen = c.status === 'APPEAL';
  if (c.status !== 'OPEN' && !appealOpen) throw new TrackerError('BAD_STATE', 'correction is already closed');
  if (appealOpen && who.ref === c.resolvedBy) throw new TrackerError('SAME_REVIEWER', 'an appeal must be decided by a different official');
  const it = next.items[c.itemId];
  c.status = 'CLOSED';
  c.outcome = o.outcome;
  c.resolvedBy = who.ref;
  c.note = note;
  c.resolvedAt = now;
  if (o.outcome === 'ACCEPTED') {
    if (it.status === ITEM_STATUS.PUBLISHED) it.needsReReview = true;
    it.hold = it.hold && c.kind === 'PRIVACY';
  } else if (c.kind === 'PRIVACY') {
    const stillOpen = Object.values(next.corrections).some((x) => x.itemId === c.itemId && x.kind === 'PRIVACY' && x.id !== c.id && x.status !== 'CLOSED');
    it.hold = stillOpen;
  }
  it.history.push({ at: now, event: `CORRECTION_${o.outcome}`, byRole: who.role, byRef: who.ref, note });
  appendAudit(next, who, `CORRECTION_${o.outcome}`, correctionId, note, now);
  return { state: next };
}

/** The filer may appeal a REJECTED correction once; it needs a different official to decide. */
export function appealCorrection(state, correctionId, reason, handle, asOf) {
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  const c = next.corrections[correctionId];
  if (!c) throw new TrackerError('NOT_FOUND', 'correction not found');
  if (c.status !== 'CLOSED' || c.outcome !== 'REJECTED') throw new TrackerError('BAD_STATE', 'only rejected corrections can be appealed');
  if (c.appeal) throw new TrackerError('BAD_STATE', 'already appealed once');
  if (!c.handle || c.handle !== `h_${hashString(`handle:${handle}`).slice(0, 10)}`) {
    throw new TrackerError('FORBIDDEN', 'only the original filer handle can appeal');
  }
  c.appeal = { reason: cleanLabel(redactText(reason).text, 'reason', LIMITS.maxNoteChars), at: now };
  c.status = 'APPEAL';
  if (c.kind === 'PRIVACY') next.items[c.itemId].hold = true;
  appendAudit(next, { role: 'public', ref: c.handle }, 'CORRECTION_APPEALED', correctionId, '', now);
  return { state: next };
}

/* -------------------------------------------------------------- projections */

function citation(state, it) {
  const m = state.minutes[it.minutesId];
  return {
    title: m.source.title,
    url: m.source.url,
    meetingDate: m.meetingDate,
    minutesVersion: m.version,
    minutesStatus: m.status,
    effectiveDate: m.effectiveDate,
    jurisdiction: m.jurisdiction,
  };
}

/** Public projection: published, non-held, current items only, with citation and plain labels. */
export function getPublicView(state, { asOf, lang = 'en' } = {}) {
  const now = requireDate(asOf, 'asOf');
  const L = LABELS[lang] || LABELS.en;
  const items = Object.values(state.items)
    .filter((it) => it.status === ITEM_STATUS.PUBLISHED && !it.hold && !state.minutes[it.minutesId].superseded)
    .map((it) => {
      const status = effectiveFollowUp(it, now);
      return {
        id: it.id,
        action: it.text,
        owner: it.owner || L.unassigned,
        dueDate: it.dueDate,
        dueNote: it.dueDate ? null : L.noDate,
        status,
        statusLabel: L[status],
        verification: L.verified,
        underReview: it.needsReReview,
        source: citation(state, it),
      };
    })
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.id.localeCompare(b.id));
  return { asOf: now, lang: LABELS[lang] ? lang : 'en', items, limitations: MODEL_LIMITATIONS };
}

/** Restricted projection for officials and auditors: confidence, flags, review history, corrections. */
export function getRestrictedView(state, actor, asOf) {
  checkActor(actor, ['official', 'auditor']);
  const now = requireDate(asOf, 'asOf');
  return {
    asOf: now,
    items: Object.values(state.items).map((it) => ({ ...clone(it), effectiveFollowUp: effectiveFollowUp(it, now), source: citation(state, it) })),
    corrections: Object.values(state.corrections).map(clone),
    minutes: Object.values(state.minutes).map(clone),
  };
}

/** Follow-up summary for officials and auditors. */
export function buildFollowUpReport(state, actor, asOf) {
  checkActor(actor, ['official', 'auditor']);
  const now = requireDate(asOf, 'asOf');
  const counts = { OPEN: 0, IN_PROGRESS: 0, BLOCKED: 0, DEFERRED: 0, DONE: 0, DUE_SOON: 0, OVERDUE: 0 };
  const overdue = [];
  const published = Object.values(state.items).filter((it) => it.status === ITEM_STATUS.PUBLISHED);
  for (const it of published) {
    const s = effectiveFollowUp(it, now);
    counts[s] += 1;
    if (s === FOLLOW_UP.OVERDUE) overdue.push({ id: it.id, owner: it.owner, dueDate: it.dueDate, daysOverdue: daysBetween(it.dueDate, now) });
  }
  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || a.id.localeCompare(b.id));
  const pending = Object.values(state.items).filter((it) => it.status === ITEM_STATUS.PROPOSED).length;
  return { asOf: now, published: published.length, counts, overdue, pendingReview: pending };
}

/** Audit export for officials and auditors; includes the chain check result. */
export function exportAudit(state, actor) {
  checkActor(actor, ['official', 'auditor']);
  return { schemaVersion: SCHEMA_VERSION, anchor: state.auditAnchor, chain: verifyAuditChain(state), entries: clone(state.audit) };
}

/**
 * Retention: drop closed items (DONE/REJECTED/SUPERSEDED) and closed corrections older than
 * `closedDays`, and fold audit entries older than `auditDays` into an anchor hash so the
 * remaining chain still verifies. Returns counts only.
 */
export function applyRetention(state, { asOf, closedDays = 365, auditDays = 1095 } = {}) {
  const now = requireDate(asOf, 'asOf');
  const next = clone(state);
  let items = 0;
  let corrections = 0;
  for (const [id, it] of Object.entries(next.items)) {
    const last = it.history[it.history.length - 1].at;
    const closed = it.status === ITEM_STATUS.REJECTED || it.status === ITEM_STATUS.SUPERSEDED || (it.status === ITEM_STATUS.PUBLISHED && it.followUp === FOLLOW_UP.DONE);
    if (closed && daysBetween(last, now) > closedDays) { delete next.items[id]; items += 1; }
  }
  for (const [id, c] of Object.entries(next.corrections)) {
    if (c.status === 'CLOSED' && daysBetween(c.resolvedAt, now) > closedDays) { delete next.corrections[id]; corrections += 1; }
    else if (!next.items[c.itemId]) { delete next.corrections[id]; corrections += 1; }
  }
  let cut = 0;
  while (cut < next.audit.length && daysBetween(next.audit[cut].at, now) > auditDays) cut += 1;
  if (cut > 0) {
    next.auditAnchor = next.audit[cut - 1].hash;
    next.auditSeq = next.audit[cut - 1].seq;
    next.audit = next.audit.slice(cut);
  }
  return { state: next, removed: { items, corrections, auditEntries: cut } };
}
