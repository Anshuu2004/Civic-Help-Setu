/**
 * Public hearing and consultation transcript service (#2805).
 *
 * A pure, deterministic, dependency-free core for turning machine-produced hearing
 * transcripts into reviewed, redacted, searchable and captioned public records.
 *
 *  - No speech recognition happens here. The module ingests segments produced by an
 *    external engine (the engine name and version are kept as provenance) and treats
 *    them as DRAFT machine output.
 *  - Only hearings with a recorded authorization can be transcribed.
 *  - Names, legal terms, figures and low-confidence segments are flagged and must be
 *    verified or corrected by a human before the transcript can be approved.
 *  - The original machine text and every revision are kept (restricted) so a reviewer
 *    can always compare against what the engine produced. Original audio is referenced
 *    by an opaque id and is never copied into the transcript.
 *  - Publishing freezes an immutable, redacted snapshot. The public view, search index
 *    and caption files are built from that snapshot only, never from working text.
 *  - Machine translations are labelled and withheld until a human has reviewed them or
 *    a human translator produced them. A translation goes stale when its source
 *    segment is corrected.
 *  - Corrections and appeals can be filed by anyone; resolving them needs a reviewer
 *    (appeals need an administrator). Every state change writes a hash-chained audit
 *    event that carries ids, counts and hashes, never transcript text.
 *
 * The hash used for ids and the audit chain is FNV-1a 64 bit. It is NOT a
 * cryptographic hash. It detects accidental edits only; a real deployment should anchor
 * the audit head in an external append-only store.
 *
 * Outputs are advisory records for human decision makers. Nothing here asserts a
 * legal conclusion, and the official record always prevails over this transcript.
 */

export const SCHEMA_VERSION = 'hearing-transcript/1';

export const ROLES = Object.freeze({
  PUBLIC: 'public',
  CLERK: 'clerk',
  REVIEWER: 'reviewer',
  ADMIN: 'admin',
});

export const STATES = Object.freeze({
  DRAFT: 'draft',
  IN_REVIEW: 'in_review',
  APPROVED: 'approved',
  PUBLISHED: 'published',
  WITHDRAWN: 'withdrawn',
});

/** Source kinds, highest precedence first. Used by resolveSources. */
export const SOURCE_KINDS = Object.freeze({
  OFFICIAL_RECORD: 'official_record',
  HUMAN_REVIEWED: 'human_reviewed',
  ASR_DRAFT: 'asr_draft',
});
const SOURCE_PRECEDENCE = [
  SOURCE_KINDS.OFFICIAL_RECORD,
  SOURCE_KINDS.HUMAN_REVIEWED,
  SOURCE_KINDS.ASR_DRAFT,
];

export const FLAG_CODES = Object.freeze({
  LOW_CONFIDENCE: 'low_confidence',
  GLOSSARY_TERM: 'glossary_term',
  POSSIBLE_TERM_MISMATCH: 'possible_term_mismatch',
  NUMERIC_CONTENT: 'numeric_content',
  PII_REDACTED: 'pii_redacted',
  OVERLAP: 'overlap_with_previous',
});

const PERMISSIONS = Object.freeze({
  ingest: [ROLES.CLERK, ROLES.ADMIN],
  correct: [ROLES.CLERK, ROLES.REVIEWER, ROLES.ADMIN],
  translate: [ROLES.CLERK, ROLES.REVIEWER, ROLES.ADMIN],
  submitForReview: [ROLES.CLERK, ROLES.ADMIN],
  approve: [ROLES.REVIEWER, ROLES.ADMIN],
  publish: [ROLES.REVIEWER, ROLES.ADMIN],
  resolveRequest: [ROLES.REVIEWER, ROLES.ADMIN],
  resolveAppeal: [ROLES.ADMIN],
  withdraw: [ROLES.ADMIN],
  viewRestricted: [ROLES.CLERK, ROLES.REVIEWER, ROLES.ADMIN],
  exportAudit: [ROLES.REVIEWER, ROLES.ADMIN],
  applyRetention: [ROLES.ADMIN],
});

export const LIMITS = Object.freeze({
  maxSegments: 20000,
  maxSegmentChars: 2000,
  maxNoteChars: 1000,
  maxOpenRequests: 500,
  maxQueryChars: 200,
  maxSearchLimit: 100,
  defaultRetentionDays: 90,
  maxRetentionDays: 365,
});

export const DEFAULT_LOW_CONFIDENCE_THRESHOLD = 0.85;

export const MODEL_LIMITATIONS = Object.freeze([
  'This transcript was produced by automated speech recognition and checked by people. It can still contain errors, especially for names, legal terms, numbers, accents and overlapping speech.',
  'Segments marked as human verified were checked by an authorized reviewer. Other segments were checked only by automated rules.',
  'Translations are labelled. A machine translation is shown only after a human reviewed it.',
  'The official record of the hearing prevails over this transcript. This transcript is not legal advice and states no legal conclusion.',
  'Personal data is redacted before publication. Redaction is rule based and may miss unusual formats; report any miss using the correction path.',
]);

export class TranscriptError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TranscriptError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new TranscriptError(code, message);
}

/* ------------------------------------------------------------------ helpers */

/** FNV-1a 64 bit, hex. Non-cryptographic. Deterministic across runtimes. */
export function fingerprint(input) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const bytes = new TextEncoder().encode(String(input));
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, '0');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// Control, zero-width and bidi override characters, built from code points so the source stays ASCII.
const STRIP_RANGES = [[0, 8], [11, 12], [14, 31], [127, 159], [0x200b, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]];
function isStripped(cp) {
  return STRIP_RANGES.some(([a, b]) => cp >= a && cp <= b);
}
function stripControl(text) {
  let out = '';
  for (const ch of text) if (!isStripped(ch.codePointAt(0))) out += ch;
  return out;
}

/** Normalizes text: NFC, no control or bidi override characters, collapsed whitespace. */
export function normalizeText(value) {
  return stripControl(String(value ?? '').normalize('NFC'))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseInstant(value, label) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) fail('INVALID_DATE', `${label} is not a valid date`);
    return value.getTime();
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/.test(value)) {
    fail('INVALID_DATE', `${label} must be an ISO 8601 date or date-time string`);
  }
  const ms = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(ms)) fail('INVALID_DATE', `${label} is not a valid date`);
  return ms;
}

function nowIso(opts) {
  if (opts && opts.now !== undefined) return new Date(parseInstant(opts.now, 'now')).toISOString();
  return new Date().toISOString();
}

function requireRole(opts, action) {
  const role = opts && opts.role;
  if (!Object.values(ROLES).includes(role)) fail('INVALID_ROLE', 'a valid role is required');
  if (!PERMISSIONS[action].includes(role)) {
    fail('FORBIDDEN', `role ${role} may not perform ${action}`);
  }
  return role;
}

function requireActor(opts) {
  const id = opts && opts.actorId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(id)) {
    fail('INVALID_ACTOR', 'actorId must be an opaque id of 1-64 safe characters');
  }
  return id;
}

function validateHttpsUrl(value, label) {
  if (typeof value !== 'string' || value.length > 500) fail('INVALID_URL', `${label} must be an https URL`);
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('INVALID_URL', `${label} must be an https URL`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    fail('INVALID_URL', `${label} must be an https URL without credentials`);
  }
  return url.toString();
}

function requireText(value, label, max = 300) {
  const text = normalizeText(value);
  if (!text || text.length > max) fail('INVALID_FIELD', `${label} must be 1-${max} characters`);
  return text;
}

function validateLanguage(code, label = 'languageCode') {
  if (typeof code !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code)) {
    fail('INVALID_LANGUAGE', `${label} must be a BCP 47 style code such as en or hi-IN`);
  }
  return code;
}

/* ------------------------------------------------------------------- audit */

const GENESIS = '0000000000000000';

function appendAudit(t, type, opts, details = {}) {
  const prev = t.audit.length ? t.audit[t.audit.length - 1].hash : GENESIS;
  const event = {
    seq: t.audit.length + 1,
    at: nowIso(opts),
    type,
    actorId: opts && opts.actorId ? opts.actorId : 'anonymous',
    role: opts && opts.role ? opts.role : ROLES.PUBLIC,
    details,
    prevHash: prev,
  };
  event.hash = fingerprint(prev + '|' + JSON.stringify([event.seq, event.at, type, event.actorId, event.role, details]));
  t.audit.push(event);
}

/** Recomputes the audit chain. */
export function verifyAudit(t) {
  let prev = GENESIS;
  for (const e of t.audit) {
    const expected = fingerprint(prev + '|' + JSON.stringify([e.seq, e.at, e.type, e.actorId, e.role, e.details]));
    if (e.prevHash !== prev || e.hash !== expected) return { valid: false, brokenAt: e.seq };
    prev = e.hash;
  }
  return { valid: true, brokenAt: null };
}

export function exportAudit(t, opts = {}) {
  requireRole(opts, 'exportAudit');
  return {
    schemaVersion: SCHEMA_VERSION,
    hearingId: t.hearingId,
    version: t.version,
    chain: verifyAudit(t),
    events: clone(t.audit),
  };
}

/* --------------------------------------------------------------- redaction */

const REDACTION_RULES = [
  { type: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { type: 'pan', re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { type: 'id_number', re: /\b\d{4}[ -]\d{4}[ -]\d{4}\b|\b\d{12}\b/g },
  { type: 'phone', re: /(?:\+91[ -]?|\b0)?\b[6-9]\d{4}[ -]?\d{5}\b/g },
  { type: 'long_number', re: /\b\d{9,}\b/g },
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redacts personal data. Rule based; returns the redacted text and a count per type.
 * `protectedTerms` are exact names (for example of minors or complainants) the caller
 * wants removed.
 */
export function redactText(text, protectedTerms = []) {
  let out = normalizeText(text);
  const counts = {};
  const bump = (type) => {
    counts[type] = (counts[type] || 0) + 1;
  };
  for (const rule of REDACTION_RULES) {
    out = out.replace(rule.re, () => {
      bump(rule.type);
      return `[REDACTED:${rule.type}]`;
    });
  }
  const terms = [...new Set(protectedTerms.map(normalizeText).filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const term of terms) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu');
    out = out.replace(re, (_m, lead) => {
      bump('protected_term');
      return `${lead}[REDACTED:protected_term]`;
    });
  }
  return { text: out, counts };
}

/* --------------------------------------------------------- segment analysis */

function tokenize(text) {
  return (normalizeText(text).replace(/\[REDACTED:[a-z_]+\]/g, ' ').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)) || [];
}

function editDistanceAtMostOne(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) ? 1 : 2;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.slice(i) === l.slice(i + 1) ? 1 : 2;
}

function analyzeSegment(text, confidence, t) {
  const flags = [];
  const tokens = tokenize(text);
  const joined = ` ${tokens.join(' ')} `;
  if (confidence < t.lowConfidenceThreshold) {
    flags.push({
      code: FLAG_CODES.LOW_CONFIDENCE,
      needsReview: true,
      message: `engine confidence ${confidence.toFixed(2)} is below the ${t.lowConfidenceThreshold} threshold`,
    });
  }
  for (const entry of t.glossary) {
    const termTokens = tokenize(entry.term);
    if (!termTokens.length) continue;
    if (joined.includes(` ${termTokens.join(' ')} `)) {
      flags.push({
        code: FLAG_CODES.GLOSSARY_TERM,
        needsReview: true,
        term: entry.term,
        message: `contains the ${entry.kind} term "${entry.term}"; a human must confirm the spelling`,
      });
    } else if (termTokens.length === 1 && termTokens[0].length >= 5) {
      const near = tokens.find((tok) => tok !== termTokens[0] && editDistanceAtMostOne(tok, termTokens[0]) === 1);
      if (near) {
        flags.push({
          code: FLAG_CODES.POSSIBLE_TERM_MISMATCH,
          needsReview: true,
          term: entry.term,
          message: `"${near}" looks close to the ${entry.kind} term "${entry.term}"; suggestion only, a human decides`,
        });
      }
    }
  }
  if (/\d/.test(text)) {
    flags.push({
      code: FLAG_CODES.NUMERIC_CONTENT,
      needsReview: true,
      message: 'contains figures, dates or reference numbers that must be checked against the audio',
    });
  }
  const redaction = redactText(text, t.protectedTerms);
  const redactedCount = Object.values(redaction.counts).reduce((a, b) => a + b, 0);
  if (redactedCount) {
    flags.push({
      code: FLAG_CODES.PII_REDACTED,
      needsReview: false,
      message: `${redactedCount} personal data item(s) will be redacted in public output`,
    });
  }
  return flags;
}

function refreshFlags(seg, t) {
  const keepOverlap = seg.flags.filter((f) => f.code === FLAG_CODES.OVERLAP);
  seg.flags = [...analyzeSegment(seg.text, seg.confidence, t), ...keepOverlap];
}

function segmentNeedsReview(seg) {
  return seg.reviewStatus !== 'verified' && seg.flags.some((f) => f.needsReview);
}

/* --------------------------------------------------------------- lifecycle */

/**
 * Creates a transcript in DRAFT state. The hearing must carry an authorization
 * record (authority, reference, date): unauthorized recordings are not accepted.
 */
export function createTranscript(input = {}, opts = {}) {
  requireRole(opts, 'ingest');
  const actorId = requireActor(opts);
  const hearingId = input.hearingId;
  if (typeof hearingId !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(hearingId)) {
    fail('INVALID_FIELD', 'hearingId must be 3-64 characters of letters, digits, underscore or dash');
  }
  const jurisdiction = input.jurisdiction || {};
  const auth = input.authorization || {};
  if (!auth.authority || !auth.reference || !auth.authorizedAt) {
    fail('AUTHORIZATION_REQUIRED', 'authorization.authority, reference and authorizedAt are required');
  }
  const source = input.source || {};
  if (!SOURCE_PRECEDENCE.includes(source.kind)) {
    fail('INVALID_FIELD', `source.kind must be one of ${SOURCE_PRECEDENCE.join(', ')}`);
  }
  if (typeof input.audioRef !== 'string' || !/^[A-Za-z0-9:_./-]{3,200}$/.test(input.audioRef) || /^[a-z]+:\/\//i.test(input.audioRef)) {
    fail('INVALID_FIELD', 'audioRef must be an opaque id, not a URL and not audio content');
  }
  const retentionDays = input.retentionDays ?? LIMITS.defaultRetentionDays;
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > LIMITS.maxRetentionDays) {
    fail('INVALID_FIELD', `retentionDays must be an integer from 1 to ${LIMITS.maxRetentionDays}`);
  }
  const threshold = input.lowConfidenceThreshold ?? DEFAULT_LOW_CONFIDENCE_THRESHOLD;
  if (typeof threshold !== 'number' || threshold <= 0 || threshold > 1) {
    fail('INVALID_FIELD', 'lowConfidenceThreshold must be a number in (0, 1]');
  }
  const glossary = (input.glossary || []).map((g) => ({
    term: requireText(g.term, 'glossary term', 80),
    kind: g.kind === 'name' ? 'name' : 'legal',
  }));
  const sessionDate = parseInstant(input.sessionDate, 'sessionDate');
  const effectiveDate = parseInstant(input.effectiveDate ?? input.sessionDate, 'effectiveDate');
  const t = {
    schemaVersion: SCHEMA_VERSION,
    hearingId,
    title: requireText(input.title, 'title', 200),
    jurisdiction: {
      state: requireText(jurisdiction.state, 'jurisdiction.state', 80),
      body: requireText(jurisdiction.body, 'jurisdiction.body', 120),
    },
    authorization: {
      authority: requireText(auth.authority, 'authorization.authority', 120),
      reference: requireText(auth.reference, 'authorization.reference', 120),
      authorizedAt: new Date(parseInstant(auth.authorizedAt, 'authorization.authorizedAt')).toISOString(),
    },
    source: {
      url: validateHttpsUrl(source.url, 'source.url'),
      kind: source.kind,
      retrievedAt: new Date(parseInstant(source.retrievedAt, 'source.retrievedAt')).toISOString(),
    },
    languageCode: validateLanguage(input.languageCode),
    audioRef: input.audioRef,
    sessionDate: new Date(sessionDate).toISOString().slice(0, 10),
    effectiveDate: new Date(effectiveDate).toISOString().slice(0, 10),
    publishNotBefore: input.publishNotBefore ? new Date(parseInstant(input.publishNotBefore, 'publishNotBefore')).toISOString() : null,
    retentionDays,
    lowConfidenceThreshold: threshold,
    glossary,
    protectedTerms: (input.protectedTerms || []).map((x) => requireText(x, 'protected term', 80)),
    createdAt: nowIso(opts),
    version: 1,
    state: STATES.DRAFT,
    engine: null,
    editors: [actorId],
    segments: [],
    warnings: [],
    translations: {},
    requests: [],
    snapshots: [],
    audit: [],
  };
  if (new Date(t.authorization.authorizedAt).getTime() > parseInstant(t.sessionDate, 'sessionDate') + 86400000) {
    fail('AUTHORIZATION_REQUIRED', 'authorization must be dated on or before the hearing session');
  }
  appendAudit(t, 'transcript_created', { ...opts, actorId }, {
    hearingId,
    sourceKind: t.source.kind,
    authorizationRef: fingerprint(t.authorization.reference),
  });
  return t;
}

function assertState(t, allowed, action) {
  if (!allowed.includes(t.state)) fail('INVALID_STATE', `${action} is not allowed while the transcript is ${t.state}`);
}

/**
 * Normalizes and appends machine segments. Segments must be ordered by start time;
 * overlaps with the previous segment are kept but flagged. Invalid input is rejected
 * as a whole so a partial transcript is never stored.
 */
export function ingestSegments(transcript, segments, opts = {}) {
  requireRole(opts, 'ingest');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.DRAFT], 'ingestSegments');
  if (!Array.isArray(segments) || !segments.length) fail('INVALID_FIELD', 'segments must be a non-empty array');
  if (t.segments.length + segments.length > LIMITS.maxSegments) fail('TOO_LARGE', `at most ${LIMITS.maxSegments} segments`);
  const engine = opts.engine || {};
  const engineName = requireText(engine.name, 'engine.name', 80);
  const engineVersion = requireText(engine.version, 'engine.version', 40);
  if (t.engine && (t.engine.name !== engineName || t.engine.version !== engineVersion)) {
    fail('ENGINE_MISMATCH', 'all segments of one transcript must come from the same engine and version');
  }
  const added = [];
  let prev = t.segments.length ? t.segments[t.segments.length - 1] : null;
  segments.forEach((raw, i) => {
    const where = `segment ${i}`;
    if (!raw || typeof raw !== 'object') fail('INVALID_SEGMENT', `${where} must be an object`);
    const { startMs, endMs, confidence } = raw;
    if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < 0 || endMs <= startMs) {
      fail('INVALID_SEGMENT', `${where} needs integer startMs >= 0 and endMs > startMs`);
    }
    if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
      fail('INVALID_SEGMENT', `${where} confidence must be a number from 0 to 1`);
    }
    if (prev && startMs < prev.startMs) fail('INVALID_SEGMENT', `${where} starts before the previous segment`);
    const text = normalizeText(raw.text);
    if (!text || text.length > LIMITS.maxSegmentChars) {
      fail('INVALID_SEGMENT', `${where} text must be 1-${LIMITS.maxSegmentChars} characters`);
    }
    const speaker = raw.speaker === undefined ? 'Speaker' : normalizeText(raw.speaker);
    if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(speaker)) fail('INVALID_SEGMENT', `${where} speaker label must be a role label of 1-40 safe characters`);
    const index = t.segments.length + added.length;
    const seg = {
      id: 's' + fingerprint(`${t.hearingId}|${index}|${startMs}`).slice(0, 8),
      index,
      startMs,
      endMs,
      speaker,
      rawText: text,
      text,
      confidence,
      rev: 0,
      reviewStatus: 'unreviewed',
      flags: [],
      revisions: [],
    };
    refreshFlags(seg, t);
    if (prev && startMs < prev.endMs) {
      seg.flags.push({ code: FLAG_CODES.OVERLAP, needsReview: false, message: 'overlaps the previous segment; check speaker attribution' });
    }
    added.push(seg);
    prev = seg;
  });
  t.segments.push(...added);
  t.engine = { name: engineName, version: engineVersion };
  if (!t.editors.includes(actorId)) t.editors.push(actorId);
  appendAudit(t, 'segments_ingested', { ...opts, actorId }, {
    count: added.length,
    engine: `${engineName}@${engineVersion}`,
    flagged: added.filter(segmentNeedsReview).length,
  });
  return t;
}

function findSegment(t, segmentId) {
  const seg = t.segments.find((s) => s.id === segmentId);
  if (!seg) fail('NOT_FOUND', 'segment not found');
  return seg;
}

function reopenIfNeeded(t, opts) {
  if (t.state === STATES.APPROVED || t.state === STATES.PUBLISHED) {
    t.version += 1;
    t.state = STATES.IN_REVIEW;
    t.editors = [];
    appendAudit(t, 'version_reopened', opts, { version: t.version });
  }
}

/**
 * Human correction of one segment. The previous text is kept as a revision. A
 * correction after approval or publication opens a new version; the published
 * snapshot stays public until the new version is published.
 */
export function correctSegment(transcript, segmentId, newText, opts = {}) {
  requireRole(opts, 'correct');
  const actorId = requireActor(opts);
  const reason = requireText(opts.reason, 'reason', LIMITS.maxNoteChars);
  const t = clone(transcript);
  assertState(t, [STATES.DRAFT, STATES.IN_REVIEW, STATES.APPROVED, STATES.PUBLISHED], 'correctSegment');
  const text = normalizeText(newText);
  if (!text || text.length > LIMITS.maxSegmentChars) fail('INVALID_FIELD', `text must be 1-${LIMITS.maxSegmentChars} characters`);
  const seg = findSegment(t, segmentId);
  const call = { ...opts, actorId };
  reopenIfNeeded(t, call);
  seg.revisions.push({ rev: seg.rev, text: seg.text, actorId, role: opts.role, at: nowIso(opts), reason: redactText(reason, t.protectedTerms).text });
  seg.rev += 1;
  seg.text = text;
  seg.reviewStatus = 'verified';
  refreshFlags(seg, t);
  if (!t.editors.includes(actorId)) t.editors.push(actorId);
  appendAudit(t, 'segment_corrected', call, { segmentId, rev: seg.rev, textHash: fingerprint(text) });
  return t;
}

/** A human confirms an unchanged segment against the audio. */
export function verifySegment(transcript, segmentId, opts = {}) {
  requireRole(opts, 'correct');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.DRAFT, STATES.IN_REVIEW], 'verifySegment');
  const seg = findSegment(t, segmentId);
  seg.reviewStatus = 'verified';
  if (!t.editors.includes(actorId)) t.editors.push(actorId);
  appendAudit(t, 'segment_verified', { ...opts, actorId }, { segmentId, rev: seg.rev });
  return t;
}

/** Segments that still need a human check, with the reasons. */
export function listReviewQueue(transcript) {
  return transcript.segments
    .filter(segmentNeedsReview)
    .map((s) => ({
      segmentId: s.id,
      startMs: s.startMs,
      reasons: s.flags.filter((f) => f.needsReview).map((f) => ({ code: f.code, message: f.message, term: f.term })),
    }));
}

export function submitForReview(transcript, opts = {}) {
  requireRole(opts, 'submitForReview');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.DRAFT], 'submitForReview');
  if (!t.segments.length) fail('INVALID_STATE', 'a transcript without segments cannot be reviewed');
  t.state = STATES.IN_REVIEW;
  appendAudit(t, 'submitted_for_review', { ...opts, actorId }, { segments: t.segments.length });
  return t;
}

/**
 * Approves a reviewed transcript. Every flagged segment must be human verified, and
 * unless `requireFourEyes` is false the approver must not have edited this version.
 */
export function approveTranscript(transcript, opts = {}) {
  requireRole(opts, 'approve');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.IN_REVIEW], 'approveTranscript');
  const pending = t.segments.filter(segmentNeedsReview);
  if (pending.length) {
    fail('REVIEW_INCOMPLETE', `${pending.length} flagged segment(s) still need human verification`);
  }
  if (opts.requireFourEyes !== false && t.editors.includes(actorId)) {
    fail('FOUR_EYES', 'the approver must be a different person from everyone who edited this version');
  }
  t.state = STATES.APPROVED;
  appendAudit(t, 'transcript_approved', { ...opts, actorId }, { version: t.version });
  return t;
}

function confidenceBand(seg, threshold) {
  if (seg.reviewStatus === 'verified') return 'human_verified';
  if (seg.confidence >= 0.95) return 'high';
  return seg.confidence >= threshold ? 'medium' : 'low';
}

/**
 * Publishes an approved transcript as a frozen, redacted snapshot. Machine
 * translations that were not human reviewed, or whose source segment changed, are
 * withheld and counted.
 */
export function publishTranscript(transcript, opts = {}) {
  requireRole(opts, 'publish');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.APPROVED], 'publishTranscript');
  const at = nowIso(opts);
  const atMs = Date.parse(at);
  if (t.publishNotBefore && atMs < Date.parse(t.publishNotBefore)) {
    fail('EMBARGO', `publication is not allowed before ${t.publishNotBefore}`);
  }
  if (atMs < parseInstant(t.effectiveDate, 'effectiveDate')) {
    fail('NOT_EFFECTIVE', `the record is not effective before ${t.effectiveDate}`);
  }
  const redactionSummary = {};
  const segments = t.segments.map((seg) => {
    const r = redactText(seg.text, t.protectedTerms);
    for (const [k, v] of Object.entries(r.counts)) redactionSummary[k] = (redactionSummary[k] || 0) + v;
    return {
      id: seg.id,
      startMs: seg.startMs,
      endMs: seg.endMs,
      speaker: redactText(seg.speaker, t.protectedTerms).text,
      text: r.text,
      confidenceBand: confidenceBand(seg, t.lowConfidenceThreshold),
      humanVerified: seg.reviewStatus === 'verified',
    };
  });
  const translations = {};
  let withheld = 0;
  for (const [lang, tr] of Object.entries(t.translations)) {
    const entries = {};
    for (const seg of t.segments) {
      const e = tr.entries[seg.id];
      if (!e) continue;
      const fresh = e.sourceRev === seg.rev;
      const approved = tr.translator.kind === 'human' || e.reviewed;
      if (fresh && approved) entries[seg.id] = redactText(e.text, t.protectedTerms).text;
      else withheld += 1;
    }
    if (Object.keys(entries).length) {
      translations[lang] = {
        translator: { kind: tr.translator.kind, name: tr.translator.name, version: tr.translator.version },
        machineAssisted: tr.translator.kind === 'machine',
        entries,
      };
    }
  }
  const snapshot = {
    version: t.version,
    publishedAt: at,
    effectiveDate: t.effectiveDate,
    withdrawn: null,
    contentHash: fingerprint(JSON.stringify([segments, translations])),
    segments,
    translations,
    withheldTranslations: withheld,
    redactionSummary,
  };
  t.snapshots.push(snapshot);
  t.state = STATES.PUBLISHED;
  appendAudit(t, 'transcript_published', { ...opts, actorId }, {
    version: t.version,
    contentHash: snapshot.contentHash,
    withheldTranslations: withheld,
  });
  return t;
}

/** Withdraws every published snapshot; the public view then shows a notice only. */
export function withdrawTranscript(transcript, opts = {}) {
  requireRole(opts, 'withdraw');
  const actorId = requireActor(opts);
  const reason = requireText(opts.reason, 'reason', LIMITS.maxNoteChars);
  const t = clone(transcript);
  if (!t.snapshots.length) fail('INVALID_STATE', 'nothing has been published');
  const at = nowIso(opts);
  for (const s of t.snapshots) if (!s.withdrawn) s.withdrawn = { at, reason: redactText(reason, t.protectedTerms).text };
  t.state = STATES.WITHDRAWN;
  appendAudit(t, 'transcript_withdrawn', { ...opts, actorId }, { snapshots: t.snapshots.length });
  return t;
}

/* ------------------------------------------------------------ translations */

/**
 * Attaches a translation. `translator.kind` is `machine` or `human`. Machine output
 * stays withheld from the public view until reviewTranslation marks it reviewed.
 */
export function attachTranslation(transcript, input = {}, opts = {}) {
  requireRole(opts, 'translate');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  assertState(t, [STATES.DRAFT, STATES.IN_REVIEW, STATES.APPROVED, STATES.PUBLISHED], 'attachTranslation');
  const lang = validateLanguage(input.languageCode);
  if (lang === t.languageCode) fail('INVALID_LANGUAGE', 'a translation must use a different language from the source');
  const tr = input.translator || {};
  if (tr.kind !== 'machine' && tr.kind !== 'human') fail('INVALID_FIELD', 'translator.kind must be machine or human');
  if (!Array.isArray(input.segments) || !input.segments.length) fail('INVALID_FIELD', 'segments must be a non-empty array');
  const target = t.translations[lang] || {
    translator: { kind: tr.kind, name: requireText(tr.name, 'translator.name', 80), version: requireText(tr.version, 'translator.version', 40) },
    entries: {},
  };
  if (target.translator.kind !== tr.kind) fail('INVALID_FIELD', 'cannot mix machine and human translators for one language');
  const reopen = { ...opts, actorId };
  reopenIfNeeded(t, reopen);
  for (const item of input.segments) {
    const seg = findSegment(t, item && item.segmentId);
    const text = normalizeText(item.text);
    if (!text || text.length > LIMITS.maxSegmentChars * 2) fail('INVALID_FIELD', 'translated text has an invalid length');
    target.entries[seg.id] = { text, sourceRev: seg.rev, reviewed: tr.kind === 'human' };
  }
  t.translations[lang] = target;
  appendAudit(t, 'translation_attached', reopen, { languageCode: lang, kind: tr.kind, count: input.segments.length });
  return t;
}

/** A human marks machine translation entries as reviewed (all current ones by default). */
export function reviewTranslation(transcript, languageCode, opts = {}) {
  requireRole(opts, 'translate');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  const tr = t.translations[languageCode];
  if (!tr) fail('NOT_FOUND', 'translation not found');
  const ids = opts.segmentIds || Object.keys(tr.entries);
  let count = 0;
  for (const id of ids) {
    const seg = findSegment(t, id);
    const e = tr.entries[id];
    if (e && e.sourceRev === seg.rev && !e.reviewed) {
      e.reviewed = true;
      count += 1;
    }
  }
  appendAudit(t, 'translation_reviewed', { ...opts, actorId }, { languageCode, count });
  return t;
}

/** Entries whose source segment was corrected after translation. */
export function listStaleTranslations(transcript) {
  const out = [];
  for (const [lang, tr] of Object.entries(transcript.translations)) {
    for (const seg of transcript.segments) {
      const e = tr.entries[seg.id];
      if (e && e.sourceRev !== seg.rev) out.push({ languageCode: lang, segmentId: seg.id });
    }
  }
  return out;
}

/* ------------------------------------------- correction and appeal requests */

/**
 * Anyone can file a correction request or an appeal (for example against a redaction
 * or a withdrawal). The note is redacted at intake and no contact data is stored.
 */
export function fileRequest(transcript, input = {}, opts = {}) {
  const t = clone(transcript);
  if (opts.actorId !== undefined) requireActor(opts);
  if (!['correction', 'appeal'].includes(input.kind)) fail('INVALID_FIELD', 'kind must be correction or appeal');
  if (input.segmentId !== undefined && input.segmentId !== null) findSegment(t, input.segmentId);
  const note = normalizeText(input.note);
  if (!note || note.length > LIMITS.maxNoteChars) fail('INVALID_FIELD', `note must be 1-${LIMITS.maxNoteChars} characters`);
  const redactedNote = redactText(note, t.protectedTerms).text;
  const suggested = input.suggestedText === undefined ? null : redactText(input.suggestedText, t.protectedTerms).text.slice(0, LIMITS.maxSegmentChars);
  const open = t.requests.filter((r) => r.status === 'open');
  if (open.length >= LIMITS.maxOpenRequests) fail('RATE_LIMITED', 'too many open requests for this transcript');
  const key = fingerprint(`${input.kind}|${input.segmentId || ''}|${redactedNote.toLowerCase()}`);
  if (open.some((r) => r.key === key)) fail('DUPLICATE', 'an identical open request already exists');
  const request = {
    id: 'r' + (t.requests.length + 1),
    key,
    kind: input.kind,
    segmentId: input.segmentId || null,
    note: redactedNote,
    suggestedText: suggested,
    status: 'open',
    filedAt: nowIso(opts),
    resolution: null,
  };
  t.requests.push(request);
  appendAudit(t, 'request_filed', { ...opts, actorId: opts.actorId || 'anonymous', role: ROLES.PUBLIC }, {
    requestId: request.id,
    kind: request.kind,
    segmentId: request.segmentId,
  });
  return t;
}

/**
 * Resolves a request. A reason is mandatory. Appeals need an administrator.
 * `apply: true` on an accepted correction applies the suggested text as a human
 * correction by the resolver.
 */
export function resolveRequest(transcript, requestId, decision, opts = {}) {
  let t = clone(transcript);
  const request = t.requests.find((r) => r.id === requestId);
  if (!request) fail('NOT_FOUND', 'request not found');
  requireRole(opts, request.kind === 'appeal' ? 'resolveAppeal' : 'resolveRequest');
  const actorId = requireActor(opts);
  if (request.status !== 'open') fail('INVALID_STATE', 'request is already resolved');
  if (!['accepted', 'rejected', 'needs_info'].includes(decision)) fail('INVALID_FIELD', 'decision must be accepted, rejected or needs_info');
  const reason = requireText(opts.reason, 'reason', LIMITS.maxNoteChars);
  const redactedReason = redactText(reason, t.protectedTerms).text;
  if (opts.apply) {
    if (decision !== 'accepted' || !request.suggestedText || !request.segmentId) {
      fail('INVALID_FIELD', 'apply needs an accepted request with a segment and suggested text');
    }
    t = correctSegment(t, request.segmentId, request.suggestedText, { ...opts, reason: `request ${request.id}: ${redactedReason}` });
  }
  const target = t.requests.find((r) => r.id === requestId);
  target.status = decision === 'needs_info' ? 'open' : decision;
  target.resolution = { decision, reason: redactedReason, at: nowIso(opts), role: opts.role, applied: Boolean(opts.apply) };
  appendAudit(t, 'request_resolved', { ...opts, actorId }, { requestId, decision, applied: Boolean(opts.apply) });
  return t;
}

/* --------------------------------------------------------------- retention */

/**
 * Purges restricted data after the retention window: the raw machine text, prior
 * revision text and resolved request notes. Public snapshots are not touched.
 */
export function applyRetention(transcript, opts = {}) {
  requireRole(opts, 'applyRetention');
  const actorId = requireActor(opts);
  const t = clone(transcript);
  const cutoff = Date.parse(nowIso(opts)) - t.retentionDays * 86400000;
  let purged = 0;
  if (Date.parse(t.createdAt) <= cutoff) {
    for (const seg of t.segments) {
      if (seg.rawText !== null) {
        seg.rawText = null;
        purged += 1;
      }
      for (const rev of seg.revisions) {
        if (rev.text !== null) {
          rev.text = null;
          purged += 1;
        }
      }
    }
  }
  for (const r of t.requests) {
    if (r.status !== 'open' && Date.parse(r.filedAt) <= cutoff && r.note !== '[purged]') {
      r.note = '[purged]';
      r.suggestedText = null;
      purged += 1;
    }
  }
  appendAudit(t, 'retention_applied', { ...opts, actorId }, { purged, retentionDays: t.retentionDays });
  return t;
}

/* -------------------------------------------------------------------- views */

/** Restricted working view for staff roles. */
export function getRestrictedView(transcript, opts = {}) {
  requireRole(opts, 'viewRestricted');
  return clone(transcript);
}

/**
 * Public view built only from the latest published snapshot effective at `asOf`.
 * Returns null when nothing is public. A withdrawn record returns a notice, no text.
 */
export function getPublicView(transcript, opts = {}) {
  const asOfMs = Date.parse(nowIso({ now: opts.asOf }));
  const candidates = transcript.snapshots
    .filter((s) => Date.parse(s.publishedAt) <= asOfMs && Date.parse(s.effectiveDate) <= asOfMs)
    .filter((s) => opts.version === undefined || s.version === opts.version)
    .sort((a, b) => a.version - b.version);
  const snap = candidates[candidates.length - 1];
  if (!snap) return null;
  const base = {
    schemaVersion: SCHEMA_VERSION,
    hearingId: transcript.hearingId,
    title: transcript.title,
    jurisdiction: clone(transcript.jurisdiction),
    languageCode: transcript.languageCode,
    version: snap.version,
    publishedAt: snap.publishedAt,
    effectiveDate: snap.effectiveDate,
    source: { url: transcript.source.url, kind: transcript.source.kind, retrievedAt: transcript.source.retrievedAt },
    authorization: { authority: transcript.authorization.authority, reference: transcript.authorization.reference },
    audioAccess: { audioRef: transcript.audioRef, note: 'The original audio remains the primary record; use each segment start time to jump to it.' },
    limitations: [...MODEL_LIMITATIONS],
    correctionPath: {
      correction: 'File a correction request for the segment; a reviewer resolves it and records a reason.',
      appeal: 'If a correction is rejected or content is redacted or withdrawn in error, file an appeal; an administrator decides.',
    },
    history: transcript.snapshots.map((s) => ({ version: s.version, publishedAt: s.publishedAt, withdrawn: Boolean(s.withdrawn) })),
    correctionPending: transcript.version > snap.version && transcript.state !== STATES.WITHDRAWN,
  };
  if (snap.withdrawn) {
    return { ...base, state: STATES.WITHDRAWN, withdrawn: { at: snap.withdrawn.at, reason: snap.withdrawn.reason }, segments: [], translations: {} };
  }
  return {
    ...base,
    state: STATES.PUBLISHED,
    contentHash: snap.contentHash,
    segments: clone(snap.segments),
    translations: clone(snap.translations),
    withheldTranslations: snap.withheldTranslations,
    redactionSummary: clone(snap.redactionSummary),
  };
}

/** Explainable transcript-level confidence summary. */
export function summarizeConfidence(transcript) {
  const segs = transcript.segments;
  if (!segs.length) return { segmentCount: 0, meanConfidence: null, minConfidence: null, lowConfidenceShare: 0, needsReviewCount: 0, uncertainty: 'unknown', explanation: ['no segments'] };
  const round = (n) => Math.round(n * 1000) / 1000;
  const mean = segs.reduce((a, s) => a + s.confidence, 0) / segs.length;
  const low = segs.filter((s) => s.confidence < transcript.lowConfidenceThreshold).length;
  const needs = segs.filter(segmentNeedsReview).length;
  const share = low / segs.length;
  let uncertainty = 'low';
  if (share > 0.25 || mean < 0.8) uncertainty = 'high';
  else if (share > 0.1 || mean < 0.9 || needs > 0) uncertainty = 'medium';
  const explanation = [
    `mean engine confidence ${round(mean)}`,
    `${low} of ${segs.length} segments below the ${transcript.lowConfidenceThreshold} threshold`,
    `${needs} segment(s) still need human verification`,
  ];
  return {
    segmentCount: segs.length,
    meanConfidence: round(mean),
    minConfidence: round(Math.min(...segs.map((s) => s.confidence))),
    lowConfidenceShare: round(share),
    needsReviewCount: needs,
    uncertainty,
    explanation,
  };
}

/* ------------------------------------------------------------------- search */

/** Builds a JSON-serializable index from a public view. Redaction markers are not indexed. */
export function buildSearchIndex(publicView, opts = {}) {
  if (!publicView || publicView.state !== STATES.PUBLISHED) fail('NOT_PUBLIC', 'a published public view is required');
  const lang = opts.languageCode;
  let texts;
  let languageCode = publicView.languageCode;
  if (lang && lang !== publicView.languageCode) {
    const tr = publicView.translations[lang];
    if (!tr) fail('NOT_FOUND', 'no published translation for that language');
    texts = tr.entries;
    languageCode = lang;
  }
  const segments = [];
  const tokens = Object.create(null);
  for (const seg of publicView.segments) {
    const text = texts ? texts[seg.id] : seg.text;
    if (!text) continue;
    const idx = segments.length;
    segments.push({ id: seg.id, startMs: seg.startMs, endMs: seg.endMs, text });
    for (const tok of new Set(tokenize(text))) (tokens[tok] ||= []).push(idx);
  }
  return { languageCode, segments, tokens: Object.fromEntries(Object.entries(tokens)) };
}

/**
 * AND search over the index. Results are ordered by start time and carry timestamps so
 * a viewer can jump to the audio. The query is never evaluated as a pattern.
 */
export function searchIndex(index, query, opts = {}) {
  const q = normalizeText(query);
  if (!q || q.length > LIMITS.maxQueryChars) fail('INVALID_FIELD', `query must be 1-${LIMITS.maxQueryChars} characters`);
  const limit = Math.min(Math.max(1, Math.trunc(opts.limit ?? 20) || 20), LIMITS.maxSearchLimit);
  const terms = [...new Set(tokenize(q))];
  if (!terms.length) return { query: q, total: 0, hits: [] };
  let ids = null;
  for (const term of terms) {
    const list = Object.prototype.hasOwnProperty.call(index.tokens, term) ? index.tokens[term] : [];
    ids = ids === null ? new Set(list) : new Set(list.filter((i) => ids.has(i)));
    if (!ids.size) break;
  }
  const ordered = [...ids].sort((a, b) => a - b);
  return {
    query: q,
    total: ordered.length,
    hits: ordered.slice(0, limit).map((i) => ({ ...index.segments[i] })),
  };
}

/* ------------------------------------------------------------------ captions */

function pad(n, w) {
  return String(n).padStart(w, '0');
}

export function formatTimestamp(ms, separator = '.') {
  const total = Math.max(0, Math.trunc(ms));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}${separator}${pad(total % 1000, 3)}`;
}

function wrapLines(text, maxChars) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function buildCues(publicView, opts) {
  if (!publicView || publicView.state !== STATES.PUBLISHED) fail('NOT_PUBLIC', 'captions can only be built from a published public view');
  const maxChars = Math.min(Math.max(10, opts.maxLineChars ?? 42), 100);
  const maxLines = Math.min(Math.max(1, opts.maxLines ?? 2), 4);
  const lang = opts.languageCode;
  let texts = null;
  if (lang && lang !== publicView.languageCode) {
    const tr = publicView.translations[lang];
    if (!tr) fail('NOT_FOUND', 'no published translation for that language');
    texts = tr.entries;
  }
  const cues = [];
  for (const seg of publicView.segments) {
    const body = texts ? texts[seg.id] : seg.text;
    if (!body) continue;
    const prefixed = opts.includeSpeaker === false ? body : `${seg.speaker}: ${body}`;
    const lines = wrapLines(prefixed, maxChars);
    const groups = [];
    for (let i = 0; i < lines.length; i += maxLines) groups.push(lines.slice(i, i + maxLines));
    const chars = groups.map((g) => g.join(' ').length);
    const totalChars = chars.reduce((a, b) => a + b, 0) || 1;
    const duration = seg.endMs - seg.startMs;
    let cursor = seg.startMs;
    let consumed = 0;
    groups.forEach((g, gi) => {
      consumed += chars[gi];
      const end = gi === groups.length - 1 ? seg.endMs : seg.startMs + Math.round((duration * consumed) / totalChars);
      cues.push({ id: seg.id + (groups.length > 1 ? `-${gi + 1}` : ''), startMs: cursor, endMs: Math.max(end, cursor + 1), lines: g });
      cursor = end;
    });
  }
  return cues;
}

function escapeCue(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** WebVTT captions from a published public view (source language or a translation). */
export function toWebVtt(publicView, opts = {}) {
  const lang = opts.languageCode || publicView.languageCode;
  const cues = buildCues(publicView, opts);
  const out = ['WEBVTT', 'Kind: captions', `Language: ${lang}`, '', `NOTE hearing ${publicView.hearingId} version ${publicView.version}; machine assisted transcript, see published limitations`, ''];
  for (const c of cues) {
    out.push(c.id, `${formatTimestamp(c.startMs)} --> ${formatTimestamp(c.endMs)}`, ...c.lines.map(escapeCue), '');
  }
  return out.join('\n');
}

/** SRT captions from a published public view. Cue text is plain, tags are escaped. */
export function toSrt(publicView, opts = {}) {
  const cues = buildCues(publicView, opts);
  const out = [];
  cues.forEach((c, i) => {
    out.push(String(i + 1), `${formatTimestamp(c.startMs, ',')} --> ${formatTimestamp(c.endMs, ',')}`, ...c.lines.map(escapeCue), '');
  });
  return out.join('\n');
}

/* ------------------------------------------------ source conflict resolution */

/**
 * Chooses the authoritative transcript among several records of one hearing.
 *
 * Rules, in order: withdrawn records and records not yet effective at `asOf` are
 * excluded; a higher source kind wins (official record, then human reviewed, then
 * ASR draft); then the later effective date; then the higher version; then the id.
 * When two records of the same top kind and date disagree in content, the choice is
 * flagged as a conflict that needs human review. The result is advisory.
 */
export function resolveSources(candidates, opts = {}) {
  if (!Array.isArray(candidates)) fail('INVALID_FIELD', 'candidates must be an array');
  const asOfMs = Date.parse(nowIso({ now: opts.asOf }));
  const excluded = [];
  const live = [];
  for (const c of candidates) {
    if (!SOURCE_PRECEDENCE.includes(c.kind)) {
      excluded.push({ id: c.id, reason: 'unknown source kind' });
    } else if (c.withdrawn || c.state === STATES.WITHDRAWN) {
      excluded.push({ id: c.id, reason: 'withdrawn' });
    } else if (parseInstant(c.effectiveDate, 'effectiveDate') > asOfMs) {
      excluded.push({ id: c.id, reason: 'not yet effective' });
    } else {
      live.push(c);
    }
  }
  const ranked = [...live].sort((a, b) => {
    const k = SOURCE_PRECEDENCE.indexOf(a.kind) - SOURCE_PRECEDENCE.indexOf(b.kind);
    if (k) return k;
    const d = parseInstant(b.effectiveDate, 'effectiveDate') - parseInstant(a.effectiveDate, 'effectiveDate');
    if (d) return d;
    const v = (b.version || 0) - (a.version || 0);
    if (v) return v;
    return String(a.id).localeCompare(String(b.id));
  });
  const selected = ranked[0] || null;
  const conflicts = [];
  if (selected) {
    const peers = ranked.filter((c) => c.kind === selected.kind && c.effectiveDate === selected.effectiveDate && c.id !== selected.id && c.contentHash && selected.contentHash && c.contentHash !== selected.contentHash);
    if (peers.length) {
      conflicts.push({ ids: [selected.id, ...peers.map((p) => p.id)], reason: 'same source kind and effective date but different content' });
    }
  }
  return {
    selected: selected ? selected.id : null,
    ranked: ranked.map((c) => c.id),
    excluded,
    conflicts,
    requiresHumanReview: conflicts.length > 0 || !selected,
    explanation: selected
      ? `selected ${selected.id} (${selected.kind}, effective ${selected.effectiveDate}, version ${selected.version || 0})`
      : 'no effective, non-withdrawn record is available',
  };
}
