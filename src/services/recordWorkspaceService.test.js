import { describe, it, expect } from 'vitest';
import {
  MAX_RECORDS,
  NOT_ADVICE,
  addDays,
  addRecord,
  analyseRecords,
  buildChronology,
  buildPacket,
  buildRecord,
  clearState,
  compareRecords,
  dayNumber,
  daysBetween,
  emptyState,
  findPersonalIdentifiers,
  formatMoney,
  formatNumber,
  isIsoDay,
  loadExample,
  localToday,
  loadState,
  packetFileName,
  parseField,
  parseMoney,
  parseNumber,
  recordToInput,
  removeRecord,
  roundPaise,
  saveState,
  storageKey,
  updateRecord,
  validateWorkspace,
  verhoeffValid,
  wordingProblem,
} from './recordWorkspaceService.js';

// A small invented workspace that uses every engine feature.
function fixture(overrides = {}) {
  return {
    slug: 'fixture-ledger',
    issue: 1,
    title: 'Fixture ledger for tests',
    summary: 'An invented workspace used only by the engine tests.',
    jurisdiction: 'Nowhere. This is invented test data.',
    reviewNote: 'Invented test data that nobody should rely on.',
    intro: ['Invented.'],
    persistence: 'device',
    provenance: [
      { id: 'official', label: 'Official record' },
      { id: 'own', label: 'Own note' },
    ],
    sources: [
      { id: 'a', label: 'Source A portal', url: 'https://example.gov.in/', checkedOn: '2026-12-01', covers: 'Covers the first invented thing.' },
      { id: 'b', label: 'Source B portal', url: 'https://example.nic.in/page', checkedOn: '2026-12-02', covers: 'Covers the second invented thing.' },
    ],
    steps: [{ title: 'Ask the office', what: 'Ask for a written reply.', who: 'Office', sources: ['a', 'b'] }],
    checklists: [{ id: 'docs', title: 'Papers', items: ['Receipt', 'Letter'] }],
    glossary: [{ term: 'Ledger', meaning: 'A list of amounts.' }],
    recordTypes: [
      {
        id: 'entry',
        label: 'Entry',
        plural: 'entries',
        compare: true,
        dates: [{ field: 'on', label: 'Dated' }],
        summary: (r) => `Entry ${r.values.title && r.values.title.value ? r.values.title.value : r.id}`,
        fields: [
          { id: 'title', label: 'Title', kind: 'text', required: true },
          { id: 'on', label: 'Date', kind: 'date', states: ['unknown', 'unreadable'] },
          { id: 'amount', label: 'Amount', kind: 'money', allowNegative: true, states: ['unknown', 'blank', 'na'] },
          { id: 'qty', label: 'Quantity', kind: 'number', unit: 'kg', min: 0 },
          { id: 'kind', label: 'Kind', kind: 'select', options: [{ id: 'x', label: 'Kind X' }, { id: 'y', label: 'Kind Y' }] },
          { id: 'secret', label: 'Private note', kind: 'longtext', private: true },
        ],
      },
    ],
    analyse: (records, { val }) => {
      const amounts = records.filter((r) => r.type === 'entry').map((r) => val(r, 'amount')).filter((x) => x !== null);
      return [{ id: 'sum', level: 'note', text: `Entries add up to ${formatMoney(amounts.reduce((s, x) => s + x, 0))}.`, calculation: [amounts.map(formatMoney).join(' + ')] }];
    },
    example: {
      title: 'two invented entries',
      records: [
        { type: 'entry', provenance: 'official', values: { title: 'First', on: '2026-01-05', amount: '100.50', qty: '2', kind: 'x', secret: 'only mine' } },
        { type: 'entry', provenance: 'own', values: { title: 'Second', on: { state: 'unknown' }, amount: '-20', qty: '3.5', kind: 'y' } },
      ],
    },
    ...overrides,
  };
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

// Build a Verhoeff-valid 12-digit number for the Aadhaar tests (invented, never issued).
function verhoeffNumber(base11) {
  for (let d = 0; d < 10; d += 1) if (verhoeffValid(`${base11}${d}`)) return `${base11}${d}`;
  throw new Error('no check digit');
}

describe('dates', () => {
  it('accepts real calendar days only, including leap years', () => {
    expect(isIsoDay('2024-02-29')).toBe(true);
    expect(isIsoDay('2000-02-29')).toBe(true);
    expect(isIsoDay('2025-02-29')).toBe(false);
    expect(isIsoDay('2100-02-29')).toBe(false);
    expect(isIsoDay('2025-13-01')).toBe(false);
    expect(isIsoDay('2025-1-01')).toBe(false);
    expect(isIsoDay(20250101)).toBe(false);
  });
  it('counts days across month and year ends without time-zone drift', () => {
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-02-28', '2025-03-01')).toBe(1);
    expect(daysBetween('2025-03-01', '2025-02-28')).toBe(-1);
    expect(daysBetween('bad', '2025-01-01')).toBeNull();
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(dayNumber('1970-01-02')).toBe(1);
  });
});

describe('numbers and money', () => {
  it('parses typed numbers with Indian or international grouping', () => {
    expect(parseNumber('1,23,456.5')).toBe(123456.5);
    expect(parseNumber(' -3 ')).toBe(-3);
    expect(parseNumber('1e5')).toBeNull();
    expect(parseNumber('12abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
  it('keeps money in whole paise so sums are exact', () => {
    expect(parseMoney('₹1,250.50')).toBe(125050);
    expect(parseMoney('Rs. 10')).toBe(1000);
    expect(parseMoney('INR 5')).toBe(500);
    expect(parseMoney('-₹10.25')).toBe(-1025);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('10.555')).toBeNull();
    expect(parseMoney('ten')).toBeNull();
    expect(parseMoney('0.10') + parseMoney('0.20')).toBe(parseMoney('0.30'));
  });
  it('formats money and numbers in Indian grouping', () => {
    expect(formatMoney(12345678)).toBe('₹1,23,456.78');
    expect(formatMoney(-1000)).toBe('-₹10.00');
    expect(formatMoney(5)).toBe('₹0.05');
    expect(formatMoney(null)).toBe('not known');
    expect(formatNumber(1234567.125)).toBe('12,34,567.125');
    expect(formatNumber(2.5)).toBe('2.5');
    expect(formatNumber(-1500)).toBe('-1,500');
  });
  it('rounds half a paisa away from zero', () => {
    expect(roundPaise(0.5)).toBe(1);
    expect(roundPaise(-0.5)).toBe(-1);
    expect(roundPaise(2.4)).toBe(2);
    expect(roundPaise(78422.5)).toBe(78423);
  });
});

describe('personal identifiers', () => {
  it('refuses Verhoeff-valid Aadhaar-like numbers but not ordinary references', () => {
    const aadhaar = verhoeffNumber('23412341234');
    expect(findPersonalIdentifiers(`my number ${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8)}`)).toEqual(['aadhaar']);
    const notAadhaar = `${aadhaar.slice(0, 11)}${(Number(aadhaar[11]) + 1) % 10}`;
    expect(findPersonalIdentifiers(notAadhaar)).toEqual([]);
    expect(findPersonalIdentifiers('012345678901')).toEqual([]);
    expect(findPersonalIdentifiers('Complaint CMP-2025-000123')).toEqual([]);
  });
  it('finds PAN, phone numbers, e-mail addresses and IFSC codes', () => {
    expect(findPersonalIdentifiers('PAN ABCPE1234F')).toContain('pan');
    expect(findPersonalIdentifiers('call 98765 43210')).toContain('phone');
    expect(findPersonalIdentifiers('call +91-9876543210')).toContain('phone');
    expect(findPersonalIdentifiers('write to a.b@example.com')).toContain('email');
    expect(findPersonalIdentifiers('branch SBIN0001234')).toContain('ifsc');
    expect(findPersonalIdentifiers('5 bags of 50 kg on 2025-11-02')).toEqual([]);
  });
});

describe('fields and records', () => {
  const ws = fixture();
  const type = ws.recordTypes[0];
  const field = (id) => type.fields.find((f) => f.id === id);

  it('parses each kind and explains what is wrong', () => {
    expect(parseField(field('on'), { raw: '2025-02-29' }).error).toMatch(/real date/);
    expect(parseField(field('on'), { raw: '2024-02-29' }).value).toEqual({ state: 'value', value: '2024-02-29' });
    expect(parseField(field('on'), { state: 'unreadable' }).value).toEqual({ state: 'unreadable', value: null });
    expect(parseField(field('qty'), { raw: '-1' }).error).toMatch(/0 or more/);
    expect(parseField(field('qty'), { state: 'na' }).error).toMatch(/not offered/);
    expect(parseField(field('amount'), { raw: '-5.50' }).value.value).toBe(-550);
    expect(parseField({ ...field('amount'), allowNegative: false }, { raw: '-5' }).error).toMatch(/negative/);
    expect(parseField(field('kind'), { raw: 'z' }).error).toMatch(/options/);
    expect(parseField(field('title'), { raw: '' }).error).toMatch(/enter a value/);
    expect(parseField(field('on'), { raw: '' }).value).toEqual({ state: 'unknown', value: null });
    expect(parseField(field('title'), { raw: 'mail me at x@y.in' }).error).toMatch(/e-mail address/);
    expect(parseField(field('secret'), { raw: 'line one\n\nline two' }).value.value).toBe('line one\n\nline two');
    expect(parseField(field('title'), { raw: 'x'.repeat(501) }).error).toMatch(/under 500/);
  });

  it('builds a record and turns it back into the same form input', () => {
    const input = { provenance: 'own', fields: { title: { raw: 'Rent' }, on: { raw: '2025-05-01' }, amount: { raw: '1,000.25' }, qty: { raw: '1' }, kind: { raw: 'x' }, secret: { raw: '' } } };
    const { record, errors } = buildRecord(ws, 'entry', input);
    expect(errors).toEqual({});
    expect(record.values.amount).toEqual({ state: 'value', value: 100025 });
    const again = buildRecord(ws, 'entry', recordToInput(ws, record)).record;
    expect(again.values).toEqual(record.values);
    expect(buildRecord(ws, 'entry', { ...input, provenance: 'nope' }).errors.provenance).toBeTruthy();
    expect(buildRecord(ws, 'nope', input).record).toBeNull();
  });

  it('adds, updates and removes records with stable ids, up to a limit', () => {
    const { record } = buildRecord(ws, 'entry', { fields: { title: { raw: 'A' } } });
    let s = addRecord(emptyState(ws), record);
    s = addRecord(s, record);
    expect(s.records.map((r) => r.id)).toEqual(['r1', 'r2']);
    s = updateRecord(s, 'r1', { ...record, provenance: 'own' });
    expect(s.records[0]).toMatchObject({ id: 'r1', provenance: 'own' });
    s = removeRecord(s, 'r1');
    expect(s.records.map((r) => r.id)).toEqual(['r2']);
    const full = { ...emptyState(ws), records: new Array(MAX_RECORDS).fill(s.records[0]) };
    expect(() => addRecord(full, record)).toThrow(/at most/);
  });
});

describe('storage on this device', () => {
  const ws = fixture();
  it('saves and loads only when the workspace allows it', () => {
    const store = memoryStorage();
    const { state } = loadExample(ws);
    expect(saveState(ws, state, store)).toBe(true);
    const loaded = loadState(ws, store);
    expect(loaded.saved).toBe(true);
    expect(loaded.state.records).toHaveLength(2);
    expect(loaded.state.nextId).toBe(3);
    clearState(ws, store);
    expect(store.getItem(storageKey(ws.slug))).toBeNull();

    const none = fixture({ persistence: 'none' });
    expect(saveState(none, state, store)).toBe(false);
    store.setItem(storageKey(none.slug), JSON.stringify(state));
    expect(loadState(none, store).saved).toBe(false);
  });
  it('starts empty, with a plain notice, when the saved copy is damaged', () => {
    const bad = memoryStorage({ [storageKey(ws.slug)]: '{not json' });
    expect(loadState(ws, bad)).toMatchObject({ saved: false, notice: expect.stringMatching(/could not be read/) });
    const old = memoryStorage({ [storageKey(ws.slug)]: JSON.stringify({ version: 99, slug: ws.slug, records: [] }) });
    expect(loadState(ws, old).notice).toMatch(/another version/);
    const throwing = { getItem: () => { throw new Error('blocked'); } };
    expect(loadState(ws, throwing).notice).toMatch(/does not allow saving/);
  });
  it('drops saved records that no longer fit the definition and says how many', () => {
    const { state } = loadExample(ws);
    const tampered = { ...state, records: [...state.records, { id: 'r9', type: 'ghost', values: {} }, { id: 'r10', type: 'entry', values: { title: { state: 'value', value: 'x@y.in' } }, provenance: 'own' }] };
    const store = memoryStorage({ [storageKey(ws.slug)]: JSON.stringify(tampered) });
    const loaded = loadState(ws, store);
    expect(loaded.state.records).toHaveLength(2);
    expect(loaded.notice).toMatch(/2 saved records could not be read/);
    expect(loaded.state.nextId).toBeGreaterThan(2);
  });
});

describe('chronology, comparison and packet', () => {
  const ws = fixture();
  const { state } = loadExample(ws);

  it('orders dated events and lists undated ones separately', () => {
    const { dated, undated } = buildChronology(ws, state.records);
    expect(dated.map((e) => e.date)).toEqual(['2026-01-05']);
    expect(undated).toHaveLength(1);
    expect(undated[0].state).toBe('Not known');
  });

  it('compares two records field by field with the arithmetic shown, never private fields', () => {
    const rows = compareRecords(ws, state.records[0], state.records[1]);
    expect(rows.find((r) => r.field === 'amount').delta).toBe('-₹20.00 - ₹100.50 = -₹120.50');
    expect(rows.find((r) => r.field === 'qty').delta).toBe('3.5 - 2 = 1.5');
    expect(rows.find((r) => r.field === 'on').change).toBe('now missing');
    expect(rows.some((r) => r.field === 'secret')).toBe(false);
  });

  it('makes a packet with the disclaimer, calculations, evidence list and sources but no private notes', () => {
    const packet = buildPacket(ws, state, {
      today: '2026-12-11',
      evidence: [{ name: 'meter.jpg', type: 'image/jpeg', size: 2048, sha256: 'ab'.repeat(32), removed: ['GPS location'] }],
      ticked: { 'docs-0': true },
    });
    expect(packet).toContain(NOT_ADVICE);
    expect(packet).toContain('Entries add up to ₹80.50.');
    expect(packet).toContain('₹100.50 + -₹20.00');
    expect(packet).toContain('meter.jpg (image/jpeg, 2 KB, SHA-256');
    expect(packet).toContain('GPS location');
    expect(packet).toContain('[x] Receipt');
    expect(packet).toContain('[ ] Letter');
    expect(packet).toContain('https://example.gov.in/ (checked 2026-12-01)');
    expect(packet).not.toContain('only mine');
    expect(packetFileName(ws, '2026-12-11')).toBe('fixture-ledger-2026-12-11.txt');
  });

  it('gives analyse the day to count from, and today in local time by default', () => {
    let seen = null;
    const ws2 = fixture({ analyse: (records, ctx) => { seen = ctx.today; return []; } });
    analyseRecords(ws2, [], { today: '2025-03-31' });
    expect(seen).toBe('2025-03-31');
    analyseRecords(ws2, [], { today: 'not a day' });
    expect(seen).toBe(localToday());
    expect(localToday(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
  });

  it('labels findings and drops malformed ones from analyse', () => {
    const odd = fixture({ analyse: () => [null, { text: 'plain' }, { id: 'x', level: 'weird', text: 'y', calculation: 'not a list' }] });
    expect(analyseRecords(odd, [])).toEqual([
      { id: 'finding-1', level: 'note', text: 'plain', calculation: [], recordIds: [] },
      { id: 'x', level: 'note', text: 'y', calculation: [], recordIds: [] },
    ]);
  });
});

describe('validateWorkspace', () => {
  it('accepts the fixture', () => {
    expect(validateWorkspace(fixture(), { today: '2026-12-11' })).toEqual([]);
  });
  it('refuses unofficial, insecure or future-dated sources and unknown citations', () => {
    const ws = fixture({
      sources: [
        { id: 'a', label: 'Blog post', url: 'https://example.com/', checkedOn: '2026-12-01', covers: 'Not an official source at all.' },
        { id: 'b', label: 'Old portal', url: 'http://example.gov.in/', checkedOn: '2027-01-01', covers: 'Insecure and from the future.' },
      ],
      steps: [{ title: 'Ask', what: 'Ask.', sources: ['zzz'] }],
    });
    const problems = validateWorkspace(ws, { today: '2026-12-11' }).join('\n');
    expect(problems).toMatch(/source a: url must be https on a gov.in or nic.in host/);
    expect(problems).toMatch(/source b: url must be https/);
    expect(problems).toMatch(/source b: checkedOn is in the future/);
    expect(problems).toMatch(/step 1 cites unknown source "zzz"/);
  });
  it('refuses accusing or promising wording anywhere in the definition or its findings', () => {
    expect(wordingProblem('The officer committed fraud')).toMatch(/fraud/);
    expect(wordingProblem('You will win this case')).toMatch(/promises/);
    expect(wordingProblem('Ask the office how it was worked out')).toBeNull();
    expect(validateWorkspace(fixture({ summary: 'Find out who is guilty of overbilling here.' })).join('\n')).toMatch(/summary uses the accusing word "guilty"/);
    const accusing = fixture({ analyse: () => [{ id: 'bad', level: 'check', text: 'This bill is illegal.' }] });
    expect(validateWorkspace(accusing).join('\n')).toMatch(/example finding bad uses the accusing word "illegal"/);
  });
  it('needs an "unsure" option and an uncertain route for routing questions', () => {
    const ws = fixture({ questions: [{ id: 'q', text: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }], route: () => ({ title: 'T', text: 'X', uncertain: false }) });
    expect(validateWorkspace(ws).join('\n')).toMatch(/question q needs an "unsure" option/);
    const ok = fixture({ questions: [{ id: 'q', text: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'unsure', label: 'Not sure' }] }], route: () => ({ title: 'T', text: 'X', uncertain: false }) });
    expect(validateWorkspace(ok).join('\n')).toMatch(/must give an uncertain result/);
  });
  it('analyses the example on its own fixed day when it gives one', () => {
    let seen = null;
    const ws = fixture({ analyse: (r, ctx) => { seen = ctx.today; return [{ id: 'x', text: 'ok' }]; }, example: { ...fixture().example, today: '2025-01-15' } });
    expect(validateWorkspace(ws, { today: '2026-12-11' })).toEqual([]);
    expect(seen).toBe('2025-01-15');
    expect(validateWorkspace(fixture({ example: { ...fixture().example, today: '2025-02-30' } })).join('\n')).toMatch(/example.today must be a real date/);
  });

  it('reports an invented example that does not load', () => {
    const ws = fixture({ example: { title: 'bad', records: [{ type: 'entry', provenance: 'own', values: { title: 'a@b.in' } }] } });
    expect(validateWorkspace(ws).join('\n')).toMatch(/example: record 1 \(entry\)/);
  });
  it('checks record types, fields and chronology dates', () => {
    const ws = fixture({ recordTypes: [{ id: 'x', label: 'X', fields: [{ id: 'a', label: 'A', kind: 'colour' }, { id: 'b', label: 'B', kind: 'select', options: [] }], dates: [{ field: 'a', label: 'A' }], provenance: ['ghost'] }] });
    const problems = validateWorkspace(ws).join('\n');
    expect(problems).toMatch(/x.a: unknown kind "colour"/);
    expect(problems).toMatch(/x.b: a select needs options/);
    expect(problems).toMatch(/chronology date "a" is not a date field/);
    expect(problems).toMatch(/unknown provenance "ghost"/);
  });
});
