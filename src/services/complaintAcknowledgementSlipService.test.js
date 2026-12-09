import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SLIP_CONFIG,
  SLIP_STATE_KEY,
  SlipError,
  buildPdfFromBlocks,
  buildSlipBlocks,
  buildSlipFacts,
  createSlipStore,
  formatIst,
  pdfStringToBytes,
  slipFileName,
  validateConfig,
  validateSlipInput,
  wrapText,
} from './complaintAcknowledgementSlipService.js';

const NOW = new Date('2026-12-09T08:00:00Z');
const owner = { role: 'citizen', id: 'u1' };
const officer = { role: 'officer', id: 'o1' };
const admin = { role: 'admin', id: 'a1' };

const good = (over = {}) => ({
  referenceNumber: 'CHS-2026-000123',
  submittedAt: '2026-12-09T10:30:00+05:30',
  categoryId: 'water_supply',
  status: 'submitted',
  statusUrl: 'https://example.gov.in/status',
  ownerId: 'u1',
  ...over,
});

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m };
};

describe('validateSlipInput', () => {
  it('accepts a good complaint', () => {
    expect(validateSlipInput(good(), DEFAULT_SLIP_CONFIG, NOW)).toEqual([]);
  });

  it.each([
    ['empty reference', { referenceNumber: '' }, 'referenceNumber'],
    ['short reference', { referenceNumber: 'AB-1' }, 'referenceNumber'],
    ['long reference', { referenceNumber: 'A'.repeat(41) }, 'referenceNumber'],
    ['bad characters', { referenceNumber: 'CHS 2026 <b>' }, 'referenceNumber'],
    ['email in reference', { referenceNumber: 'a@b.example' }, 'referenceNumber'],
    ['12 digit number', { referenceNumber: '123456789012' }, 'referenceNumber'],
    ['10 digit number', { referenceNumber: '9876543210' }, 'referenceNumber'],
    ['no timezone', { submittedAt: '2026-12-09T10:30:00' }, 'submittedAt'],
    ['garbage time', { submittedAt: 'yesterday' }, 'submittedAt'],
    ['future time', { submittedAt: '2026-12-09T18:00:00+05:30' }, 'submittedAt'],
    ['ancient time', { submittedAt: '1999-01-01T00:00:00Z' }, 'submittedAt'],
    ['unknown category', { categoryId: 'nope' }, 'categoryId'],
    ['bad status', { status: 'approved' }, 'status'],
    ['missing url', { statusUrl: '' }, 'statusUrl'],
    ['http url', { statusUrl: 'http://example.gov.in/x' }, 'statusUrl'],
    ['non official host', { statusUrl: 'https://example.com/x' }, 'statusUrl'],
    ['lookalike host', { statusUrl: 'https://gov.in.evil.example/x' }, 'statusUrl'],
    ['javascript url', { statusUrl: 'javascript:alert(1)' }, 'statusUrl'],
    ['credentials in url', { statusUrl: 'https://user:pw@example.gov.in/x' }, 'statusUrl'],
    ['token in query', { statusUrl: 'https://example.gov.in/x?token=abc' }, 'statusUrl'],
    ['phone in query', { statusUrl: 'https://example.gov.in/x?mobile=1' }, 'statusUrl'],
    ['huge url', { statusUrl: `https://example.gov.in/${'a'.repeat(300)}` }, 'statusUrl'],
  ])('rejects %s', (_n, over, field) => {
    const errors = validateSlipInput(good(over), DEFAULT_SLIP_CONFIG, NOW);
    expect(errors.map((e) => e.field)).toContain(field);
  });

  it('allows a plain status URL with a harmless query', () => {
    expect(validateSlipInput(good({ statusUrl: 'https://x.example.nic.in/s?id=7' }), DEFAULT_SLIP_CONFIG, NOW)).toEqual([]);
  });

  it('handles non-object input', () => {
    expect(validateSlipInput(null, DEFAULT_SLIP_CONFIG, NOW)[0].field).toBe('complaint');
    expect(validateSlipInput('x', DEFAULT_SLIP_CONFIG, NOW)[0].field).toBe('complaint');
  });

  it('accepts a time exactly at the allowed skew and rejects just beyond it', () => {
    expect(validateSlipInput(good({ submittedAt: '2026-12-09T08:05:00Z' }), DEFAULT_SLIP_CONFIG, NOW)).toEqual([]);
    expect(validateSlipInput(good({ submittedAt: '2026-12-09T08:05:01Z' }), DEFAULT_SLIP_CONFIG, NOW).map((e) => e.field)).toContain('submittedAt');
  });

  it('honours configured prefixes and length limits', () => {
    const cfg = { ...DEFAULT_SLIP_CONFIG, referencePrefixes: ['MCD'], referenceMinLength: 8, referenceMaxLength: 12 };
    expect(validateSlipInput(good({ referenceNumber: 'CHS-2026-000123' }), cfg, NOW).map((e) => e.field)).toContain('referenceNumber');
    expect(validateSlipInput(good({ referenceNumber: 'mcd-123456' }), cfg, NOW)).toEqual([]);
    expect(validateSlipInput(good({ referenceNumber: 'MCD-123' }), cfg, NOW).map((e) => e.field)).toContain('referenceNumber');
  });
});

describe('buildSlipFacts permissions and states', () => {
  it('refuses a draft with a clear code', () => {
    expect(() => buildSlipFacts(good({ status: 'draft' }), owner, DEFAULT_SLIP_CONFIG, NOW)).toThrowError(
      expect.objectContaining({ code: 'DRAFT_NOT_ELIGIBLE' }),
    );
  });

  it('lets the owner create a submitted slip', () => {
    const f = buildSlipFacts(good(), owner, DEFAULT_SLIP_CONFIG, NOW);
    expect(f.referenceNumber).toBe('CHS-2026-000123');
    expect(f.submittedAtText).toBe('2026-12-09 10:30 IST (UTC+05:30)');
    expect(f.categoryLabel).toBe('Water supply');
    expect(f.statusLabel).toMatch(/acknowledgement of receipt only/);
  });

  it('blocks a citizen from another person\'s complaint', () => {
    expect(() => buildSlipFacts(good({ ownerId: 'u2' }), owner, DEFAULT_SLIP_CONFIG, NOW)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
    expect(() => buildSlipFacts(good(), { role: 'citizen' }, DEFAULT_SLIP_CONFIG, NOW)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
  });

  it('blocks a citizen from issuing an official slip, but not an officer or admin', () => {
    expect(() => buildSlipFacts(good({ status: 'official' }), owner, DEFAULT_SLIP_CONFIG, NOW)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
    expect(buildSlipFacts(good({ status: 'official', ownerId: 'u2' }), officer, DEFAULT_SLIP_CONFIG, NOW).status).toBe('official');
    expect(buildSlipFacts(good({ status: 'official' }), admin, DEFAULT_SLIP_CONFIG, NOW).statusLabel).toMatch(/confirmed by the department/);
  });

  it.each([null, undefined, {}, { role: 'visitor' }, { role: 'ADMIN' }, 'admin'])('refuses unknown actor %j', (a) => {
    expect(() => buildSlipFacts(good(), a, DEFAULT_SLIP_CONFIG, NOW)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  it('reports invalid input with field details', () => {
    try {
      buildSlipFacts(good({ referenceNumber: '', statusUrl: 'x' }), officer, DEFAULT_SLIP_CONFIG, NOW);
      throw new Error('should not reach');
    } catch (err) {
      expect(err).toBeInstanceOf(SlipError);
      expect(err.code).toBe('INVALID');
      expect(err.details.map((d) => d.field)).toEqual(expect.arrayContaining(['referenceNumber', 'statusUrl']));
    }
  });

  it('never carries sensitive complaint fields and lists only their names', () => {
    const f = buildSlipFacts(
      good({ applicantName: 'Synthetic Person', phone: '9000000000', description: 'secret text', aadhaar: '1234 5678 9012' }),
      owner,
      DEFAULT_SLIP_CONFIG,
      NOW,
    );
    const json = JSON.stringify(f);
    expect(json).not.toMatch(/Synthetic Person|9000000000|secret text|1234 5678/);
    expect(f.omittedFields).toEqual(['aadhaar', 'applicantName', 'description', 'phone']);
  });
});

describe('PDF output', () => {
  const issue = (over = {}) => {
    const facts = buildSlipFacts(good(over), owner, DEFAULT_SLIP_CONFIG, NOW);
    return { facts, pdf: buildPdfFromBlocks(buildSlipBlocks(facts), { title: 'T', issuedAtIso: facts.issuedAtIso }) };
  };

  it('is a well formed PDF with correct xref offsets', () => {
    const { pdf } = issue();
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)[1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const entries = [...pdf.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(entries.length).toBeGreaterThan(10);
    entries.forEach((off, i) => {
      expect(pdf.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });

  it('declares the stream length correctly', () => {
    const { pdf } = issue();
    const m = /<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(pdf);
    expect(Number(m[1])).toBe(m[2].length);
  });

  it('is tagged with a language, title display, structure tree and artifact-marked decoration', () => {
    const { pdf } = issue();
    expect(pdf).toContain('/Lang (en-IN)');
    expect(pdf).toContain('/MarkInfo << /Marked true >>');
    expect(pdf).toContain('/DisplayDocTitle true');
    expect(pdf).toContain('/StructTreeRoot 6 0 R');
    expect(pdf).toContain('/S /H1');
    expect(pdf).toContain('/Artifact BMC');
    const blocks = (pdf.match(/\/MCID \d+/g) || []).length;
    expect((pdf.match(/\/Type \/StructElem \/S \/(?:H1|H2|P) /g) || []).length).toBe(blocks);
  });

  it('contains the four facts as real text and nothing from omitted fields', () => {
    const { pdf } = issue({ applicantName: 'Synthetic Person', phone: '9000000000' });
    expect(pdf).toContain('(CHS-2026-000123)');
    expect(pdf).toContain('(2026-12-09 10:30 IST \\(UTC+05:30\\))');
    expect(pdf).toContain('(Water supply)');
    expect(pdf).toContain('https://example.gov.in/status');
    expect(pdf).not.toMatch(/Synthetic Person|9000000000/);
  });

  it('is pure ASCII and bytes match string length', () => {
    const { pdf } = issue();
    expect([...pdf].every((c) => c === '\n' || (c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) <= 0x7e))).toBe(true);
    expect(pdfStringToBytes(pdf).length).toBe(pdf.length);
  });

  it('is deterministic for the same input', () => {
    expect(issue().pdf).toBe(issue().pdf);
  });

  it('escapes parentheses and backslashes in text', () => {
    const pdf = buildPdfFromBlocks([{ tag: 'P', font: 'regular', size: 11, lines: ['a (b) \\ c'] }], { title: 'x (y)', issuedAtIso: NOW.toISOString() });
    expect(pdf).toContain('(a \\(b\\) \\\\ c) Tj');
    expect(pdf).toContain('/Title (x \\(y\\))');
  });

  it('replaces non-ASCII characters instead of emitting them', () => {
    const pdf = buildPdfFromBlocks([{ tag: 'P', font: 'regular', size: 11, lines: ['caf\u00e9 \u0928'] }], { title: 't', issuedAtIso: NOW.toISOString() });
    expect(pdf).toContain('(caf? ?) Tj');
  });

  it('sets a plain-language notice that differs for submitted and official', () => {
    const sub = buildSlipBlocks(issue().facts).map((b) => b.lines.join(' ')).join(' ');
    const off = buildSlipBlocks(buildSlipFacts(good({ status: 'official' }), officer, DEFAULT_SLIP_CONFIG, NOW)).map((b) => b.lines.join(' ')).join(' ');
    expect(sub).toMatch(/not a decision and it is not an official status/);
    expect(off).toMatch(/department has confirmed/);
  });

  it('throws when the text cannot fit one page', () => {
    const big = [{ tag: 'P', font: 'regular', size: 11, lines: ['word '.repeat(3000)] }];
    expect(() => buildPdfFromBlocks(big, { title: 't', issuedAtIso: NOW.toISOString() })).toThrowError(expect.objectContaining({ code: 'LAYOUT' }));
  });
});

describe('helpers', () => {
  it('wraps long text and breaks very long words', () => {
    const lines = wrapText('a '.repeat(200), 11);
    expect(lines.length).toBeGreaterThan(2);
    const url = wrapText(`https://example.gov.in/${'x'.repeat(200)}`, 11);
    expect(url.every((l) => l.length <= 78)).toBe(true);
    expect(wrapText('', 11)).toEqual(['']);
  });

  it('formats IST across a date boundary', () => {
    expect(formatIst('2026-12-09T20:00:00Z')).toBe('2026-12-10 01:30 IST (UTC+05:30)');
  });

  it('makes a safe file name', () => {
    expect(slipFileName('CHS/2026/../x y')).toBe('complaint-acknowledgement-CHS-2026-x-y.pdf');
    expect(slipFileName('A'.repeat(100)).length).toBeLessThan(80);
  });
});

describe('validateConfig', () => {
  it('accepts the default configuration', () => {
    expect(validateConfig(DEFAULT_SLIP_CONFIG)).toEqual([]);
  });

  it.each([
    [{ referenceMinLength: 2 }],
    [{ referenceMaxLength: 100 }],
    [{ referenceMinLength: 20, referenceMaxLength: 10 }],
    [{ referencePrefixes: ['bad prefix!'] }],
    [{ allowedHostSuffixes: [] }],
    [{ allowedHostSuffixes: ['gov.in'] }],
    [{ allowedHostSuffixes: ['.com'] }],
    [{ categories: [] }],
    [{ categories: [{ id: 'A', label: 'Upper' }] }],
    [{ categories: [{ id: 'dup', label: 'One' }, { id: 'dup', label: 'Two' }] }],
    [{ categories: [{ id: 'ok', label: '<b>x</b>' }] }],
    [{ categories: [{ id: 'ok', label: 'x' }] }],
  ])('rejects %j', (patch) => {
    expect(validateConfig({ ...DEFAULT_SLIP_CONFIG, ...patch }).length).toBeGreaterThan(0);
  });

  it('rejects non-objects', () => {
    expect(validateConfig(null).length).toBe(1);
  });
});

describe('store: audit, admin settings, persistence', () => {
  it('records allowed and refused slips without personal data', () => {
    const store = createSlipStore(memoryStorage());
    const issued = store.issueSlip(good(), owner, NOW);
    expect(issued.fileName).toBe('complaint-acknowledgement-CHS-2026-000123.pdf');
    expect(issued.bytes).toBeInstanceOf(Uint8Array);
    expect(() => store.issueSlip(good({ status: 'draft' }), owner, NOW)).toThrow(SlipError);
    expect(() => store.issueSlip(good({ ownerId: 'u9', applicantName: 'Synthetic Person' }), owner, NOW)).toThrow(SlipError);
    const audit = store.getAudit();
    expect(audit.map((a) => a.outcome)).toEqual(['allowed', 'refused_draft_not_eligible', 'refused_forbidden']);
    expect(audit.map((a) => a.seq)).toEqual([1, 2, 3]);
    expect(JSON.stringify(audit)).not.toMatch(/Synthetic Person|u9|u1/);
  });

  it('does not log a reference that looks unsafe', () => {
    const store = createSlipStore(memoryStorage());
    expect(() => store.issueSlip(good({ referenceNumber: 'a@b.example' }), owner, NOW)).toThrow(SlipError);
    expect(store.getAudit()[0].referenceNumber).toBeNull();
  });

  it('lets only an admin change settings, and records every attempt', () => {
    const store = createSlipStore(memoryStorage());
    expect(() => store.updateConfig({ referenceMinLength: 8 }, officer, NOW)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() => store.updateConfig({ referenceMinLength: 8 }, null, NOW)).toThrow(SlipError);
    expect(() => store.updateConfig({ referenceMinLength: 1 }, admin, NOW)).toThrowError(expect.objectContaining({ code: 'INVALID' }));
    expect(store.getConfig().referenceMinLength).toBe(6);
    const next = store.updateConfig({ referenceMinLength: 8, categories: [{ id: 'parks', label: 'Parks' }] }, admin, NOW);
    expect(next.referenceMinLength).toBe(8);
    expect(store.getAudit().map((a) => a.outcome)).toEqual(['refused_forbidden', 'refused_forbidden', 'refused_invalid', 'allowed']);
    expect(store.getAudit()[1].actorRole).toBe('unknown');
    expect(() => store.issueSlip(good({ referenceNumber: 'CHS-1' }), owner, NOW)).toThrow(SlipError);
    expect(() => store.issueSlip(good(), owner, NOW)).toThrow(SlipError);
    expect(store.issueSlip(good({ categoryId: 'parks' }), owner, NOW).facts.categoryLabel).toBe('Parks');
  });

  it('returns copies so callers cannot edit the stored configuration or audit', () => {
    const store = createSlipStore(memoryStorage());
    store.getConfig().categories.push({ id: 'x', label: 'x' });
    expect(store.getConfig().categories.length).toBe(DEFAULT_SLIP_CONFIG.categories.length);
    store.issueSlip(good(), owner, NOW);
    store.getAudit()[0].outcome = 'tampered';
    expect(store.getAudit()[0].outcome).toBe('allowed');
  });

  it('persists settings and audit and reloads them', () => {
    const storage = memoryStorage();
    const a = createSlipStore(storage);
    a.updateConfig({ allowedHostSuffixes: ['.gov.in'] }, admin, NOW);
    a.issueSlip(good(), owner, NOW);
    const b = createSlipStore(storage);
    expect(b.getConfig().allowedHostSuffixes).toEqual(['.gov.in']);
    expect(b.getAudit().length).toBe(2);
    expect(b.getAudit()[1].seq).toBe(2);
  });

  it('ignores corrupt or tampered stored state', () => {
    const storage = memoryStorage();
    storage.setItem(SLIP_STATE_KEY, '{not json');
    expect(createSlipStore(storage).getConfig().referenceMinLength).toBe(6);
    storage.setItem(SLIP_STATE_KEY, JSON.stringify({ config: { ...DEFAULT_SLIP_CONFIG, allowedHostSuffixes: ['.com'] }, audit: [] }));
    expect(createSlipStore(storage).getConfig().allowedHostSuffixes).toEqual(['.gov.in', '.nic.in']);
  });

  it('keeps working when storage throws', () => {
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } };
    const store = createSlipStore(broken);
    expect(store.issueSlip(good(), owner, NOW).facts.referenceNumber).toBe('CHS-2026-000123');
    expect(store.getAudit().length).toBe(1);
  });

  it('caps the audit log length', () => {
    const store = createSlipStore(memoryStorage());
    for (let i = 0; i < 230; i += 1) {
      try { store.issueSlip(good({ status: 'draft' }), owner, NOW); } catch { /* expected */ }
    }
    const audit = store.getAudit();
    expect(audit.length).toBe(200);
    expect(audit[199].seq).toBe(230);
  });

  it('reset restores defaults', () => {
    const store = createSlipStore(memoryStorage());
    store.updateConfig({ referenceMinLength: 9 }, admin, NOW);
    store.reset();
    expect(store.getConfig().referenceMinLength).toBe(6);
    expect(store.getAudit()).toEqual([]);
  });
});
