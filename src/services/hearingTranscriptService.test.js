import { describe, it, expect } from 'vitest';
import {
  ROLES,
  STATES,
  LIMITS,
  FLAG_CODES,
  MODEL_LIMITATIONS,
  TranscriptError,
  fingerprint,
  normalizeText,
  redactText,
  createTranscript,
  ingestSegments,
  correctSegment,
  verifySegment,
  listReviewQueue,
  submitForReview,
  approveTranscript,
  publishTranscript,
  withdrawTranscript,
  attachTranslation,
  reviewTranslation,
  listStaleTranslations,
  fileRequest,
  resolveRequest,
  applyRetention,
  getRestrictedView,
  getPublicView,
  summarizeConfidence,
  buildSearchIndex,
  searchIndex,
  formatTimestamp,
  toWebVtt,
  toSrt,
  verifyAudit,
  exportAudit,
  resolveSources,
} from './hearingTranscriptService.js';

// All fixtures below are SYNTHETIC. The hearing, the authority, the reference numbers,
// the people and the "engine" do not exist. No real record is represented.

const CLERK = { actorId: 'clerk-1', role: ROLES.CLERK, now: '2026-12-01T10:00:00Z' };
const CLERK2 = { actorId: 'clerk-2', role: ROLES.CLERK, now: '2026-12-01T11:00:00Z' };
const REVIEWER = { actorId: 'rev-1', role: ROLES.REVIEWER, now: '2026-12-02T10:00:00Z' };
const ADMIN = { actorId: 'adm-1', role: ROLES.ADMIN, now: '2026-12-03T10:00:00Z' };
const ENGINE = { name: 'synthetic-asr', version: '0.0.1' };

function baseInput(over = {}) {
  return {
    hearingId: 'hear-demo-001',
    title: 'Synthetic ward budget hearing',
    jurisdiction: { state: 'Demo State', body: 'Demo Municipal Council' },
    authorization: { authority: 'Demo Council Secretary', reference: 'DEMO/AUTH/001', authorizedAt: '2026-11-20' },
    source: { url: 'https://example.invalid/demo/hearing-001', kind: 'asr_draft', retrievedAt: '2026-12-01T09:00:00Z' },
    languageCode: 'en',
    audioRef: 'audio:demo/hearing-001',
    sessionDate: '2026-11-28',
    effectiveDate: '2026-11-28',
    glossary: [
      { term: 'Chairperson Quillfeather', kind: 'name' },
      { term: 'ultra vires', kind: 'legal' },
      { term: 'amendment', kind: 'legal' },
    ],
    protectedTerms: ['Wren Alderglade'],
    ...over,
  };
}

const SEGS = [
  { startMs: 0, endMs: 4000, text: 'The hearing is now open.', confidence: 0.98, speaker: 'Chair' },
  { startMs: 4000, endMs: 9000, text: 'We will take comments on the drainage proposal.', confidence: 0.96, speaker: 'Chair' },
  { startMs: 9000, endMs: 15000, text: 'The budget line is 4500 for repairs.', confidence: 0.97, speaker: 'Speaker 1' },
  { startMs: 15000, endMs: 20000, text: 'I think this is ultra vires of the council.', confidence: 0.9, speaker: 'Speaker 2' },
  { startMs: 20000, endMs: 24000, text: 'my naim is hard to hear here', confidence: 0.6, speaker: 'Speaker 2' },
];

function draft(over, segs = SEGS) {
  const t = createTranscript(baseInput(over), CLERK);
  return ingestSegments(t, segs, { ...CLERK, engine: ENGINE });
}

function reviewedAll(t) {
  let cur = t;
  for (const item of listReviewQueue(cur)) cur = verifySegment(cur, item.segmentId, CLERK);
  return cur;
}

function published(over, segs) {
  let t = reviewedAll(draft(over, segs));
  t = submitForReview(t, CLERK);
  t = approveTranscript(t, REVIEWER);
  return publishTranscript(t, { ...REVIEWER, now: '2026-12-04T10:00:00Z' });
}

const code = (fn) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TranscriptError);
    return e.code;
  }
  return null;
};

describe('createTranscript', () => {
  it('creates a draft with audit event and provenance', () => {
    const t = createTranscript(baseInput(), CLERK);
    expect(t.state).toBe(STATES.DRAFT);
    expect(t.version).toBe(1);
    expect(t.source.kind).toBe('asr_draft');
    expect(t.audit).toHaveLength(1);
    expect(verifyAudit(t).valid).toBe(true);
  });

  it('refuses hearings without authorization', () => {
    expect(code(() => createTranscript(baseInput({ authorization: {} }), CLERK))).toBe('AUTHORIZATION_REQUIRED');
    expect(code(() => createTranscript(baseInput({ authorization: { authority: 'a', reference: 'b', authorizedAt: '2026-12-30' } }), CLERK))).toBe('AUTHORIZATION_REQUIRED');
  });

  it('rejects unsafe urls, audio urls and bad ids', () => {
    expect(code(() => createTranscript(baseInput({ source: { ...baseInput().source, url: 'javascript:alert(1)' } }), CLERK))).toBe('INVALID_URL');
    expect(code(() => createTranscript(baseInput({ source: { ...baseInput().source, url: 'http://example.invalid/x' } }), CLERK))).toBe('INVALID_URL');
    expect(code(() => createTranscript(baseInput({ source: { ...baseInput().source, url: 'https://user:pw@example.invalid/x' } }), CLERK))).toBe('INVALID_URL');
    expect(code(() => createTranscript(baseInput({ audioRef: 'https://example.invalid/a.mp3' }), CLERK))).toBe('INVALID_FIELD');
    expect(code(() => createTranscript(baseInput({ hearingId: '../etc' }), CLERK))).toBe('INVALID_FIELD');
    expect(code(() => createTranscript(baseInput({ languageCode: 'English' }), CLERK))).toBe('INVALID_LANGUAGE');
    expect(code(() => createTranscript(baseInput({ retentionDays: 0 }), CLERK))).toBe('INVALID_FIELD');
    expect(code(() => createTranscript(baseInput({ retentionDays: 9999 }), CLERK))).toBe('INVALID_FIELD');
  });

  it('enforces roles and actor ids', () => {
    expect(code(() => createTranscript(baseInput(), { ...CLERK, role: ROLES.PUBLIC }))).toBe('FORBIDDEN');
    expect(code(() => createTranscript(baseInput(), { ...CLERK, role: 'root' }))).toBe('INVALID_ROLE');
    expect(code(() => createTranscript(baseInput(), { ...CLERK, actorId: 'a b<script>' }))).toBe('INVALID_ACTOR');
  });
});

describe('ingestSegments', () => {
  it('normalizes text, assigns deterministic ids and flags segments with reasons', () => {
    const a = draft();
    const b = draft();
    expect(a.segments.map((s) => s.id)).toEqual(b.segments.map((s) => s.id));
    expect(a.segments).toHaveLength(5);
    const q = listReviewQueue(a);
    const reasons = Object.fromEntries(q.map((i) => [i.segmentId, i.reasons.map((r) => r.code)]));
    expect(reasons[a.segments[2].id]).toEqual([FLAG_CODES.NUMERIC_CONTENT]);
    expect(reasons[a.segments[3].id]).toContain(FLAG_CODES.GLOSSARY_TERM);
    expect(reasons[a.segments[4].id]).toContain(FLAG_CODES.LOW_CONFIDENCE);
    expect(reasons[a.segments[0].id]).toBeUndefined();
  });

  it('suggests close matches to glossary terms without changing text', () => {
    const t = draft({}, [{ startMs: 0, endMs: 1000, text: 'The amendmant was read.', confidence: 0.99 }]);
    const flag = t.segments[0].flags.find((f) => f.code === FLAG_CODES.POSSIBLE_TERM_MISMATCH);
    expect(flag.term).toBe('amendment');
    expect(t.segments[0].text).toBe('The amendmant was read.');
  });

  it('validates boundaries atomically', () => {
    const t = createTranscript(baseInput(), CLERK);
    const run = (segs) => code(() => ingestSegments(t, segs, { ...CLERK, engine: ENGINE }));
    expect(run([])).toBe('INVALID_FIELD');
    expect(run([{ startMs: 5, endMs: 5, text: 'x', confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: -1, endMs: 5, text: 'x', confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0.5, endMs: 5, text: 'x', confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0, endMs: 5, text: 'x', confidence: 1.1 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0, endMs: 5, text: 'x', confidence: NaN }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0, endMs: 5, text: '   ', confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0, endMs: 5, text: 'x'.repeat(LIMITS.maxSegmentChars + 1), confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 0, endMs: 5, text: 'x', confidence: 0.9, speaker: '<b>x</b>' }])).toBe('INVALID_SEGMENT');
    expect(run([{ startMs: 10, endMs: 20, text: 'a', confidence: 0.9 }, { startMs: 5, endMs: 8, text: 'b', confidence: 0.9 }])).toBe('INVALID_SEGMENT');
    expect(t.segments).toHaveLength(0);
  });

  it('keeps overlaps but flags them, and strips control and bidi characters', () => {
    const t = draft({}, [
      { startMs: 0, endMs: 5000, text: 'First\u202e part\u0000', confidence: 0.99 },
      { startMs: 4000, endMs: 8000, text: 'Second part', confidence: 0.99 },
    ]);
    expect(t.segments[0].text).toBe('First part');
    expect(t.segments[1].flags.some((f) => f.code === FLAG_CODES.OVERLAP)).toBe(true);
    expect(normalizeText('a\u200b  b')).toBe('a b');
  });

  it('requires one engine per transcript and does not mutate its input', () => {
    const t = createTranscript(baseInput(), CLERK);
    const snapshot = JSON.stringify(t);
    const a = ingestSegments(t, SEGS.slice(0, 1), { ...CLERK, engine: ENGINE });
    expect(JSON.stringify(t)).toBe(snapshot);
    expect(code(() => ingestSegments(a, [{ startMs: 30000, endMs: 31000, text: 'x', confidence: 0.9 }], { ...CLERK, engine: { name: 'other', version: '1' } }))).toBe('ENGINE_MISMATCH');
    expect(code(() => ingestSegments(a, SEGS.slice(1), { ...CLERK, engine: {} }))).toBe('INVALID_FIELD');
  });

  it('is restricted to clerks and admins in draft state', () => {
    const t = createTranscript(baseInput(), CLERK);
    expect(code(() => ingestSegments(t, SEGS, { ...REVIEWER, engine: ENGINE }))).toBe('FORBIDDEN');
    const inReview = submitForReview(ingestSegments(t, SEGS, { ...CLERK, engine: ENGINE }), CLERK);
    expect(code(() => ingestSegments(inReview, SEGS, { ...CLERK, engine: ENGINE }))).toBe('INVALID_STATE');
  });
});

describe('correction and review workflow', () => {
  it('keeps the original machine text and a revision trail', () => {
    const t = draft();
    const seg = t.segments[4];
    const c = correctSegment(t, seg.id, 'My name is hard to hear here.', { ...CLERK2, reason: 'checked against audio' });
    const s = c.segments[4];
    expect(s.rawText).toBe('my naim is hard to hear here');
    expect(s.text).toBe('My name is hard to hear here.');
    expect(s.revisions).toHaveLength(1);
    expect(s.revisions[0].text).toBe('my naim is hard to hear here');
    expect(s.reviewStatus).toBe('verified');
    expect(code(() => correctSegment(t, seg.id, 'x', { ...CLERK2 }))).toBe('INVALID_FIELD');
    expect(code(() => correctSegment(t, 'nope', 'x', { ...CLERK2, reason: 'r' }))).toBe('NOT_FOUND');
    expect(code(() => correctSegment(t, seg.id, 'x', { ...CLERK2, role: ROLES.PUBLIC, reason: 'r' }))).toBe('FORBIDDEN');
  });

  it('cannot be approved while flagged segments are unverified', () => {
    const t = submitForReview(draft(), CLERK);
    expect(code(() => approveTranscript(t, REVIEWER))).toBe('REVIEW_INCOMPLETE');
  });

  it('applies the four-eyes rule', () => {
    const t = submitForReview(reviewedAll(draft()), CLERK);
    expect(code(() => approveTranscript(t, { actorId: 'clerk-1', role: ROLES.ADMIN }))).toBe('FOUR_EYES');
    expect(approveTranscript(t, REVIEWER).state).toBe(STATES.APPROVED);
    expect(approveTranscript(t, { actorId: 'clerk-1', role: ROLES.ADMIN, requireFourEyes: false }).state).toBe(STATES.APPROVED);
    expect(code(() => approveTranscript(t, CLERK2))).toBe('FORBIDDEN');
  });

  it('refuses to review an empty transcript or approve a draft', () => {
    const empty = createTranscript(baseInput(), CLERK);
    expect(code(() => submitForReview(empty, CLERK))).toBe('INVALID_STATE');
    expect(code(() => approveTranscript(reviewedAll(draft()), REVIEWER))).toBe('INVALID_STATE');
  });
});

describe('redaction and privacy', () => {
  const texts = [
    ['mail me at jane.doe@example.invalid please', 'email'],
    ['call 98765 43210 today', 'phone'],
    ['call +91 9876543210 today', 'phone'],
    ['id 1234 5678 9012 given', 'id_number'],
    ['PAN ABCDE1234F noted', 'pan'],
    ['account 1234567890123 noted', 'long_number'],
  ];
  it.each(texts)('redacts %s', (text, type) => {
    const r = redactText(text);
    expect(r.counts[type]).toBeGreaterThanOrEqual(1);
    expect(r.text).toContain(`[REDACTED:${type}]`);
    expect(r.text).not.toMatch(/\d{5}/);
  });

  it('redacts protected names case-insensitively on word boundaries only', () => {
    const r = redactText('wren alderglade spoke; Wren Alderglades was not her', ['Wren Alderglade']);
    expect(r.text).toBe('[REDACTED:protected_term] spoke; Wren Alderglades was not her');
  });

  it('never leaks personal data or raw text into the public view, captions or index', () => {
    const t = published({}, [
      { startMs: 0, endMs: 5000, text: 'Contact me on 9876543210 or jane.doe@example.invalid about Wren Alderglade.', confidence: 0.99 },
      { startMs: 5000, endMs: 9000, text: 'Thank you all.', confidence: 0.99 },
    ]);
    const pub = getPublicView(t, { asOf: '2026-12-05' });
    const blob = JSON.stringify(pub) + toWebVtt(pub) + toSrt(pub) + JSON.stringify(buildSearchIndex(pub));
    expect(blob).not.toMatch(/9876543210|jane\.doe|Alderglade/);
    expect(pub.redactionSummary.phone).toBe(1);
    expect(pub).not.toHaveProperty('audit');
    expect(JSON.stringify(pub)).not.toContain('rawText');
    expect(JSON.stringify(pub)).not.toContain('clerk-1');
    for (const e of t.audit) expect(JSON.stringify(e.details)).not.toMatch(/9876543210|Alderglade|Thank you/);
  });

  it('redacts the speaker label, request notes and reasons', () => {
    const t = draft();
    const r = fileRequest(t, { kind: 'correction', segmentId: t.segments[0].id, note: 'please call me on 9876543210' });
    expect(r.requests[0].note).toBe('please call me on [REDACTED:phone]');
  });
});

describe('publishing, effective dates and versions', () => {
  it('publishes a frozen redacted snapshot with provenance and limitations', () => {
    const t = published();
    const pub = getPublicView(t, { asOf: '2026-12-05' });
    expect(pub.state).toBe(STATES.PUBLISHED);
    expect(pub.source.url).toBe('https://example.invalid/demo/hearing-001');
    expect(pub.authorization.reference).toBe('DEMO/AUTH/001');
    expect(pub.audioAccess.audioRef).toBe('audio:demo/hearing-001');
    expect(pub.limitations).toEqual(MODEL_LIMITATIONS);
    expect(pub.correctionPath.appeal).toMatch(/administrator/);
    expect(pub.segments.every((s) => ['human_verified', 'high', 'medium'].includes(s.confidenceBand))).toBe(true);
    expect(pub.segments[4].humanVerified).toBe(true);
  });

  it('honours effective dates and publish embargoes', () => {
    const embargoed = published({ publishNotBefore: '2026-12-04T00:00:00Z' });
    expect(embargoed.state).toBe(STATES.PUBLISHED);
    let t = submitForReview(reviewedAll(draft({ publishNotBefore: '2026-12-20T00:00:00Z' })), CLERK);
    t = approveTranscript(t, REVIEWER);
    expect(code(() => publishTranscript(t, { ...REVIEWER, now: '2026-12-04T10:00:00Z' }))).toBe('EMBARGO');
    let f = submitForReview(reviewedAll(draft({ effectiveDate: '2026-12-31' })), CLERK);
    f = approveTranscript(f, REVIEWER);
    expect(code(() => publishTranscript(f, { ...REVIEWER, now: '2026-12-04T10:00:00Z' }))).toBe('NOT_EFFECTIVE');
    const ok = published();
    expect(getPublicView(ok, { asOf: '2026-12-03' })).toBeNull();
    expect(getPublicView(ok, { asOf: '2026-12-05' })).not.toBeNull();
  });

  it('keeps the published snapshot public while a correction opens a new version', () => {
    const t = published();
    const seg = t.segments[2];
    const c = correctSegment(t, seg.id, 'The budget line is 4600 for repairs.', { ...REVIEWER, reason: 'figure heard at 00:09' });
    expect(c.version).toBe(2);
    expect(c.state).toBe(STATES.IN_REVIEW);
    const pub = getPublicView(c, { asOf: '2026-12-05' });
    expect(pub.version).toBe(1);
    expect(pub.correctionPending).toBe(true);
    expect(pub.segments[2].text).toContain('4500');
    const approved = approveTranscript(c, { actorId: 'adm-9', role: ROLES.ADMIN });
    const v2 = publishTranscript(approved, { ...ADMIN, now: '2026-12-06T00:00:00Z' });
    expect(getPublicView(v2, { asOf: '2026-12-07' }).segments[2].text).toContain('4600');
    expect(getPublicView(v2, { asOf: '2026-12-05' }).version).toBe(1);
    expect(getPublicView(v2, { asOf: '2026-12-07', version: 1 }).segments[2].text).toContain('4500');
    expect(getPublicView(v2, { asOf: '2026-12-07' }).history.map((h) => h.version)).toEqual([1, 2]);
  });

  it('withdraws content and keeps only a notice', () => {
    const t = published();
    expect(code(() => withdrawTranscript(t, { ...REVIEWER, reason: 'r' }))).toBe('FORBIDDEN');
    expect(code(() => withdrawTranscript(t, { ...ADMIN }))).toBe('INVALID_FIELD');
    const w = withdrawTranscript(t, { ...ADMIN, reason: 'published in error' });
    const pub = getPublicView(w, { asOf: '2026-12-10' });
    expect(pub.state).toBe(STATES.WITHDRAWN);
    expect(pub.segments).toEqual([]);
    expect(pub.withdrawn.reason).toBe('published in error');
    expect(code(() => toWebVtt(pub))).toBe('NOT_PUBLIC');
    expect(code(() => buildSearchIndex(pub))).toBe('NOT_PUBLIC');
    expect(code(() => withdrawTranscript(draft(), { ...ADMIN, reason: 'x' }))).toBe('INVALID_STATE');
  });
});

describe('translations', () => {
  const entries = (t) => t.segments.map((s) => ({ segmentId: s.id, text: `[xx] ${s.text}` }));

  it('withholds unreviewed machine translations and labels reviewed ones', () => {
    let t = reviewedAll(draft());
    t = attachTranslation(t, { languageCode: 'hi', translator: { kind: 'machine', name: 'synthetic-mt', version: '1' }, segments: entries(t) }, CLERK);
    t = submitForReview(t, CLERK);
    t = approveTranscript(t, REVIEWER);
    const unreviewed = publishTranscript(t, { ...REVIEWER, now: '2026-12-04T00:00:00Z' });
    const p1 = getPublicView(unreviewed, { asOf: '2026-12-05' });
    expect(p1.translations).toEqual({});
    expect(p1.withheldTranslations).toBe(5);
    const reviewed = reviewTranslation(t, 'hi', CLERK2);
    const pub = getPublicView(publishTranscript(reviewed, { ...REVIEWER, now: '2026-12-04T00:00:00Z' }), { asOf: '2026-12-05' });
    expect(pub.translations.hi.machineAssisted).toBe(true);
    expect(Object.keys(pub.translations.hi.entries)).toHaveLength(5);
  });

  it('publishes human translations directly and detects stale entries', () => {
    let t = reviewedAll(draft());
    t = attachTranslation(t, { languageCode: 'hi', translator: { kind: 'human', name: 'Demo Translator', version: '1' }, segments: entries(t) }, CLERK);
    expect(listStaleTranslations(t)).toEqual([]);
    const id = t.segments[0].id;
    t = correctSegment(t, id, 'The hearing is now open today.', { ...CLERK2, reason: 'audio check' });
    expect(listStaleTranslations(t)).toEqual([{ languageCode: 'hi', segmentId: id }]);
    t = submitForReview(t, CLERK);
    t = approveTranscript(t, REVIEWER);
    t = publishTranscript(t, { ...REVIEWER, now: '2026-12-04T00:00:00Z' });
    const pub = getPublicView(t, { asOf: '2026-12-05' });
    expect(pub.translations.hi.machineAssisted).toBe(false);
    expect(pub.translations.hi.entries[id]).toBeUndefined();
    expect(pub.withheldTranslations).toBe(1);
    expect(Object.keys(pub.translations.hi.entries)).toHaveLength(4);
  });

  it('validates translation input', () => {
    const t = draft();
    const ok = { languageCode: 'hi', translator: { kind: 'machine', name: 'm', version: '1' }, segments: [{ segmentId: t.segments[0].id, text: 'x' }] };
    expect(code(() => attachTranslation(t, { ...ok, languageCode: 'en' }, CLERK))).toBe('INVALID_LANGUAGE');
    expect(code(() => attachTranslation(t, { ...ok, translator: { kind: 'oracle' } }, CLERK))).toBe('INVALID_FIELD');
    expect(code(() => attachTranslation(t, { ...ok, segments: [{ segmentId: 'zzz', text: 'x' }] }, CLERK))).toBe('NOT_FOUND');
    expect(code(() => attachTranslation(t, ok, { ...CLERK, role: ROLES.PUBLIC }))).toBe('FORBIDDEN');
    const withMachine = attachTranslation(t, ok, CLERK);
    expect(code(() => attachTranslation(withMachine, { ...ok, translator: { kind: 'human', name: 'h', version: '1' } }, CLERK))).toBe('INVALID_FIELD');
    expect(code(() => reviewTranslation(t, 'fr', CLERK))).toBe('NOT_FOUND');
  });
});

describe('correction requests and appeals', () => {
  it('lets anyone file, rejects duplicates and bad input, and caps open requests', () => {
    const t = published();
    const id = t.segments[0].id;
    const r = fileRequest(t, { kind: 'correction', segmentId: id, note: 'wrong word', suggestedText: 'Right word' });
    expect(r.requests[0].status).toBe('open');
    expect(code(() => fileRequest(r, { kind: 'correction', segmentId: id, note: 'Wrong word' }))).toBe('DUPLICATE');
    expect(code(() => fileRequest(t, { kind: 'rumour', note: 'x' }))).toBe('INVALID_FIELD');
    expect(code(() => fileRequest(t, { kind: 'correction', note: '' }))).toBe('INVALID_FIELD');
    expect(code(() => fileRequest(t, { kind: 'correction', segmentId: 'nope', note: 'x' }))).toBe('NOT_FOUND');
    expect(code(() => fileRequest(t, { kind: 'correction', note: 'x'.repeat(LIMITS.maxNoteChars + 1) }))).toBe('INVALID_FIELD');
    let many = t;
    for (let i = 0; i < LIMITS.maxOpenRequests; i += 1) many = fileRequest(many, { kind: 'correction', note: `note ${i}` });
    expect(code(() => fileRequest(many, { kind: 'correction', note: 'one more' }))).toBe('RATE_LIMITED');
  });

  it('needs a reviewer and a reason; applying a request opens a new version', () => {
    const t = published();
    const id = t.segments[0].id;
    const r = fileRequest(t, { kind: 'correction', segmentId: id, note: 'typo', suggestedText: 'The hearing is open.' });
    expect(code(() => resolveRequest(r, 'r1', 'accepted', { ...CLERK, reason: 'ok' }))).toBe('FORBIDDEN');
    expect(code(() => resolveRequest(r, 'r1', 'accepted', { ...REVIEWER }))).toBe('INVALID_FIELD');
    expect(code(() => resolveRequest(r, 'r1', 'maybe', { ...REVIEWER, reason: 'x' }))).toBe('INVALID_FIELD');
    expect(code(() => resolveRequest(r, 'r9', 'accepted', { ...REVIEWER, reason: 'x' }))).toBe('NOT_FOUND');
    const done = resolveRequest(r, 'r1', 'accepted', { ...REVIEWER, reason: 'confirmed at 00:01', apply: true });
    expect(done.requests[0].status).toBe('accepted');
    expect(done.version).toBe(2);
    expect(done.segments[0].text).toBe('The hearing is open.');
    expect(code(() => resolveRequest(done, 'r1', 'rejected', { ...REVIEWER, reason: 'x' }))).toBe('INVALID_STATE');
    const noText = fileRequest(t, { kind: 'correction', segmentId: id, note: 'no suggestion' });
    expect(code(() => resolveRequest(noText, 'r1', 'accepted', { ...REVIEWER, reason: 'x', apply: true }))).toBe('INVALID_FIELD');
  });

  it('escalates appeals to an administrator and supports needs_info', () => {
    const t = fileRequest(published(), { kind: 'appeal', note: 'too much was redacted' });
    expect(code(() => resolveRequest(t, 'r1', 'rejected', { ...REVIEWER, reason: 'x' }))).toBe('FORBIDDEN');
    const info = resolveRequest(t, 'r1', 'needs_info', { ...ADMIN, reason: 'which segment?' });
    expect(info.requests[0].status).toBe('open');
    const done = resolveRequest(info, 'r1', 'rejected', { ...ADMIN, reason: 'rule based redaction is correct' });
    expect(done.requests[0].status).toBe('rejected');
    expect(done.requests[0].resolution.reason).toBe('rule based redaction is correct');
  });
});

describe('retention', () => {
  it('purges raw text, old revisions and resolved notes after the window, not public text', () => {
    let t = published({ retentionDays: 30 });
    t = correctSegment(t, t.segments[0].id, 'The hearing is now open today.', { ...REVIEWER, reason: 'fix' });
    t = fileRequest(t, { kind: 'correction', note: 'secret note' });
    t = resolveRequest(t, 'r1', 'rejected', { ...REVIEWER, reason: 'no change' });
    expect(code(() => applyRetention(t, { ...REVIEWER }))).toBe('FORBIDDEN');
    const early = applyRetention(t, { ...ADMIN, now: '2026-12-10T00:00:00Z' });
    expect(early.segments[0].rawText).not.toBeNull();
    const late = applyRetention(t, { ...ADMIN, now: '2027-03-01T00:00:00Z' });
    expect(late.segments.every((s) => s.rawText === null)).toBe(true);
    expect(late.segments[0].revisions[0].text).toBeNull();
    expect(late.requests[0].note).toBe('[purged]');
    expect(getPublicView(late, { asOf: '2027-03-02' }).segments[0].text).toBe('The hearing is now open.');
    expect(verifyAudit(late).valid).toBe(true);
  });
});

describe('access control and audit', () => {
  it('limits the restricted view and audit export to staff', () => {
    const t = published();
    expect(code(() => getRestrictedView(t, { role: ROLES.PUBLIC }))).toBe('FORBIDDEN');
    expect(getRestrictedView(t, CLERK).segments[0].rawText).toBeTruthy();
    expect(code(() => exportAudit(t, CLERK))).toBe('FORBIDDEN');
    const out = exportAudit(t, REVIEWER);
    expect(out.chain.valid).toBe(true);
    expect(out.events.map((e) => e.type)).toEqual(expect.arrayContaining(['transcript_created', 'segments_ingested', 'transcript_approved', 'transcript_published']));
  });

  it('detects tampering with the audit chain', () => {
    const t = published();
    const bad = JSON.parse(JSON.stringify(t));
    bad.audit[1].details.count = 999;
    expect(verifyAudit(bad)).toEqual({ valid: false, brokenAt: 2 });
    const removed = JSON.parse(JSON.stringify(t));
    removed.audit.splice(1, 1);
    expect(verifyAudit(removed).valid).toBe(false);
  });

  it('is deterministic for the same inputs', () => {
    expect(JSON.stringify(published())).toBe(JSON.stringify(published()));
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
    expect(fingerprint('abc')).not.toBe(fingerprint('abd'));
  });
});

describe('confidence summary', () => {
  it('explains uncertainty', () => {
    const s = summarizeConfidence(draft());
    expect(s.segmentCount).toBe(5);
    expect(s.minConfidence).toBe(0.6);
    expect(s.needsReviewCount).toBe(3);
    expect(['medium', 'high']).toContain(s.uncertainty);
    expect(s.explanation).toHaveLength(3);
    expect(summarizeConfidence(createTranscript(baseInput(), CLERK)).uncertainty).toBe('unknown');
    const clean = draft({}, [{ startMs: 0, endMs: 1000, text: 'Hello everyone', confidence: 0.99 }]);
    expect(summarizeConfidence(clean).uncertainty).toBe('low');
  });
});

describe('search', () => {
  const pubOf = () => getPublicView(published(), { asOf: '2026-12-05' });

  it('finds timestamps with AND semantics, ordered by time', () => {
    const idx = buildSearchIndex(pubOf());
    const r = searchIndex(idx, 'drainage proposal');
    expect(r.total).toBe(1);
    expect(r.hits[0].startMs).toBe(4000);
    expect(searchIndex(idx, 'the').hits.map((h) => h.startMs)).toEqual([0, 4000, 9000, 15000]);
    expect(searchIndex(idx, 'drainage zebra').total).toBe(0);
    expect(searchIndex(idx, 'THE', { limit: 2 }).hits).toHaveLength(2);
  });

  it('treats queries as data, never as patterns or prototype keys', () => {
    const idx = buildSearchIndex(pubOf());
    expect(searchIndex(idx, '__proto__').total).toBe(0);
    expect(searchIndex(idx, 'constructor').total).toBe(0);
    expect(searchIndex(idx, '.*').total).toBe(0);
    expect(searchIndex(idx, '(((').total).toBe(0);
    expect(code(() => searchIndex(idx, ''))).toBe('INVALID_FIELD');
    expect(code(() => searchIndex(idx, 'a'.repeat(LIMITS.maxQueryChars + 1)))).toBe('INVALID_FIELD');
  });

  it('does not index redaction markers and can search a published translation', () => {
    let t = reviewedAll(draft({}, [{ startMs: 0, endMs: 2000, text: 'Email me at a.b@example.invalid now', confidence: 0.99 }]));
    t = attachTranslation(t, { languageCode: 'hi', translator: { kind: 'human', name: 'h', version: '1' }, segments: [{ segmentId: t.segments[0].id, text: 'translated words here' }] }, CLERK);
    t = submitForReview(t, CLERK);
    t = approveTranscript(t, REVIEWER);
    t = publishTranscript(t, { ...REVIEWER, now: '2026-12-04T00:00:00Z' });
    const pub = getPublicView(t, { asOf: '2026-12-05' });
    expect(searchIndex(buildSearchIndex(pub), 'redacted').total).toBe(0);
    expect(searchIndex(buildSearchIndex(pub), 'email').total).toBe(1);
    expect(searchIndex(buildSearchIndex(pub, { languageCode: 'hi' }), 'translated').total).toBe(1);
    expect(code(() => buildSearchIndex(pub, { languageCode: 'fr' }))).toBe('NOT_FOUND');
  });
});

describe('captions', () => {
  const pub = () => getPublicView(published(), { asOf: '2026-12-05' });

  it('formats timestamps', () => {
    expect(formatTimestamp(0)).toBe('00:00:00.000');
    expect(formatTimestamp(3723456, ',')).toBe('01:02:03,456');
    expect(formatTimestamp(-5)).toBe('00:00:00.000');
  });

  it('produces valid WebVTT and SRT with monotonic cues', () => {
    const vtt = toWebVtt(pub());
    expect(vtt.startsWith('WEBVTT\n')).toBe(true);
    expect(vtt).toContain('Language: en');
    expect(vtt).toContain('00:00:00.000 --> 00:00:04.000');
    const srt = toSrt(pub());
    expect(srt.startsWith('1\n00:00:00,000 --> 00:00:04,000')).toBe(true);
    const times = [...vtt.matchAll(/(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})/g)].map((m) => [m[1], m[2]]);
    for (let i = 0; i < times.length; i += 1) {
      expect(times[i][0] < times[i][1]).toBe(true);
      if (i) expect(times[i - 1][1] <= times[i][0]).toBe(true);
    }
  });

  it('wraps long text into several cues that cover the segment span', () => {
    const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const t = published({}, [{ startMs: 1000, endMs: 11000, text: long, confidence: 0.99, speaker: 'Chair' }]);
    const p = getPublicView(t, { asOf: '2026-12-05' });
    const vtt = toWebVtt(p, { maxLineChars: 30, maxLines: 2 });
    const cues = [...vtt.matchAll(/(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})/g)];
    expect(cues.length).toBeGreaterThan(2);
    expect(cues[0][1]).toBe('00:00:01.000');
    expect(cues[cues.length - 1][2]).toBe('00:00:11.000');
    for (const line of vtt.split('\n')) if (!line.includes('-->') && !line.startsWith('NOTE') && !line.startsWith('Language')) expect(line.length).toBeLessThanOrEqual(36);
    expect(toWebVtt(p, { includeSpeaker: false })).not.toContain('Chair:');
  });

  it('escapes markup and the cue separator in caption text', () => {
    const t = published({}, [{ startMs: 0, endMs: 3000, text: 'a --> b <script>x</script> & c', confidence: 0.99 }]);
    const vtt = toWebVtt(getPublicView(t, { asOf: '2026-12-05' }));
    expect(vtt).not.toContain('<script>');
    expect(vtt).toContain('a --&gt; b &lt;script&gt;x&lt;/script&gt; &amp; c');
    expect(vtt.match(/-->/g)).toHaveLength(1);
  });

  it('builds translated captions only from published translations', () => {
    let t = reviewedAll(draft({}, [{ startMs: 0, endMs: 2000, text: 'Good morning', confidence: 0.99 }]));
    t = attachTranslation(t, { languageCode: 'hi', translator: { kind: 'human', name: 'h', version: '1' }, segments: [{ segmentId: t.segments[0].id, text: 'translated text' }] }, CLERK);
    t = submitForReview(t, CLERK);
    t = approveTranscript(t, REVIEWER);
    t = publishTranscript(t, { ...REVIEWER, now: '2026-12-04T00:00:00Z' });
    const p = getPublicView(t, { asOf: '2026-12-05' });
    expect(toWebVtt(p, { languageCode: 'hi' })).toContain('Language: hi');
    expect(toWebVtt(p, { languageCode: 'hi' })).toContain('translated text');
    expect(code(() => toWebVtt(p, { languageCode: 'fr' }))).toBe('NOT_FOUND');
  });
});

describe('resolveSources', () => {
  const rec = (id, kind, effectiveDate, version = 1, extra = {}) => ({ id, kind, effectiveDate, version, ...extra });

  it('prefers official over reviewed over machine, then newer effective date and version', () => {
    const r = resolveSources([
      rec('asr', 'asr_draft', '2026-12-05', 3),
      rec('rev', 'human_reviewed', '2026-12-01', 1),
      rec('off-old', 'official_record', '2026-11-01', 1),
      rec('off-new', 'official_record', '2026-11-20', 1),
    ], { asOf: '2026-12-08' });
    expect(r.selected).toBe('off-new');
    expect(r.ranked).toEqual(['off-new', 'off-old', 'rev', 'asr']);
    expect(r.requiresHumanReview).toBe(false);
    expect(resolveSources([rec('a', 'asr_draft', '2026-12-01', 1), rec('b', 'asr_draft', '2026-12-01', 2)], { asOf: '2026-12-08' }).selected).toBe('b');
  });

  it('excludes future, withdrawn and unknown records', () => {
    const r = resolveSources([
      rec('future', 'official_record', '2027-01-01'),
      rec('gone', 'official_record', '2026-11-01', 1, { state: 'withdrawn' }),
      rec('odd', 'telepathy', '2026-11-01'),
      rec('asr', 'asr_draft', '2026-11-02'),
    ], { asOf: '2026-12-08' });
    expect(r.selected).toBe('asr');
    expect(r.excluded.map((e) => e.reason).sort()).toEqual(['not yet effective', 'unknown source kind', 'withdrawn']);
  });

  it('flags same-rank content conflicts and the empty case for human review', () => {
    const c = resolveSources([
      rec('a', 'official_record', '2026-11-01', 1, { contentHash: 'h1' }),
      rec('b', 'official_record', '2026-11-01', 1, { contentHash: 'h2' }),
    ], { asOf: '2026-12-08' });
    expect(c.conflicts).toHaveLength(1);
    expect(c.requiresHumanReview).toBe(true);
    const e = resolveSources([], { asOf: '2026-12-08' });
    expect(e.selected).toBeNull();
    expect(e.requiresHumanReview).toBe(true);
    expect(code(() => resolveSources('x'))).toBe('INVALID_FIELD');
    expect(code(() => resolveSources([rec('a', 'asr_draft', 'yesterday')], { asOf: '2026-12-08' }))).toBe('INVALID_DATE');
  });
});

describe('scale', () => {
  it('handles a long hearing quickly and rejects oversize input', () => {
    const segs = Array.from({ length: 3000 }, (_, i) => ({ startMs: i * 1000, endMs: i * 1000 + 900, text: `Speaker remark number ${i % 7} on item`, confidence: 0.99 }));
    const start = Date.now();
    let t = createTranscript(baseInput(), CLERK);
    t = ingestSegments(t, segs, { ...CLERK, engine: ENGINE });
    expect(t.segments).toHaveLength(3000);
    expect(Date.now() - start).toBeLessThan(5000);
    const big = Array.from({ length: LIMITS.maxSegments + 1 }, (_, i) => ({ startMs: i, endMs: i + 1, text: 'x', confidence: 0.9 }));
    expect(code(() => ingestSegments(createTranscript(baseInput(), CLERK), big, { ...CLERK, engine: ENGINE }))).toBe('TOO_LARGE');
  });
});
