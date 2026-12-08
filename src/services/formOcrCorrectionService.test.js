import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  FormOcrError,
  aggregateAnalytics,
  checkValue,
  createManualSession,
  createReviewSession,
  editDistance,
  maskForDisplay,
  normalizeValue,
  parseDate,
  toAsciiDigits,
  validateSchema,
  verhoeffCheckDigit,
  verhoeffValid,
  verifyAuditLog,
} from './formOcrCorrectionService';

// All form data below is SYNTHETIC. The 12-digit "id" number is generated in the test from
// a made-up prefix plus a computed check digit. It is not a real person's number.
const prefix = '23456789012';
const SYNTH_ID = prefix + verhoeffCheckDigit(prefix);
const NOW = Date.parse('2026-12-08T10:00:00Z');

const schema = () => ({
  id: 'demo-application',
  version: 1,
  title: 'Demo application',
  fields: [
    { key: 'fullName', label: 'Full name', type: 'text', required: true, maxLength: 60 },
    { key: 'dob', label: 'Date of birth', type: 'date', required: true },
    { key: 'age', label: 'Age', type: 'number' },
    { key: 'phone', label: 'Phone', type: 'phone' },
    { key: 'pin', label: 'PIN code', type: 'pincode' },
    { key: 'idNumber', label: 'Identity number', type: 'aadhaar' },
    { key: 'validFrom', label: 'Valid from', type: 'date' },
    { key: 'validTo', label: 'Valid to', type: 'date' },
    { key: 'kind', label: 'Kind', type: 'enum', options: ['new', 'renewal'] },
  ],
  crossChecks: [
    { id: 'dates', type: 'order', a: 'validFrom', b: 'validTo' },
    { id: 'age-dob', type: 'age_matches_dob', dob: 'dob', age: 'age' },
  ],
});

const engine = { name: 'fake-ocr', version: '0.0.1' };
const ocr = (fields) => ({ engine, fields });
const f = (key, text, confidence, script) => ({ key, text, confidence, ...(script ? { script } : {}) });

const sample = () =>
  ocr([
    f('fullName', 'Asha Demo', 0.97, 'Latn'),
    f('dob', '15/08/1990', 0.95, 'Latn'),
    f('age', '36', 0.92, 'Latn'),
    f('phone', '9876543210', 0.8, 'Latn'),
    f('pin', '560001', 0.55, 'Latn'),
    f('idNumber', SYNTH_ID, 0.91, 'Latn'),
    f('kind', 'new', 0.99, 'Latn'),
  ]);

const make = (o = sample(), opts = {}) => createReviewSession(schema(), o, { now: () => NOW, ...opts });

describe('helpers', () => {
  it('maps native-script digits to ASCII', () => {
    expect(toAsciiDigits('\u0967\u0968\u0969')).toBe('123');
    expect(toAsciiDigits('\u09e6\u09e7')).toBe('01');
    expect(toAsciiDigits('\u0be6\u0be9a')).toBe('03a');
    expect(toAsciiDigits('x9')).toBe('x9');
    expect(toAsciiDigits(null)).toBe('');
  });
  it('normalises by field type and strips control characters', () => {
    expect(normalizeValue(' 98765 43210 ', 'phone')).toBe('9876543210');
    expect(normalizeValue('\u096f\u096e', 'number')).toBe('98');
    expect(normalizeValue('A@B.Org', 'email')).toBe('a@b.org');
    expect(normalizeValue('a\u0000\u202eb\n c', 'text')).toBe('a b c');
  });
  it('computes edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('same', 'same')).toBe(0);
  });
  it('parses dates strictly', () => {
    expect(parseDate('15/08/1990')).toBe('1990-08-15');
    expect(parseDate('1990-8-5')).toBe('1990-08-05');
    expect(parseDate('\u0967\u096b/\u0966\u096e/\u0967\u096f\u096f\u0966')).toBe('1990-08-15');
    expect(parseDate('29/02/2024')).toBe('2024-02-29');
    expect(parseDate('29/02/2023')).toBeNull();
    expect(parseDate('31/04/2024')).toBeNull();
    expect(parseDate('00/01/2024')).toBeNull();
    expect(parseDate('13/13/2024')).toBeNull();
    expect(parseDate('hello')).toBeNull();
    expect(parseDate(null)).toBeNull();
  });
  it('Verhoeff matches published examples and detects slips', () => {
    expect(verhoeffValid('2363')).toBe(true);
    expect(verhoeffValid('123451')).toBe(true);
    expect(verhoeffValid('2364')).toBe(false);
    expect(verhoeffValid('3263')).toBe(false);
    expect(verhoeffValid('')).toBe(false);
    expect(verhoeffValid('12a')).toBe(false);
    expect(verhoeffCheckDigit('236')).toBe(3);
    expect(verhoeffValid(SYNTH_ID)).toBe(true);
  });
  it('masks identity numbers only', () => {
    const idDef = { type: 'aadhaar' };
    expect(maskForDisplay(idDef, SYNTH_ID)).toBe(`XXXXXXXX${SYNTH_ID.slice(-4)}`);
    expect(maskForDisplay(idDef, '')).toBe('');
    expect(maskForDisplay({ type: 'phone' }, '9876543210')).toBe('9876543210');
  });
});

describe('checkValue (issues, not rejections)', () => {
  const def = (type, extra = {}) => ({ key: 'k', type, required: false, ...extra });
  const codes = (d, v) => checkValue(d, v, NOW).map((i) => i.code);
  it('flags format problems', () => {
    expect(codes(def('date'), '99/99/2020')).toEqual(['date_format']);
    expect(codes(def('date'), '01/01/2999')).toEqual(['date_in_future']);
    expect(codes(def('phone'), '12345')).toEqual(['phone_format']);
    expect(codes(def('phone'), '+919876543210')).toEqual([]);
    expect(codes(def('pincode'), '056001')).toEqual(['pincode_format']);
    expect(codes(def('email'), 'nope')).toEqual(['email_format']);
    expect(codes(def('number'), '12x')).toEqual(['number_format']);
    expect(codes(def('enum', { options: ['a'] }), 'b')).toEqual(['not_in_list']);
    expect(codes(def('text', { maxLength: 3 }), 'abcd')).toEqual(['too_long']);
  });
  it('flags identity-number format and checksum separately', () => {
    expect(codes(def('aadhaar'), '123')).toEqual(['id_number_format']);
    expect(codes(def('aadhaar'), '0'.repeat(12))).toEqual(['id_number_format']);
    const bad = SYNTH_ID.slice(0, 11) + ((Number(SYNTH_ID[11]) + 1) % 10);
    expect(codes(def('aadhaar'), bad)).toEqual(['id_number_checksum']);
    expect(codes(def('aadhaar'), SYNTH_ID)).toEqual([]);
  });
  it('flags only required empties', () => {
    expect(codes(def('text', { required: true }), '')).toEqual(['required_empty']);
    expect(codes(def('text'), '')).toEqual([]);
  });
});

describe('validateSchema', () => {
  it('accepts the demo schema', () => {
    expect(validateSchema(schema()).ok).toBe(true);
  });
  it.each([
    [{ id: 'a b' }],
    [{ version: 0 }],
    [{ fields: [] }],
    [{ fields: [{ key: 'Bad', label: 'x', type: 'text' }] }],
    [{ fields: [{ key: 'faceImage', label: 'x', type: 'text' }] }],
    [{ fields: [{ key: 'fingerprint', label: 'x', type: 'text' }] }],
    [{ fields: [{ key: 'a', label: 'x', type: 'weird' }] }],
    [{ fields: [{ key: 'a', label: 'x', type: 'enum' }] }],
    [{ fields: [{ key: 'a', label: 'x', type: 'text' }, { key: 'a', label: 'y', type: 'text' }] }],
    [{ crossChecks: [{ id: 'c', type: 'order', a: 'nope', b: 'dob' }] }],
  ])('rejects %j', (patch) => {
    expect(validateSchema({ ...schema(), ...patch }).ok).toBe(false);
  });
  it('rejects non-objects', () => {
    expect(validateSchema(null).ok).toBe(false);
  });
});

describe('session intake', () => {
  it('shows every field with confidence band and keeps nothing unreviewed by default', () => {
    const s = make();
    const v = s.view();
    expect(v.mode).toBe('ocr');
    const by = Object.fromEntries(v.fields.map((x) => [x.key, x]));
    expect(by.fullName.band).toBe('high');
    expect(by.phone.band).toBe('medium');
    expect(by.pin.band).toBe('low');
    expect(by.fullName.status).toBe('needs_review');
    expect(by.validFrom.status).toBe('pending');
    expect(s.readiness().ready).toBe(false);
  });
  it('masks the identity number in the view and in analytics and logs', () => {
    const s = make();
    const idField = s.view().fields.find((x) => x.key === 'idNumber');
    expect(idField.displayValue).not.toContain(SYNTH_ID);
    expect(idField.masked).toBe(true);
    s.confirm('idNumber');
    s.reveal('idNumber');
    const dump = JSON.stringify([s.auditLog(), s.analytics()]);
    expect(dump).not.toContain(SYNTH_ID);
    expect(dump).not.toContain('Asha');
  });
  it('drops malformed OCR items and counts them', () => {
    const s = make(ocr([f('fullName', 'A', 0.9), f('nope', 'x', 0.9), f('dob', 'x', 1.5), f('age', 5, 0.9), f('pin', '560001', 0.9, 'bad script!'), f('fullName', 'dup', 0.9)]));
    const started = s.auditLog()[0];
    expect(started.ingested).toBe(1);
    expect(started.dropped).toBe(5);
  });
  it('rejects raw image data and oversized blobs as text', () => {
    const s = make(ocr([f('fullName', 'data:image/png;base64,AAAA', 0.9), f('dob', 'x'.repeat(6000), 0.9)]));
    expect(s.auditLog()[0].ingested).toBe(0);
    expect(() => s.correct('fullName', 'data:image/png;base64,AAAA')).toThrow(/text required/);
    expect(() => s.correct('fullName', new Uint8Array(4))).toThrow(FormOcrError);
  });
  it('uses native-digit values after normalisation', () => {
    const s = make(ocr([f('pin', '\u096b\u096c\u0966\u0966\u0966\u0967', 0.95, 'Deva')]));
    expect(s.reveal('pin')).toBe('560001');
  });
  it('falls back to manual mode when the OCR result is unusable', () => {
    for (const bad of [null, undefined, {}, { engine, fields: 'x' }, { fields: [] }, { engine: { name: 1 }, fields: [] }]) {
      const s = createReviewSession(schema(), bad, { now: () => NOW });
      expect(s.mode).toBe('manual');
      expect(s.view().fields.every((x) => x.source === 'manual')).toBe(true);
    }
    expect(createManualSession(schema(), { now: () => NOW }).mode).toBe('manual');
  });
  it('rejects a bad schema and bad bands', () => {
    expect(() => createReviewSession({}, null)).toThrow(/schema/);
    expect(() => createReviewSession(schema(), null, { config: { mediumMin: 0.9, highMin: 0.5 } })).toThrow(/mediumMin/);
  });
  it('supports per-script confidence bands', () => {
    const s = make(ocr([f('fullName', 'x', 0.8, 'Deva'), f('dob', '15/08/1990', 0.8, 'Latn')]), { bandsByScript: { Deva: { highMin: 0.75, mediumMin: 0.5 } } });
    const by = Object.fromEntries(s.view().fields.map((x) => [x.key, x.band]));
    expect(by.fullName).toBe('high');
    expect(by.dob).toBe('medium');
  });
});

describe('review and correction', () => {
  it('bulk confirm covers only clean high-confidence fields', () => {
    const s = make();
    const keys = s.confirmHighConfidence();
    expect(keys.sort()).toEqual(['age', 'dob', 'fullName', 'idNumber', 'kind']);
    const by = Object.fromEntries(s.view().fields.map((x) => [x.key, x.status]));
    expect(by.phone).toBe('needs_review');
    expect(by.pin).toBe('needs_review');
  });
  it('bulk confirm skips high-confidence fields that have format issues', () => {
    const s = make(ocr([f('dob', '99/99/2020', 0.99)]));
    expect(s.confirmHighConfidence()).toEqual([]);
  });
  it('lets the user correct any value and tracks correction without storing values', () => {
    const s = make();
    s.correct('pin', '560002');
    s.correct('fullName', 'Asha D');
    const a = s.analytics();
    expect(a.perField.pin).toMatchObject({ band: 'low', corrected: 1, distance: 'small' });
    expect(a.perField.fullName.corrected).toBe(1);
    expect(a.totals).toEqual({ shown: 7, corrected: 2 });
    expect(JSON.stringify(a)).not.toMatch(/560002|Asha/);
  });
  it('re-checks a corrected value and clears old acknowledgements', () => {
    const s = make(ocr([f('pin', '56000', 0.9)]));
    expect(s.view().fields.find((x) => x.key === 'pin').issues[0].code).toBe('pincode_format');
    s.acknowledge('pin', 'pincode_format');
    expect(s.view().fields.find((x) => x.key === 'pin').issues[0].acknowledged).toBe(true);
    s.correct('pin', '5600');
    expect(s.view().fields.find((x) => x.key === 'pin').issues[0].acknowledged).toBe(false);
    s.correct('pin', '560001');
    expect(s.view().fields.find((x) => x.key === 'pin').issues).toEqual([]);
  });
  it('reports a correction that restores the same value as not corrected', () => {
    const s = make();
    s.correct('pin', '560001');
    expect(s.analytics().perField.pin.corrected).toBe(0);
  });
  it('rejects unknown fields and issues', () => {
    const s = make();
    expect(() => s.confirm('zzz')).toThrow(/unknown field/);
    expect(() => s.correct('__proto__', 'x')).toThrow(/unknown field/);
    expect(() => s.acknowledge('pin', 'nothing')).toThrow(/no such issue/);
  });
  it('fills a field the engine missed', () => {
    const s = make();
    s.correct('validFrom', '01/01/2026');
    expect(s.view().fields.find((x) => x.key === 'validFrom').status).toBe('corrected');
    expect(s.analytics().perField.validFrom).toBeUndefined();
  });
  it('reports cross-field issues without blocking', () => {
    const s = make();
    s.correct('validFrom', '01/06/2026');
    s.correct('validTo', '01/01/2026');
    s.correct('age', '60');
    const codes = s.view().crossIssues.map((c) => c.code).sort();
    expect(codes).toEqual(['age_dob_mismatch', 'dates_out_of_order']);
  });
  it('allows one year of slack on age and checks the birthday boundary', () => {
    const s = make(ocr([f('dob', '15/08/1990', 0.99), f('age', '35', 0.99)]));
    expect(s.view().crossIssues).toEqual([]);
    const t = make(ocr([f('dob', '15/08/1990', 0.99), f('age', '37', 0.99)]));
    expect(t.view().crossIssues).toEqual([]);
    const u = make(ocr([f('dob', '15/08/1990', 0.99), f('age', '38', 0.99)]));
    expect(u.view().crossIssues.map((c) => c.code)).toEqual(['age_dob_mismatch']);
  });
});

describe('submit', () => {
  function readyAll(s) {
    for (const x of s.view().fields) {
      if (x.status === 'needs_review') s.confirm(x.key);
    }
  }
  it('requires a person to confirm or correct every OCR field', () => {
    const s = make();
    expect(() => s.submit()).toThrow(/needs a person/);
    try {
      s.submit();
    } catch (e) {
      expect(e.readiness.unreviewed).toContain('phone');
    }
  });
  it('does not block on format issues, only needs them acknowledged, and the applicant keeps their value', () => {
    const s = make(ocr([f('fullName', 'Asha Demo', 0.99), f('dob', '99/99/2020', 0.99)]));
    readyAll(s);
    let err;
    try {
      s.submit();
    } catch (e) {
      err = e;
    }
    expect(err.readiness.unacknowledged).toEqual([{ field: 'dob', code: 'date_format' }]);
    s.acknowledge('dob', 'date_format');
    const out = s.submit();
    expect(out.values.dob).toBe('99/99/2020');
  });
  it('returns values once, then wipes the session', () => {
    const s = make();
    readyAll(s);
    for (const x of s.view().fields) for (const i of x.issues) if (!i.acknowledged) s.acknowledge(x.key, i.code);
    s.correct('validFrom', '');
    const out = s.submit();
    expect(out.values.fullName).toBe('Asha Demo');
    expect(out.values.idNumber).toBe(SYNTH_ID);
    expect(s.state).toBe('submitted');
    expect(s.wiped).toBe(true);
    expect(() => s.view()).toThrow(/submitted/);
    expect(() => s.reveal('fullName')).toThrow(FormOcrError);
    expect(JSON.stringify(s.auditLog())).not.toMatch(/Asha|560001/);
  });
  it('works fully in manual mode', () => {
    const s = createManualSession(schema(), { now: () => NOW });
    expect(s.readiness().unreviewed).toEqual(['fullName', 'dob']);
    s.correct('fullName', 'Ravi Demo');
    s.correct('dob', '01/02/1985');
    const out = s.submit();
    expect(out.values.fullName).toBe('Ravi Demo');
    expect(out.analytics.mode).toBe('manual');
    expect(out.analytics.totals.shown).toBe(0);
  });
  it('a required field left empty needs an explicit acknowledgement', () => {
    const s = createManualSession(schema(), { now: () => NOW });
    s.correct('fullName', 'Ravi Demo');
    s.correct('dob', '');
    expect(() => s.submit()).toThrow(/needs a person/);
    s.acknowledge('dob', 'required_empty');
    expect(s.submit().values.dob).toBe('');
  });
});

describe('transient processing', () => {
  it('expires after the TTL and wipes values', () => {
    let t = NOW;
    const s = createReviewSession(schema(), sample(), { now: () => t, config: { ttlMs: 1000 } });
    t += 999;
    expect(s.view().fields.length).toBeGreaterThan(0);
    t += 2;
    expect(() => s.view()).toThrow(/expired/);
    expect(s.state).toBe('expired');
    expect(s.wiped).toBe(true);
    expect(s.auditLog().at(-1).type).toBe('expired');
  });
  it('cancel wipes and blocks further use', () => {
    const s = make();
    s.cancel();
    s.cancel();
    expect(s.state).toBe('cancelled');
    expect(() => s.confirm('fullName')).toThrow(/cancelled/);
  });
});

describe('audit and accessibility', () => {
  it('chains audit events and records no values', () => {
    const s = make();
    s.confirm('fullName');
    s.correct('pin', '560009');
    const log = s.auditLog();
    expect(log.map((e) => e.type)).toEqual(['session_started', 'confirmed', 'corrected']);
    expect(log[0]).toMatchObject({ engineName: 'fake-ocr', engineVersion: '0.0.1', serviceVersion: expect.any(String), schemaVersion: 1 });
    expect(verifyAuditLog(log).ok).toBe(true);
    const bad = log.map((e) => ({ ...e }));
    bad[1].field = 'phone';
    expect(verifyAuditLog(bad)).toEqual({ ok: false, brokenAt: 1 });
    expect(JSON.stringify(log)).not.toMatch(/560009|Asha/);
  });
  it('announces fields in text with confidence and masks identity numbers', () => {
    const s = make();
    expect(s.announce('pin')).toMatch(/PIN code\. Read from your document, low confidence, please check carefully\. Value: 560001\./);
    expect(s.announce('idNumber')).not.toContain(SYNTH_ID);
    expect(s.announce('validFrom')).toMatch(/Not read, please type it\. Value: empty/);
    expect(s.announce('pin', { read: 'LU', low: 'LOW' })).toMatch(/LU, LOW\./);
  });
});

describe('aggregate analytics', () => {
  function sessionWith(pinText, corrected) {
    const s = make(ocr([f('pin', pinText, 0.6, 'Deva')]));
    if (corrected) s.correct('pin', '111111');
    return s.analytics();
  }
  it('computes correction rates and suppresses small groups', () => {
    const list = [...Array.from({ length: 6 }, (_, i) => sessionWith('560001', i < 3)), sessionWith('560001', true)];
    const agg = aggregateAnalytics(list, { minCount: 5 });
    expect(agg.rows).toHaveLength(1);
    expect(agg.rows[0]).toMatchObject({ field: 'pin', band: 'low', script: 'Deva', shown: 7, corrected: 4, correctionRate: 0.571 });
    const small = aggregateAnalytics(list.slice(0, 2), { minCount: 5 });
    expect(small.rows).toEqual([]);
    expect(small.suppressedGroups).toBe(1);
  });
  it('is deterministic and handles empty input', () => {
    expect(aggregateAnalytics([])).toEqual({ rows: [], suppressedGroups: 0 });
    const l = [sessionWith('560001', false)];
    expect(aggregateAnalytics(l, { minCount: 1 })).toEqual(aggregateAnalytics(l, { minCount: 1 }));
    expect(DEFAULT_CONFIG.minAnalyticsCount).toBeGreaterThan(1);
  });
});
