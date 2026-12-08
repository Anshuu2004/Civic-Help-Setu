import { describe, expect, it } from 'vitest';
import {
  CHANNELS,
  DEFAULT_CONFIG,
  DuplicateGrievanceError,
  MODEL_VERSION,
  RULE_VERSION,
  applyRules,
  cosine,
  createDuplicateCaseStore,
  detectDuplicates,
  evaluatePairs,
  hashedEmbedding,
  jaccard,
  normalizeText,
  redactText,
  scorePair,
  sha256Hex,
  tokenize,
  tuneThreshold,
  validateComplaint,
  verifyAuditLog,
} from './semanticDuplicateGrievanceService';

// All complaint text below is SYNTHETIC, written for these tests. Ward and asset ids are
// invented. Nothing here comes from real citizens or real municipal data.
const T0 = Date.parse('2026-12-01T10:00:00Z');
const HOUR = 3600000;

const c = (id, text, extra = {}) => ({
  id,
  channel: 'web',
  text,
  ward: 'W12',
  assetId: 'LAMP-7',
  language: 'en',
  createdAt: T0,
  ...extra,
});

const EN_A = 'Street light near the park gate is broken and the road is dark at night';
const EN_B = 'The streetlight by the park gate is not working, very dark road at night';
const EN_OTHER = 'Garbage has not been collected from our lane for five days';
const HI_A = '\u092a\u093e\u0930\u094d\u0915 \u0915\u0947 \u0917\u0947\u091f \u0915\u0947 \u092a\u093e\u0938 \u0938\u095c\u0915 \u092a\u0930 \u092c\u0924\u094d\u0924\u0940 \u092c\u0902\u0926 \u0939\u0948 \u0914\u0930 \u0905\u0902\u0927\u0947\u0930\u093e \u0939\u0948';
const HI_B = '\u092a\u093e\u0930\u094d\u0915 \u0915\u0947 \u0917\u0947\u091f \u092a\u0930 \u0938\u095c\u0915 \u0915\u0940 \u092c\u0924\u094d\u0924\u0940 \u092c\u0902\u0926 \u0939\u0948 \u0905\u0902\u0927\u0947\u0930\u093e \u0939\u0948';
const HI_OTHER = '\u0928\u093e\u0932\u0940 \u0915\u093e \u092a\u093e\u0928\u0940 \u0938\u095c\u0915 \u092a\u0930 \u092c\u0939 \u0930\u0939\u093e \u0939\u0948';

const reviewer = { id: 'rev-1', role: 'reviewer' };
const reviewer2 = { id: 'rev-2', role: 'reviewer' };
const system = { id: 'sys-1', role: 'system' };

describe('sha256Hex', () => {
  it('matches published test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });
  it('handles multi-block and non-ASCII input deterministically', () => {
    const long = 'a'.repeat(1000);
    expect(sha256Hex(long)).toBe(sha256Hex(long));
    expect(sha256Hex(long)).toHaveLength(64);
    expect(sha256Hex(HI_A)).not.toBe(sha256Hex(HI_B));
  });
});

describe('text handling', () => {
  it('normalizes case, width forms, control characters and spacing', () => {
    expect(normalizeText('  Broken\u0000  LIGHT\t\n')).toBe('broken light');
    expect(normalizeText('\uff21\uff22\uff23')).toBe('abc');
  });
  it('redacts e-mail, 12-digit ids and phone numbers', () => {
    const out = redactText('call 98765 43210 or mail a.b@example.org id 1234 5678 9012 light');
    expect(out).not.toMatch(/@|98765|1234/);
    expect(out).toMatch(/light/);
  });
  it('tokenizes Devanagari with combining marks intact', () => {
    expect(tokenize(HI_A).length).toBeGreaterThan(5);
    expect(tokenize('')).toEqual([]);
  });
});

describe('validateComplaint', () => {
  it('keeps only whitelisted fields (data minimisation)', () => {
    const r = validateComplaint({ ...c('a1', EN_A), name: 'Someone', phone: '9999999999', email: 'x@y.z', attachment: 'raw' });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.value).sort()).toEqual(['assetId', 'channel', 'createdAt', 'id', 'language', 'text', 'ward']);
  });
  it.each([
    [{ id: '' }, 'id'],
    [{ id: 'a b' }, 'id'],
    [{ id: 'x'.repeat(65) }, 'id'],
    [{ channel: 'fax' }, 'channel'],
    [{ text: '   ' }, 'text'],
    [{ text: 'x'.repeat(DEFAULT_CONFIG.maxTextLength + 1) }, 'text'],
    [{ ward: '<script>' }, 'ward'],
    [{ assetId: '../etc' }, 'assetId'],
    [{ language: 'english-US' }, 'language'],
    [{ createdAt: 'not a date' }, 'createdAt'],
    [{ createdAt: NaN }, 'createdAt'],
  ])('rejects %j', (patch, field) => {
    const r = validateComplaint({ ...c('a1', EN_A), ...patch });
    expect(r.ok).toBe(false);
    expect(r.errors).toContain(field);
  });
  it('rejects non-objects and accepts every channel', () => {
    expect(validateComplaint(null).ok).toBe(false);
    expect(validateComplaint('x').ok).toBe(false);
    for (const ch of CHANNELS) expect(validateComplaint(c('a1', EN_A, { channel: ch })).ok).toBe(true);
  });
  it('accepts ISO strings and optional fields', () => {
    const r = validateComplaint({ id: 'a1', channel: 'mobile', text: 'x y', createdAt: '2026-12-01T10:00:00Z' });
    expect(r.ok).toBe(true);
    expect(r.value.ward).toBeNull();
    expect(r.value.assetId).toBeNull();
  });
});

describe('embedding and similarity', () => {
  it('is deterministic, unit length and the right size', () => {
    const v1 = hashedEmbedding(EN_A);
    expect(v1).toEqual(hashedEmbedding(EN_A));
    expect(v1).toHaveLength(DEFAULT_CONFIG.dim);
    expect(Math.hypot(...v1)).toBeCloseTo(1, 9);
  });
  it('ranks paraphrases above unrelated text', () => {
    const a = hashedEmbedding(EN_A);
    expect(cosine(a, hashedEmbedding(EN_B))).toBeGreaterThan(cosine(a, hashedEmbedding(EN_OTHER)));
    expect(cosine(a, a)).toBeCloseTo(1, 9);
  });
  it('works for Hindi (Devanagari) paraphrases', () => {
    const a = hashedEmbedding(HI_A);
    expect(cosine(a, hashedEmbedding(HI_B))).toBeGreaterThan(cosine(a, hashedEmbedding(HI_OTHER)));
  });
  it('does not claim to match across languages (documented limitation)', () => {
    expect(cosine(hashedEmbedding(EN_A), hashedEmbedding(HI_A))).toBeLessThan(0.3);
  });
  it('handles empty and degenerate vectors', () => {
    expect(cosine(hashedEmbedding(''), hashedEmbedding(EN_A))).toBe(0);
    expect(cosine([], [])).toBe(0);
    expect(cosine([1, 2], [1])).toBe(0);
    expect(cosine(null, [1])).toBe(0);
  });
  it('jaccard is symmetric and bounded', () => {
    expect(jaccard(EN_A, EN_B)).toBe(jaccard(EN_B, EN_A));
    expect(jaccard(EN_A, EN_A)).toBe(1);
    expect(jaccard('', EN_A)).toBe(0);
  });
  it('does not embed personal identifiers', () => {
    const withPii = hashedEmbedding(`${EN_A} 9876543210 me@example.org 1234 5678 9012`);
    expect(cosine(withPii, hashedEmbedding(EN_A))).toBeCloseTo(1, 9);
  });
});

describe('deterministic rules', () => {
  const base = validateComplaint(c('a', EN_A)).value;
  it('excludes a different ward, whatever the text says', () => {
    const r = scorePair(base, validateComplaint(c('b', EN_A, { ward: 'W99' })).value);
    expect(r.pass).toBe(false);
    expect(r.reasons).toContain('ward_mismatch');
    expect(r.score).toBe(0);
  });
  it('excludes a different asset', () => {
    expect(applyRules(base, validateComplaint(c('b', EN_A, { assetId: 'LAMP-8' })).value).reasons).toContain('asset_mismatch');
  });
  it('treats a missing asset or ward as unknown, not as a mismatch', () => {
    const r = applyRules(base, validateComplaint(c('b', EN_A, { assetId: null, ward: null })).value);
    expect(r.pass).toBe(true);
    expect(r.components.asset).toBe(0.5);
  });
  it('applies the time window at the exact boundary', () => {
    const edge = validateComplaint(c('b', EN_A, { createdAt: T0 + DEFAULT_CONFIG.timeWindowHours * HOUR })).value;
    expect(applyRules(base, edge).pass).toBe(true);
    expect(applyRules(base, edge).components.time).toBe(0);
    const past = validateComplaint(c('b', EN_A, { createdAt: T0 + DEFAULT_CONFIG.timeWindowHours * HOUR + 1 })).value;
    expect(applyRules(base, past).reasons).toContain('outside_time_window');
  });
  it('is symmetric in time direction', () => {
    const earlier = validateComplaint(c('b', EN_A, { createdAt: T0 - 10 * HOUR })).value;
    const later = validateComplaint(c('b', EN_A, { createdAt: T0 + 10 * HOUR })).value;
    expect(applyRules(base, earlier).components.time).toBe(applyRules(base, later).components.time);
  });
});

describe('scoring and bands', () => {
  it('scores an identical, same-asset, same-time pair at 1', () => {
    const a = validateComplaint(c('a', EN_A)).value;
    const b = validateComplaint(c('b', EN_A)).value;
    expect(scorePair(a, b).score).toBeCloseTo(1, 6);
    expect(scorePair(a, b).band).toBe('suggest');
  });
  it('is symmetric', () => {
    const a = validateComplaint(c('a', EN_A)).value;
    const b = validateComplaint(c('b', EN_B, { createdAt: T0 + 5 * HOUR })).value;
    expect(scorePair(a, b).score).toBe(scorePair(b, a).score);
  });
  it('rejects bad thresholds and weights', () => {
    const a = validateComplaint(c('a', EN_A)).value;
    expect(() => scorePair(a, a, { config: { reviewMin: 0.9, suggestMin: 0.5 } })).toThrow(DuplicateGrievanceError);
    expect(() => scorePair(a, a, { config: { weights: { semantic: 0.5, asset: 0.5, time: 0.5 } } })).toThrow(/sum to 1/);
  });
  it('moves the band when thresholds change', () => {
    const a = validateComplaint(c('a', EN_A)).value;
    const b = validateComplaint(c('b', EN_B)).value;
    const lax = scorePair(a, b, { config: { suggestMin: 0.5, reviewMin: 0.3 } });
    const strict = scorePair(a, b, { config: { suggestMin: 0.99, reviewMin: 0.98 } });
    expect(lax.band).toBe('suggest');
    expect(strict.band).toBe('none');
  });
});

describe('detectDuplicates', () => {
  const pool = [
    c('p1', EN_B, { channel: 'call_centre', createdAt: T0 - 2 * HOUR }),
    c('p2', EN_OTHER, { assetId: 'BIN-3' }),
    c('p3', EN_A, { ward: 'W99' }),
    c('p4', EN_A, { createdAt: T0 - 400 * HOUR }),
    c('p5', EN_A, { assetId: 'LAMP-8' }),
    { id: 'bad id', channel: 'web', text: 'x', createdAt: T0 },
  ];
  it('proposes only the genuine duplicate and reports why others were excluded', () => {
    const r = detectDuplicates(c('n1', EN_A, { channel: 'mobile' }), pool);
    expect(r.status).toBe('ok');
    expect(r.candidates.map((x) => x.complaintId)).toEqual(['p1']);
    expect(r.excluded.ward_mismatch).toBe(1);
    expect(r.excluded.outside_time_window).toBe(1);
    expect(r.excluded.asset_mismatch).toBe(2);
    expect(r.excluded.invalid).toBe(1);
  });
  it('always carries versions and requires human confirmation', () => {
    const r = detectDuplicates(c('n1', EN_A), pool);
    expect(r.modelVersion).toBe(MODEL_VERSION);
    expect(r.ruleVersion).toBe(RULE_VERSION);
    expect(r.requiresHumanConfirmation).toBe(true);
    expect(r.incomingId).toBe('n1');
  });
  it('explains in plain language and states it is only a suggestion', () => {
    const cand = detectDuplicates(c('n1', EN_A), pool).candidates[0];
    expect(cand.explanation.map((e) => e.code)).toContain('needs_human');
    expect(cand.explanation.every((e) => /^[\x20-\x7e]+$/.test(e.text))).toBe(true);
  });
  it('uses an injected message catalog for other languages', () => {
    const catalog = { needs_human: 'CATALOG-TEXT' };
    const cand = detectDuplicates(c('n1', EN_A), pool, { messages: catalog }).candidates[0];
    expect(cand.explanation.find((e) => e.code === 'needs_human').text).toBe('CATALOG-TEXT');
  });
  it('is deterministic and ignores pool order', () => {
    const a = detectDuplicates(c('n1', EN_A), pool);
    const b = detectDuplicates(c('n1', EN_A), [...pool].reverse());
    expect(a).toEqual(b);
  });
  it('skips the incoming complaint if it is in the pool', () => {
    const r = detectDuplicates(c('p1', EN_B), pool);
    expect(r.candidates.find((x) => x.complaintId === 'p1')).toBeUndefined();
  });
  it('caps candidates and orders by score then id', () => {
    const many = Array.from({ length: 12 }, (_, i) => c(`m${String(i).padStart(2, '0')}`, EN_A));
    const r = detectDuplicates(c('n1', EN_A), many);
    expect(r.candidates).toHaveLength(DEFAULT_CONFIG.maxCandidates);
    expect(r.candidates.map((x) => x.complaintId)).toEqual(['m00', 'm01', 'm02', 'm03', 'm04']);
  });
  it('rejects an invalid incoming complaint and a non-array pool', () => {
    expect(detectDuplicates({ id: 'x' }, pool).status).toBe('invalid');
    expect(detectDuplicates(c('n1', EN_A), 'nope').status).toBe('invalid');
  });
  it('handles an empty pool', () => {
    const r = detectDuplicates(c('n1', EN_A), []);
    expect(r.status).toBe('ok');
    expect(r.candidates).toEqual([]);
  });
  it('matches across channels (web vs call centre vs email import)', () => {
    const r = detectDuplicates(c('n1', EN_A, { channel: 'email_import' }), [c('p1', EN_B, { channel: 'call_centre' }), c('p2', EN_B, { channel: 'mobile' })]);
    expect(r.candidates.map((x) => x.channel).sort()).toEqual(['call_centre', 'mobile']);
  });
  it('finds Hindi paraphrases', () => {
    const r = detectDuplicates(c('n1', HI_A, { language: 'hi' }), [c('p1', HI_B, { language: 'hi' }), c('p2', HI_OTHER, { language: 'hi', assetId: 'DRAIN-1' })], {
      config: { suggestMin: 0.75, reviewMin: 0.6 },
    });
    expect(r.candidates[0].complaintId).toBe('p1');
  });
  it('degrades to lexical overlap when the embedder fails', () => {
    const r = detectDuplicates(c('n1', EN_A), pool, { embedder: () => { throw new Error('model offline'); } });
    expect(r.status).toBe('degraded');
    expect(r.candidates.every((x) => x.degraded)).toBe(true);
    expect(r.requiresHumanConfirmation).toBe(true);
  });
  it('accepts a replaceable embedder (e.g. a multilingual model)', () => {
    // Fake "translation aware" embedder: both languages map to the same vector.
    const embedder = (t) => (/light|\u092c\u0924\u094d\u0924\u0940/.test(t) ? [1, 0, 0] : [0, 1, 0]);
    const r = detectDuplicates(c('n1', EN_A), [c('p1', HI_A, { language: 'hi' })], { embedder, modelVersion: 'fake-multilingual-0' });
    expect(r.candidates[0].components.semantic).toBe(1);
    expect(r.modelVersion).toBe('fake-multilingual-0');
  });
  it('limits the pool size it will scan', () => {
    const huge = Array.from({ length: 50 }, (_, i) => c(`h${i}`, EN_A));
    const r = detectDuplicates(c('n1', EN_A), huge, { config: { maxPool: 3, maxCandidates: 10 } });
    expect(r.candidates).toHaveLength(3);
  });
});

describe('injection and abuse inputs', () => {
  it('treats hostile text as inert data', () => {
    const evil = '<script>alert(1)</script> ${process.exit(1)} \'; DROP TABLE x;-- \u202e rtl';
    const r = detectDuplicates(c('n1', evil), [c('p1', evil)]);
    expect(r.status).toBe('ok');
    expect(JSON.stringify(r)).not.toContain('<script>');
  });
  it('does not allow prototype pollution through ids or extra fields', () => {
    const r = validateComplaint({ ...c('a1', EN_A), __proto__: { polluted: true }, constructor: 'x' });
    expect(r.ok).toBe(true);
    expect(({}).polluted).toBeUndefined();
    expect(r.value.constructor).toBe(Object);
  });
  it('survives very long and many-token text within limits', () => {
    const t = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ').slice(0, DEFAULT_CONFIG.maxTextLength);
    expect(detectDuplicates(c('n1', t), [c('p1', t)]).candidates).toHaveLength(1);
  });
});

describe('case store: review, undo, appeal', () => {
  function setup() {
    let t = T0;
    const store = createDuplicateCaseStore({ now: () => (t += 1000) });
    const det = detectDuplicates(c('n1', EN_A), [c('p1', EN_B)]);
    const cs = store.propose(system, det, det.candidates[0]);
    return { store, det, cs };
  }

  it('queues a proposal as pending without merging anything', () => {
    const { store, cs } = setup();
    expect(cs.status).toBe('pending');
    expect(cs.modelVersion).toBe(MODEL_VERSION);
    expect(cs.ruleVersion).toBe(RULE_VERSION);
    expect(store.queue()).toHaveLength(1);
    expect(store.group('n1')).toEqual(['n1']);
  });
  it('keeps no complaint text in a case', () => {
    const { cs } = setup();
    expect(JSON.stringify(cs)).not.toMatch(/street|light|gate/i);
  });
  it('is idempotent for the same pair in either order', () => {
    const { store } = setup();
    const det = detectDuplicates(c('p1', EN_B), [c('n1', EN_A)]);
    store.propose(system, det, det.candidates[0]);
    expect(store.queue()).toHaveLength(1);
  });
  it('orders the queue by score then id', () => {
    const { store } = setup();
    const d2 = detectDuplicates(c('n2', EN_A), [c('p2', EN_A)]);
    store.propose(system, d2, d2.candidates[0]);
    expect(store.queue()[0].caseId).toBe('dup-n2--p2');
  });
  it('requires a reviewer to confirm, then links without merging', () => {
    const { store, cs } = setup();
    store.confirm(reviewer, cs.caseId, 'Same lamp, same lane');
    expect(store.group('n1')).toEqual(['n1', 'p1']);
    expect(store.recipients('p1')).toEqual(['n1', 'p1']);
    expect(store.notifications().map((n) => n.to).sort()).toEqual(['n1', 'p1']);
    expect(store.queue()).toHaveLength(0);
  });
  it('rejects a confirm without a reason', () => {
    const { store, cs } = setup();
    expect(() => store.confirm(reviewer, cs.caseId, ' ')).toThrow(/reason/);
    expect(store.get(cs.caseId).status).toBe('pending');
  });
  it('denies citizens, system and unknown roles from confirming', () => {
    const { store, cs } = setup();
    for (const actor of [{ id: 'u1', role: 'citizen' }, system, { id: 'u2', role: 'root' }, null, { id: 'bad id', role: 'reviewer' }, { role: 'admin' }]) {
      expect(() => store.confirm(actor, cs.caseId, 'valid reason')).toThrow(/not allowed/);
    }
    expect(store.get(cs.caseId).status).toBe('pending');
    expect(store.auditLog().filter((e) => e.type === 'denied').length).toBe(6);
  });
  it('supports reject and blocks a second decision', () => {
    const { store, cs } = setup();
    store.reject(reviewer, cs.caseId, 'Different lamps');
    expect(() => store.confirm(reviewer, cs.caseId, 'valid reason')).toThrow(/rejected/);
    expect(store.group('n1')).toEqual(['n1']);
  });
  it('undoes a false merge and tells both complainants', () => {
    const { store, cs } = setup();
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    store.undo(reviewer2, cs.caseId, 'Actually two lamps');
    expect(store.get(cs.caseId).status).toBe('undone');
    expect(store.group('n1')).toEqual(['n1']);
    const codes = store.notifications().map((n) => n.code);
    expect(codes.filter((x) => x === 'unlinked')).toHaveLength(2);
  });
  it('cannot undo something that is not confirmed', () => {
    const { store, cs } = setup();
    expect(() => store.undo(reviewer, cs.caseId, 'valid reason')).toThrow(/pending/);
  });
  it('lets a party appeal, and a different reviewer reverses it', () => {
    const { store, cs } = setup();
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    const citizen = { id: 'cit-1', role: 'citizen', complaintId: 'p1' };
    store.appeal(citizen, cs.caseId, 'This is a different pole');
    expect(() => store.appeal(citizen, cs.caseId, 'again please')).toThrow(/already open/);
    expect(() => store.resolveAppeal(reviewer, cs.caseId, 'reversed', 'same person')).toThrow(/different reviewer/);
    store.resolveAppeal(reviewer2, cs.caseId, 'reversed', 'Verified on site');
    expect(store.get(cs.caseId).status).toBe('undone');
    expect(store.get(cs.caseId).appeal.status).toBe('reversed');
    expect(store.group('p1')).toEqual(['p1']);
  });
  it('lets an appeal be upheld and keeps the link', () => {
    const { store, cs } = setup();
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    store.appeal({ id: 'cit-1', role: 'citizen', complaintId: 'n1' }, cs.caseId, 'Please check again');
    store.resolveAppeal(reviewer2, cs.caseId, 'upheld', 'Link is correct');
    expect(store.get(cs.caseId).status).toBe('confirmed');
    expect(() => store.resolveAppeal(reviewer2, cs.caseId, 'upheld', 'again once more')).toThrow(/no open appeal/);
  });
  it('blocks appeals from non-parties and on unconfirmed cases', () => {
    const { store, cs } = setup();
    const stranger = { id: 'cit-9', role: 'citizen', complaintId: 'zzz' };
    expect(() => store.appeal(stranger, cs.caseId, 'not mine at all')).toThrow(/party/);
    expect(() => store.appeal({ id: 'cit-1', role: 'citizen', complaintId: 'n1' }, cs.caseId, 'too early')).toThrow(/pending/);
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    expect(() => store.appeal(stranger, cs.caseId, 'not mine at all')).toThrow(/party/);
    expect(() => store.resolveAppeal(reviewer2, cs.caseId, 'maybe', 'valid reason')).toThrow(/no open appeal|outcome/);
  });
  it('rejects bad detections and candidates', () => {
    const { store, det } = setup();
    expect(() => store.propose(system, { ...det, requiresHumanConfirmation: false }, det.candidates[0])).toThrow(/detection/);
    expect(() => store.propose(system, det, { ...det.candidates[0], complaintId: 'n1' })).toThrow(/candidate/);
    expect(() => store.propose(system, det, { ...det.candidates[0], score: 2 })).toThrow(/candidate/);
    expect(() => store.propose(system, det, { ...det.candidates[0], band: 'none' })).toThrow(/candidate/);
    expect(() => store.propose({ id: 'u', role: 'citizen' }, det, det.candidates[0])).toThrow(/not allowed/);
  });
  it('reports unknown cases', () => {
    const { store } = setup();
    expect(() => store.get('nope')).toThrow(/not found/);
  });
  it('chains a tamper-evident audit log with versions and no text', () => {
    const { store, cs } = setup();
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    store.undo(reviewer2, cs.caseId, 'Actually two lamps');
    const log = store.auditLog();
    expect(log.map((e) => e.type)).toEqual(['proposed', 'confirmed', 'undone']);
    expect(verifyAuditLog(log)).toEqual({ ok: true, brokenAt: null });
    expect(log.every((e) => e.modelVersion === MODEL_VERSION && e.ruleVersion === RULE_VERSION)).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Looks the same|Actually two lamps|street/i);
    const tampered = log.map((e) => ({ ...e }));
    tampered[1].actorId = 'someone-else';
    expect(verifyAuditLog(tampered)).toEqual({ ok: false, brokenAt: 1 });
    expect(verifyAuditLog([log[0], log[2]]).ok).toBe(false);
  });
  it('merges transitive links into one group and splits again on undo', () => {
    const { store, cs } = setup();
    const d2 = detectDuplicates(c('p1', EN_B), [c('q1', EN_A)]);
    const cs2 = store.propose(system, d2, d2.candidates[0]);
    store.confirm(reviewer, cs.caseId, 'Looks the same');
    store.confirm(reviewer, cs2.caseId, 'Looks the same');
    expect(store.group('q1')).toEqual(['n1', 'p1', 'q1']);
    store.undo(reviewer, cs.caseId, 'Wrong link here');
    expect(store.group('q1')).toEqual(['p1', 'q1']);
  });
  it('caps the audit log length', () => {
    const store = createDuplicateCaseStore({ config: { maxAuditEvents: 5 } });
    for (let i = 0; i < 12; i += 1) {
      expect(() => store.confirm({ id: 'u', role: 'citizen' }, 'x', 'valid reason')).toThrow();
    }
    expect(store.auditLog()).toHaveLength(5);
  });
});

// Synthetic labelled evaluation set. Labels were assigned by the test author.
const LABELLED = [
  { a: c('1a', EN_A), b: c('1b', EN_B), label: true, language: 'en' },
  { a: c('2a', EN_A), b: c('2b', EN_A, { channel: 'call_centre' }), label: true, language: 'en' },
  { a: c('3a', EN_A), b: c('3b', EN_OTHER), label: false, language: 'en' },
  { a: c('4a', EN_A), b: c('4b', EN_B, { assetId: 'LAMP-8' }), label: false, language: 'en' },
  { a: c('5a', HI_A, { language: 'hi' }), b: c('5b', HI_B, { language: 'hi' }), label: true, language: 'hi' },
  { a: c('6a', HI_A, { language: 'hi' }), b: c('6b', HI_OTHER, { language: 'hi' }), label: false, language: 'hi' },
  { a: c('7a', 'light off'), b: c('7b', 'light off'), label: true, language: 'en' },
  { a: c('8a', 'no water'), b: c('8b', 'light off'), label: false, language: 'en' },
  { a: c('9a', 'bad'), b: 'garbage', label: true, language: 'en' },
];

describe('evaluation and threshold tuning', () => {
  it('computes precision, recall, per-language and low-quality breakdowns', () => {
    const r = evaluatePairs(LABELLED, { threshold: 0.8 });
    expect(r.skipped).toBe(1);
    expect(r.overall.n).toBe(8);
    expect(r.overall.tp + r.overall.fp + r.overall.fn + r.overall.tn).toBe(8);
    expect(Object.keys(r.byLanguage).sort()).toEqual(['en', 'hi']);
    expect(r.lowQuality.n).toBe(2);
    expect(r.normalQuality.n).toBe(6);
    expect(r.overall.precision).toBe(1);
    expect(r.modelVersion).toBe(MODEL_VERSION);
  });
  it('reports null (not 0 or 1) when a metric is undefined', () => {
    const r = evaluatePairs([{ a: c('1a', EN_A), b: c('1b', EN_OTHER), label: false }], { threshold: 0.99 });
    expect(r.overall.precision).toBeNull();
    expect(r.overall.recall).toBeNull();
  });
  it('tunes the lowest threshold that meets the precision target', () => {
    const r = tuneThreshold(LABELLED, { minPrecision: 1 });
    expect(r.chosen).not.toBeNull();
    expect(r.chosen.precision).toBe(1);
    const earlier = r.table.filter((row) => row.threshold < r.chosen.threshold && row.tp > 0);
    expect(earlier.every((row) => row.precision < 1)).toBe(true);
    expect(r.table[0].threshold).toBe(0);
    expect(r.table.at(-1).threshold).toBe(1);
  });
  it('returns chosen = null when the target is unreachable', () => {
    const bad = [{ a: c('1a', EN_A), b: c('1b', EN_A), label: false }];
    expect(tuneThreshold(bad, { minPrecision: 0.9 }).chosen).toBeNull();
  });
  it('validates tuning parameters', () => {
    expect(() => tuneThreshold(LABELLED, { minPrecision: 0 })).toThrow(DuplicateGrievanceError);
    expect(() => tuneThreshold(LABELLED, { step: 0 })).toThrow(DuplicateGrievanceError);
  });
  it('is deterministic', () => {
    expect(tuneThreshold(LABELLED, { minPrecision: 0.9 })).toEqual(tuneThreshold(LABELLED, { minPrecision: 0.9 }));
  });
});
