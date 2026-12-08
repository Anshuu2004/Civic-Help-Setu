import { describe, expect, it } from 'vitest';
import {
  CounterIntakeError,
  DEFAULT_CONFIG,
  DISCLAIMER,
  SUPPORTED_SCRIPTS,
  aggregateAnalytics,
  benchmarkByScript,
  binarize,
  createCounterRecord,
  createOfflineQueue,
  describeUncertainty,
  deskew,
  detectScript,
  editDistance,
  estimateSkew,
  medianFilter3,
  otsuThreshold,
  postProcess,
  preprocessPage,
  toAsciiDigits,
  verifyAuditLog,
} from './handwrittenCounterIntakeService';

// Everything here is SYNTHETIC: images are drawn bars and seeded noise, names and numbers
// are invented, and the "recogniser" output is written by hand. No real handwriting model
// or real citizen data is used, so nothing here measures real recognition accuracy.
const NOW = Date.parse('2026-12-08T10:00:00Z');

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

// White page with horizontal ink bars standing in for text lines.
function barsImage(w = 200, h = 120, rows = [20, 40, 60, 80, 100]) {
  const data = new Uint8Array(w * h).fill(255);
  for (const r of rows) for (let y = r; y < r + 3; y += 1) for (let x = 15; x < w - 15; x += 1) data[y * w + x] = 0;
  return { width: w, height: h, data };
}
const inkCount = (img) => img.data.reduce((n, v) => n + (v < 128 ? 1 : 0), 0);

describe('image checks', () => {
  it('rejects malformed images and oversized images', () => {
    const bad = [null, {}, { width: 2, height: 2, data: new Uint8Array(3) }, { width: 0, height: 1, data: new Uint8Array(0) }, { width: 1.5, height: 2, data: new Uint8Array(3) }, { width: 5000, height: 1, data: new Uint8Array(5000) }, { width: 2, height: 2, data: [1, 2, 3, 4] }];
    for (const img of bad) expect(() => medianFilter3(img)).toThrow(CounterIntakeError);
    expect(() => otsuThreshold({ width: 3000, height: 3000, data: new Uint8Array(9000000) })).toThrow(/size limits/);
  });
});

describe('denoise and threshold', () => {
  it('median filter removes isolated salt-and-pepper noise and keeps strokes', () => {
    const img = barsImage();
    const rnd = mulberry32(7);
    const noisy = { ...img, data: img.data.slice() };
    for (let i = 0; i < 150; i += 1) {
      const x = Math.floor(rnd() * img.width);
      const y = Math.floor(rnd() * img.height);
      noisy.data[y * img.width + x] = rnd() < 0.5 ? 0 : 255;
    }
    const clean = medianFilter3(noisy);
    const diff = clean.data.reduce((n, v, i) => n + (v !== img.data[i] ? 1 : 0), 0);
    const noiseDiff = noisy.data.reduce((n, v, i) => n + (v !== img.data[i] ? 1 : 0), 0);
    expect(diff).toBeLessThan(noiseDiff / 3);
  });
  it('does not change a flat image and does not modify its input', () => {
    const flat = { width: 4, height: 4, data: new Uint8Array(16).fill(200) };
    const copy = flat.data.slice();
    expect(Array.from(medianFilter3(flat).data)).toEqual(Array.from(copy));
    expect(Array.from(flat.data)).toEqual(Array.from(copy));
  });
  it('Otsu separates dark ink from light paper', () => {
    const t = otsuThreshold(barsImage());
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(255);
    const bin = binarize(barsImage());
    expect(new Set(bin.data)).toEqual(new Set([0, 255]));
    expect(inkCount(bin)).toBe(inkCount(barsImage()));
    expect(otsuThreshold({ width: 2, height: 2, data: new Uint8Array(4).fill(90) })).toBe(128);
  });
});

describe('skew estimation and deskew', () => {
  it('finds near-zero tilt on straight lines', () => {
    const r = estimateSkew(barsImage());
    expect(r.angleDeg).toBe(0);
  });
  it.each([4, -6, 10])('recovers a %i degree tilt within one degree and straightens it', (deg) => {
    const tilted = deskew(barsImage(240, 160, [30, 55, 80, 105, 130]), deg);
    const est = estimateSkew(tilted);
    expect(est.confident).toBe(true);
    expect(Math.abs(est.angleDeg + deg)).toBeLessThanOrEqual(1);
    const fixed = deskew(tilted, est.angleDeg);
    expect(Math.abs(estimateSkew(fixed).angleDeg)).toBeLessThanOrEqual(1);
  });
  it('is not confident on a blank page', () => {
    const blank = { width: 50, height: 50, data: new Uint8Array(2500).fill(255) };
    expect(estimateSkew(blank)).toEqual({ angleDeg: 0, confident: false });
  });
  it('validates parameters', () => {
    expect(() => estimateSkew(barsImage(), { maxAngle: 0 })).toThrow(/maxAngle/);
    expect(() => deskew(barsImage(), 90)).toThrow(/angle/);
    expect(() => deskew(barsImage(), NaN)).toThrow(/angle/);
  });
  it('is deterministic', () => {
    const t = deskew(barsImage(), 5);
    expect(estimateSkew(t)).toEqual(estimateSkew(t));
    expect(Array.from(deskew(t, 2).data)).toEqual(Array.from(deskew(t, 2).data));
  });
  it('preprocessPage reports its steps and leaves the original alone', () => {
    const orig = deskew(barsImage(240, 160, [30, 55, 80, 105, 130]), 5);
    const copy = orig.data.slice();
    const r = preprocessPage(orig);
    expect(r.steps).toMatchObject({ denoise: 'median3', deskewed: true });
    expect(Array.from(orig.data)).toEqual(Array.from(copy));
    expect(Math.abs(estimateSkew(r.image).angleDeg)).toBeLessThanOrEqual(1);
    const straight = preprocessPage(barsImage());
    expect(straight.steps.deskewed).toBe(false);
  });
});

describe('script detection and post-processing', () => {
  it('detects scripts and mixed text', () => {
    expect(detectScript('hello').dominant).toBe('Latn');
    expect(detectScript('\u0928\u092e\u0938\u094d\u0924\u0947').dominant).toBe('Deva');
    expect(detectScript('\u0ba4\u0bae\u0bbf\u0bb4\u0bcd').dominant).toBe('Taml');
    expect(detectScript('\u0c24\u0c46\u0c32\u0c41\u0c17\u0c41').dominant).toBe('Telu');
    expect(detectScript('\u0a97\u0ac1\u0a9c\u0ab0\u0abe\u0aa4\u0ac0').dominant).toBe('Gujr');
    const mixed = detectScript('abc \u0928\u092e\u0938\u094d\u0924\u0947');
    expect(mixed.mixed).toBe(true);
    expect(detectScript('12345').dominant).toBeNull();
    expect(detectScript('').mixed).toBe(false);
    expect(SUPPORTED_SCRIPTS).toContain('Mlym');
  });
  it('converts native digits', () => {
    expect(toAsciiDigits('\u0967\u0968\u0969\u09e6\u0be7')).toBe('123' + '01');
  });
  it('replaces look-alike letters only in digit-like fields and says so', () => {
    const r = postProcess('98OO1 2S4B9', 'phone');
    expect(r.text).toBe('9800125489');
    expect(r.flags).toContain('look_alike_letters_replaced');
    const t = postProcess('Bob 1O', 'text');
    expect(t.text).toBe('Bob 1O');
    expect(t.flags).not.toContain('look_alike_letters_replaced');
  });
  it('flags native digits, odd shapes and empty values', () => {
    expect(postProcess('\u096f\u096e\u096d\u096c\u096b\u096a\u0969\u0968\u0967\u0966', 'phone').flags).toContain('native_digits_converted');
    expect(postProcess('12345', 'phone').flags).toContain('phone_shape');
    expect(postProcess('12a', 'digits').flags).toContain('not_all_digits');
    expect(postProcess('  ', 'text').flags).toContain('empty');
    expect(postProcess('01/02/2020', 'date').text).toBe('01/02/2020');
  });
  it('strips control and bidi characters and flags mixed scripts', () => {
    const r = postProcess('ab\u0000\u202ecd \u0928\u092e', 'text');
    expect(r.text.includes(String.fromCharCode(0)) || r.text.includes(String.fromCharCode(0x202e))).toBe(false);
    expect(r.flags).toContain('mixed_script');
    expect(postProcess(null).text).toBe('');
  });
});

const schema = () => ({
  id: 'demo-counter-form',
  version: 1,
  fields: [
    { key: 'fullName', label: 'Full name', type: 'text', expectedScript: 'Deva' },
    { key: 'phone', label: 'Phone', type: 'phone' },
    { key: 'village', label: 'Village', type: 'text' },
  ],
});
const staff = { id: 'staff-1', role: 'counter_staff' };
const staff2 = { id: 'staff-2', role: 'supervisor' };
const recog = () => ({
  engine: { name: 'fake-htr', version: '0.1' },
  preprocess: { version: 'preprocess-js-1' },
  fields: [
    { key: 'fullName', text: '\u0930\u093e\u092e \u0915\u0941\u092e\u093e\u0930', confidence: 0.95 },
    { key: 'phone', text: '98OO123456', confidence: 0.6 },
    { key: 'village', text: 'Demo Pur', confidence: 0.8 },
  ],
});
const mk = (r = recog()) => createCounterRecord(schema(), r, { now: () => NOW });

describe('counter record and staff verification', () => {
  it('shows the least certain fields first', () => {
    const rec = mk();
    const list = rec.reviewList();
    expect(list[0].key).toBe('phone');
    expect(list[0].uncertainty.level).toBe('high_uncertainty');
    expect(list.at(-1).key).toBe('fullName');
    expect(list.find((f) => f.key === 'phone').text).toBe('9800123456');
  });
  it('requires staff to verify every field, one by one', () => {
    const rec = mk();
    expect(() => rec.complete(staff)).toThrow(/verify every field/);
    rec.verify(staff, 'fullName');
    rec.verify(staff, 'phone');
    expect(rec.status()).toEqual({ complete: false, unverified: ['village'] });
    rec.verify(staff2, 'village');
    const out = rec.complete(staff);
    expect(out.values.phone).toBe('9800123456');
    expect(out.verifiedBy).toEqual(['staff-1', 'staff-2']);
    expect(out.disclaimer).toBe(DISCLAIMER);
    expect(DISCLAIMER).toMatch(/does not decide, promise or imply eligibility/);
    expect(() => rec.verify(staff, 'phone')).toThrow(/closed/);
  });
  it('an edit clears earlier verification', () => {
    const rec = mk();
    rec.verify(staff, 'village');
    rec.edit(staff2, 'village', 'Demo Nagar');
    expect(rec.status().unverified).toContain('village');
  });
  it('only counter staff and supervisors can act, and denials are logged', () => {
    const rec = mk();
    for (const who of [null, {}, { id: 'u', role: 'citizen' }, { id: 'sys', role: 'system' }, { id: 'bad id', role: 'counter_staff' }]) {
      expect(() => rec.verify(who, 'phone')).toThrow(/staff/);
      expect(() => rec.edit(who, 'phone', '1')).toThrow(/staff/);
    }
    expect(rec.auditLog().filter((e) => e.type === 'denied')).toHaveLength(10);
  });
  it('rejects unknown fields and oversized values', () => {
    const rec = mk();
    expect(() => rec.verify(staff, '__proto__')).toThrow(/unknown field/);
    expect(() => rec.edit(staff, 'village', 'x'.repeat(DEFAULT_CONFIG.maxValueLength + 1))).toThrow(/text required/);
    expect(() => rec.edit(staff, 'village', 5)).toThrow(/text required/);
  });
  it('flags an unexpected script', () => {
    const rec = mk(recog());
    rec.edit(staff, 'fullName', 'Ram Kumar');
    const f = rec.reviewList().find((x) => x.key === 'fullName');
    expect(f.uncertainty.reasons).toContain('unexpected_script');
  });
  it('opens empty for typing when the recogniser failed', () => {
    for (const bad of [null, undefined, {}, { engine: { name: 'x', version: '1' }, fields: 'no' }]) {
      const rec = createCounterRecord(schema(), bad, { now: () => NOW });
      expect(rec.reviewList().every((f) => f.source === 'manual' && f.text === '')).toBe(true);
      expect(rec.auditLog()[0].mode).toBe('manual');
    }
    const rec = createCounterRecord(schema(), null, { now: () => NOW });
    rec.edit(staff, 'fullName', 'Ravi');
    rec.verify(staff, 'fullName');
    rec.edit(staff, 'phone', '');
    rec.verify(staff, 'phone');
    rec.verify(staff, 'village');
    expect(rec.complete(staff).values.fullName).toBe('Ravi');
  });
  it('drops malformed recogniser items', () => {
    const r = recog();
    r.fields.push({ key: 'nope', text: 'x', confidence: 0.5 }, { key: 'village', text: 'dup', confidence: 0.5 }, { key: 'phone', text: 'x', confidence: 3 });
    expect(mk(r).auditLog()[0].dropped).toBe(3);
  });
  it('rejects bad schemas', () => {
    const bad = [null, {}, { ...schema(), id: 'a b' }, { ...schema(), fields: [] }, { ...schema(), fields: [{ key: 'faceImage', label: 'x', type: 'text' }] }, { ...schema(), fields: [{ key: 'a', label: 'x', type: 'weird' }] }, { ...schema(), fields: [{ key: 'a', label: 'x', type: 'text', expectedScript: 'Klingon' }] }, { ...schema(), fields: [{ key: 'a', label: 'x', type: 'text' }, { key: 'a', label: 'y', type: 'text' }] }];
    for (const s of bad) expect(() => createCounterRecord(s, null)).toThrow(CounterIntakeError);
  });
  it('audit chain holds ids, keys, bands and versions, never values', () => {
    const rec = mk();
    rec.edit(staff, 'village', 'Demo Nagar');
    rec.verify(staff, 'village');
    const log = rec.auditLog();
    expect(verifyAuditLog(log).ok).toBe(true);
    expect(log[0]).toMatchObject({ engineName: 'fake-htr', engineVersion: '0.1', preprocessVersion: 'preprocess-js-1' });
    expect(JSON.stringify(log)).not.toMatch(/Nagar|Demo Pur|9800/);
    const bad = log.map((e) => ({ ...e }));
    bad[1].staffId = 'someone';
    expect(verifyAuditLog(bad)).toEqual({ ok: false, brokenAt: 1 });
  });
  it('wipes values from memory after completion and analytics have no values', () => {
    const rec = mk();
    rec.edit(staff, 'phone', '9800123457');
    for (const k of ['fullName', 'phone', 'village']) rec.verify(staff, k);
    const out = rec.complete(staff);
    expect(out.analytics.perField.phone).toMatchObject({ band: 'low', corrected: 1, distance: 'small' });
    expect(out.analytics.totals).toEqual({ shown: 3, corrected: 1 });
    expect(JSON.stringify(out.analytics)).not.toMatch(/9800/);
    expect(rec.analytics().totals.shown).toBe(3);
  });
  it('describeUncertainty covers each level', () => {
    expect(describeUncertainty({ band: 'high', flags: [], script: 'Latn', expectedScript: null }).level).toBe('low_uncertainty');
    expect(describeUncertainty({ band: 'medium', flags: [], script: null, expectedScript: null }).level).toBe('some_uncertainty');
    expect(describeUncertainty({ band: 'low', flags: ['empty'], script: null, expectedScript: null }).level).toBe('high_uncertainty');
  });
});

describe('correction analytics aggregation', () => {
  function oneSession(corrected) {
    const rec = mk();
    if (corrected) rec.edit(staff, 'phone', '9800123457');
    return rec.analytics();
  }
  it('computes rates and hides small groups', () => {
    const list = Array.from({ length: 6 }, (_, i) => oneSession(i < 2));
    const agg = aggregateAnalytics(list);
    const phone = agg.rows.find((r) => r.field === 'phone');
    expect(phone).toMatchObject({ shown: 6, corrected: 2, correctionRate: 0.333 });
    expect(aggregateAnalytics(list.slice(0, 3)).rows).toEqual([]);
    expect(aggregateAnalytics(list.slice(0, 3)).suppressedGroups).toBeGreaterThan(0);
    expect(aggregateAnalytics([])).toEqual({ rows: [], suppressedGroups: 0 });
  });
});

describe('benchmark by script', () => {
  const mkSamples = (script, n, wrongEvery) =>
    Array.from({ length: n }, (_, i) => ({ script, expected: 'abcdefghij', actual: wrongEvery && i % wrongEvery === 0 ? 'abcdefghxx' : 'abcdefghij' }));
  it('reports CER per script, names the worst and flags small samples', () => {
    const samples = [...mkSamples('Latn', 40, 0), ...mkSamples('Deva', 40, 2), ...mkSamples('Taml', 5, 0), { script: 'Klingon', expected: 'a', actual: 'a' }, { script: 'Latn', expected: '', actual: 'x' }, null];
    const r = benchmarkByScript(samples, { maxCer: 0.05 });
    expect(r.scripts.Latn).toMatchObject({ n: 40, cer: 0, exactMatchRate: 1, lowSample: false, meetsTarget: true });
    expect(r.scripts.Deva).toMatchObject({ n: 40, cer: 0.1, exactMatchRate: 0.5, meetsTarget: false });
    expect(r.scripts.Taml.lowSample).toBe(true);
    expect(r.scripts.Taml.meetsTarget).toBe(false);
    expect(r.worst).toBe('Deva');
    expect(r.skipped).toBe(3);
    expect(r.pooled).toBeUndefined();
  });
  it('handles empty input and no target', () => {
    expect(benchmarkByScript([])).toEqual({ scripts: {}, worst: null, skipped: 0 });
    expect(benchmarkByScript(mkSamples('Latn', 40, 0)).scripts.Latn.meetsTarget).toBeNull();
  });
  it('uses canonical composition so equivalent text is not an error', () => {
    const r = benchmarkByScript([{ script: 'Latn', expected: 'e\u0301', actual: '\u00e9' }]);
    expect(r.scripts.Latn.cer).toBe(0);
    expect(editDistance('abc', 'abd')).toBe(1);
  });
});

describe('offline queue', () => {
  const seal = (s) => `SEALED:${encodeURIComponent(s)}`;
  const unseal = (s) => decodeURIComponent(s.slice(7));
  const completed = (name = 'Demo') => {
    const rec = mk();
    rec.edit(staff, 'village', name);
    for (const k of ['fullName', 'phone', 'village']) rec.verify(staff, k);
    return rec.complete(staff);
  };
  function qSetup(extra = {}) {
    let t = NOW;
    const q = createOfflineQueue({ seal, unseal, now: () => t, ...extra });
    return { q, tick: (ms) => { t += ms; }, now: () => t };
  }
  it('refuses to run without sealing functions', () => {
    expect(() => createOfflineQueue({})).toThrow(/seal/);
    expect(() => createOfflineQueue({ seal })).toThrow(/seal/);
  });
  it('enqueues idempotently and only accepts completed, verified records', () => {
    const { q } = qSetup();
    expect(() => q.enqueue({ values: {} }, 'k1')).toThrow(/completed/);
    expect(() => q.enqueue(completed(), 'bad key!')).toThrow(/idempotency/);
    const a = q.enqueue(completed(), 'k1');
    const b = q.enqueue(completed('Other'), 'k1');
    expect(b.id).toBe(a.id);
    expect(q.list()).toHaveLength(1);
  });
  it('syncs oldest first, wipes the payload, and never stores plaintext', async () => {
    const { q, tick } = qSetup();
    q.enqueue(completed(), 'k1');
    tick(10);
    q.enqueue(completed('Second'), 'k2');
    const order = [];
    const res = await q.sync(async (payload, key) => {
      order.push(key);
      expect(payload.disclaimer).toBe(DISCLAIMER);
      return { ok: true };
    });
    expect(order).toEqual(['k1', 'k2']);
    expect(res.synced).toEqual(['k1', 'k2']);
    expect(q.stats().synced).toBe(2);
    expect(JSON.stringify(q.list())).not.toMatch(/Demo|9800/);
    const again = await q.sync(async () => ({ ok: true }));
    expect(again.synced).toEqual([]);
  });
  it('retries failures with exponential backoff and escalates to needs_attention', async () => {
    const { q, tick } = qSetup({ config: { maxAttempts: 3, baseBackoffMs: 1000, maxBackoffMs: 3000 } });
    q.enqueue(completed(), 'k1');
    const fail = async () => ({ ok: false, error: 'offline' });
    await q.sync(fail);
    expect(q.list()[0]).toMatchObject({ status: 'failed', attempts: 1, lastError: 'offline' });
    const calls = [];
    await q.sync(async () => { calls.push(1); return { ok: true }; });
    expect(calls).toHaveLength(0);
    tick(1000);
    await q.sync(fail);
    expect(q.list()[0].attempts).toBe(2);
    tick(2000);
    await q.sync(fail);
    expect(q.list()[0].status).toBe('needs_attention');
    tick(10000);
    const r = await q.sync(async () => ({ ok: true }));
    expect(r.synced).toEqual([]);
    q.retry('k1');
    expect((await q.sync(async () => ({ ok: true }))).synced).toEqual(['k1']);
    expect(() => q.retry('k1')).toThrow(/needs_attention/);
  });
  it('treats a thrown sender as a failure and caps backoff', async () => {
    const { q } = qSetup({ config: { baseBackoffMs: 1000, maxBackoffMs: 1500, maxAttempts: 99 } });
    q.enqueue(completed(), 'k1');
    await q.sync(async () => { throw new Error('boom'); });
    expect(q.list()[0]).toMatchObject({ status: 'failed', lastError: 'send_threw' });
    expect(q.list()[0].nextAttemptAt).toBe(NOW + 1000);
  });
  it('never drops stale unsynced items, it flags them for a person', () => {
    const { q, tick } = qSetup({ config: { maxAgeMs: 1000 } });
    q.enqueue(completed(), 'k1');
    tick(1001);
    expect(q.sweep()).toBe(1);
    expect(q.stats().needs_attention).toBe(1);
    expect(q.list()).toHaveLength(1);
  });
  it('limits queue size and purges only old synced metadata', async () => {
    const { q, tick } = qSetup({ config: { maxQueue: 2, maxAgeMs: 1000 } });
    q.enqueue(completed(), 'k1');
    q.enqueue(completed(), 'k2');
    expect(() => q.enqueue(completed(), 'k3')).toThrow(/full/);
    await q.sync(async (_p, key) => ({ ok: key === 'k1' }));
    tick(2000);
    expect(q.purgeSynced()).toBe(1);
    expect(q.list().map((i) => i.id)).toEqual(['k2']);
  });
  it('requires a sender function', async () => {
    const { q } = qSetup();
    await expect(q.sync(null)).rejects.toThrow(/send function/);
  });
});
