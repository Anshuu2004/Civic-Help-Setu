// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseExpenditure, linesOf, mappedTotals, sumLines } from '../recordWorkspaces/candidate-expenditure-statements.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id, provenance = 'deo') {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields, provenance });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}
const NA = { state: 'na' };
const find = (out, id) => out.find((f) => f.id === id);
const run = (records) => analyseExpenditure(records, { today: '2026-12-11' });
const stmt = (id, over = {}, provenance = 'deo') => rec('statement', { candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', election: 'Assembly 2026', constituency: 'Example North', status: 'filed', version: 'v1', filedOn: '2026-05-25', resultOn: '2026-05-04', totalPrinted: '10,00,000', limit: NA, checkedOn: NA, ...over }, id, provenance);
const line = (id, printedCategory, amount, mappedTo, version = 'v1', key = 'Candidate 1') => rec('line', { candidateKey: key, version, printedCategory, mappedTo, amount, page: NA }, id);
const NEUTRAL = /illegal|unlawful|overspen|excess spending|black money|violat|corrupt|suspicious|hidden/i;

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('candidate-expenditure-statements')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('keeps filed, revised, unavailable and unverified records apart', () => {
    const status = ws.recordTypes[0].fields.find((f) => f.id === 'status');
    expect(status.options.map((o) => o.id)).toEqual(['filed', 'revised', 'unavailable', 'unverified']);
  });
});

describe('currency formatting', () => {
  it('reads rupees written with ₹, Rs. or INR and Indian or plain grouping', () => {
    for (const raw of ['₹1,23,456.50', 'Rs. 1,23,456.50', 'INR 123456.5', '123,456.50']) {
      expect(line('l', 'Posters', raw, 'material').values.amount.value).toBe(12345650);
    }
  });
  it('refuses amounts in words or with more than two decimals', () => {
    for (const raw of ['1.5 lakh', '12.345', 'one lakh']) {
      const { errors } = buildRecord(ws, 'line', { fields: { candidateKey: { raw: 'C' }, version: { raw: 'v1' }, printedCategory: { raw: 'Posters' }, amount: { raw } }, provenance: 'deo' });
      expect(errors.amount).toMatch(/enter an amount in rupees/);
    }
  });
  it('shows lakh grouping in the calculation', () => {
    expect(sumLines([line('a', 'Rally', '6,00,000', 'meetings'), line('b', 'Posters', '4,50,000.50', 'material')]).lines).toEqual([
      '"Rally" (Public meetings and rallies): ₹6,00,000.00',
      '"Posters" (Campaign material): ₹4,50,000.50',
      'Sum of the lines = ₹10,50,000.50',
    ]);
  });
});

describe('category mapping', () => {
  const lines = [line('a', 'Pandal and stage', '6,00,000', 'meetings'), line('b', 'Public meeting sound', '1,00,000', 'meetings'), line('c', 'Tea for workers', '50,000', 'notMapped')];
  it('totals by the person\'s mapping and keeps every printed name', () => {
    expect(mappedTotals(lines)).toEqual([
      { id: 'meetings', label: 'Public meetings and rallies', paise: 70000000, printed: ['Pandal and stage', 'Public meeting sound'] },
      { id: 'notMapped', label: 'Not mapped yet', paise: 5000000, printed: ['Tea for workers'] },
    ]);
  });
  it('shows unmapped lines as a gap and never replaces the printed names', () => {
    const f = find(run([stmt('s1', { totalPrinted: '7,50,000' }), ...lines]), 's1-mapped');
    expect(f.level).toBe('gap');
    expect(f.calculation[0]).toBe('Public meetings and rallies: ₹7,00,000.00 (printed as: "Pandal and stage", "Public meeting sound")');
    expect(f.text).toMatch(/the mapping is yours, not the statement.s/);
  });
  it('compares the lines with the printed total', () => {
    const f = find(run([stmt('s1'), ...lines]), 's1-lines');
    expect(f.level).toBe('check');
    expect(f.calculation.slice(-3)).toEqual(['Sum of the lines = ₹7,50,000.00', 'Total printed = ₹10,00,000.00', 'Difference = -₹2,50,000.00']);
  });
  it('does not add a blank amount as nil', () => {
    const f = find(run([stmt('s1'), line('a', 'Rally', { state: 'blank' }, 'meetings')]), 's1-lines');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/"Rally" \(left blank\)/);
  });
});

describe('revised statements and source-document versions', () => {
  const v1 = stmt('s1', { totalPrinted: '10,00,000' });
  const v2 = stmt('s2', { status: 'revised', version: 'v2', filedOn: '2026-06-10', totalPrinted: '10,50,000' });
  const lines = [line('a', 'Rally', '6,00,000', 'meetings'), line('b', 'Posters', '4,00,000', 'material'), line('c', 'Rally', '6,00,000', 'meetings', 'v2'), line('d', 'Posters', '4,50,000', 'material', 'v2')];
  it('keeps each version\'s lines apart', () => {
    expect(linesOf(v1, lines).map((l) => l.id)).toEqual(['a', 'b']);
    expect(linesOf(v2, lines).map((l) => l.id)).toEqual(['c', 'd']);
  });
  it('treats the latest dated version as current and shows the differences', () => {
    const f = find(run([v2, v1, ...lines]), 's2-revision');
    expect(f.calculation).toEqual(['Total: ₹10,50,000.00 - ₹10,00,000.00 = ₹50,000.00', 'Campaign material: ₹4,50,000.00 - ₹4,00,000.00 = ₹50,000.00']);
  });
  it('does not count a "not available" record as a version', () => {
    const out = run([v1, stmt('s3', { status: 'unavailable', version: NA, filedOn: NA, totalPrinted: NA })]);
    expect(out.some((f) => f.id.endsWith('-revision'))).toBe(false);
    expect(find(out, 's3-unavailable').text).toMatch(/not a finding that none was filed/);
  });
  it('flags unverified copies and lines that match no statement', () => {
    const out = run([stmt('s1', { status: 'unverified' }, 'copy'), line('x', 'Rally', '1,000', 'meetings', 'v9')]);
    expect(find(out, 's1-unverified').level).toBe('note');
    expect(find(out, 'line-orphans').level).toBe('gap');
  });
});

describe('duplicate candidates', () => {
  it('keeps two keys with the same printed name apart', () => {
    expect(find(run([stmt('s1'), stmt('s2', { candidateKey: 'Candidate 2', constituency: 'Example South' })]), 's1-samename').level).toBe('note');
  });
  it('asks to confirm when one key has two constituencies in one election', () => {
    expect(find(run([stmt('s1'), stmt('s2', { constituency: 'Example South', version: 'v2' })]), 's1-seats').level).toBe('check');
  });
});

describe('limit, filing days and neutral wording', () => {
  it('shows the share of the limit entered, and asks to check figures above it without any conclusion', () => {
    expect(find(run([stmt('s1', { totalPrinted: '19,00,000', limit: '40,00,000' })]), 's1-limit')).toMatchObject({ level: 'note', calculation: ['₹19,00,000.00 / ₹40,00,000.00 = 47.5%'] });
    const over = find(run([stmt('s1', { totalPrinted: '41,00,000', limit: '40,00,000' })]), 's1-limit');
    expect(over.level).toBe('check');
    expect(over.text).toMatch(/this workspace does not decide them/);
    expect(`${over.text} ${over.calculation.join(' ')}`).not.toMatch(NEUTRAL);
  });
  it('counts the days from the result to the statement without stating a time limit', () => {
    expect(find(run([stmt('s1')]), 's1-filed').calculation).toEqual(['2026-05-25 - 2026-05-04 = 21 days']);
  });
  it('loads the example with points to check and no loaded words', () => {
    const { state, errors } = loadExample(ws);
    expect(errors).toEqual([]);
    const out = run(state.records);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) {
      const all = `${f.text} ${(f.calculation || []).join(' ')}`;
      expect(wordingProblem(all)).toBeNull();
      expect(all).not.toMatch(NEUTRAL);
    }
    expect(JSON.stringify({ ...ws, example: undefined })).not.toMatch(NEUTRAL);
  });
  it('leaves private notes out of the packet', () => {
    const { state } = loadExample(ws);
    const r = rec('report', { sentTo: 'deo', about: 'Schedule 3 page is missing in the copy', sentOn: '2026-11-01', ref: NA, replyOn: NA, note: 'my private view' }, 'r99', 'own');
    const packet = buildPacket(ws, { ...state, records: [...state.records, r] }, { today: '2026-12-11' });
    expect(packet).toContain('Schedule 3 page is missing');
    expect(packet).not.toContain('my private view');
  });
});

describe('page', () => {
  let root;
  let host;
  afterEach(() => {
    if (root) act(() => root.unmount());
    if (host) host.remove();
    root = null;
    host = null;
  });
  it('labels every category-line field, offers states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a category line');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'line').fields) {
      expect(host.querySelector(`#rw-line-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-line-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Amount as printed: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
  });
});
