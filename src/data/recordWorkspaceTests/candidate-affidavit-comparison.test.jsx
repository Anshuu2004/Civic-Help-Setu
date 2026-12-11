// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseAffidavits, compareAffidavits, groupSum, latestPerElection } from '../recordWorkspaces/candidate-affidavit-comparison.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id, provenance) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields, provenance });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}
const NA = { state: 'na' };
const BLANK = { state: 'blank' };
const find = (out, id) => out.find((f) => f.id === id);
const aff = (id, over = {}, provenance = 'eci') => rec('affidavit', {
  candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', election: 'Assembly 2021', constituency: 'Example North', filedOn: '2021-03-15',
  movableSelf: '450000', movableSpouse: '120000', movableDependants: NA, movableTotal: '570000',
  immovableSelf: '1500000', immovableSpouse: NA, immovableDependants: NA, immovableTotal: NA,
  liabilitiesTotal: '200000', incomeSelf: '360000', pendingCases: '0', ...over,
}, id, provenance);
const later = (id, over = {}, provenance = 'eci') => aff(id, { election: 'Assembly 2026', filedOn: '2026-03-20', movableSelf: '520000', movableSpouse: '150000', movableDependants: '25000', movableTotal: '695000', immovableSelf: '1800000', liabilitiesTotal: '150000', incomeSelf: '410000', ...over }, provenance);
const NEUTRAL = /undisclosed|hidden|false|suspicious|unexplained|disproportionate|wrongdoing|guilt|crimin|amass|surge|jump/i;

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('candidate-affidavit-comparison')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('accepts only official or clearly labelled copies', () => {
    const t = ws.recordTypes.find((x) => x.id === 'affidavit');
    expect(t.provenance).toEqual(['eci', 'ceo', 'copy']);
    expect(ws.provenance.find((p) => p.id === 'copy').label).toMatch(/not yet checked against an official copy/);
  });
  it('offers declared, blank, not applicable and unreadable for every money field', () => {
    for (const f of ws.recordTypes[0].fields.filter((x) => x.kind === 'money')) expect(f.states).toEqual(['blank', 'na', 'unreadable', 'unknown']);
  });
});

describe('scan and reading errors', () => {
  it('adds the columns, counting not applicable as nil, and matches the printed total', () => {
    expect(groupSum(aff('a'), 'movable')).toEqual({ paise: 57000000, missing: [], lines: ['candidate: ₹4,50,000.00', 'spouse: ₹1,20,000.00', 'dependants: not applicable, counted as ₹0.00', 'Sum = ₹5,70,000.00'] });
    expect(find(analyseAffidavits([aff('a')]), 'a-movable').level).toBe('note');
  });
  it('flags a total that does not add up as a possible reading slip', () => {
    const f = find(analyseAffidavits([aff('a', { movableTotal: '580000' })]), 'a-movable');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/reading or typing slip/);
    expect(f.calculation.slice(-2)).toEqual(['Total printed = ₹5,80,000.00', 'Difference = -₹10,000.00']);
  });
  it('does not read a blank or unreadable column as nil', () => {
    const f = find(analyseAffidavits([aff('a', { movableSpouse: BLANK })]), 'a-movable');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/spouse \(left blank\).*not read as nil/);
    expect(groupSum(aff('a', { movableSelf: { state: 'unreadable' } }), 'movable').missing).toEqual(['candidate (unreadable)']);
  });
});

describe('year-to-year changes', () => {
  it('shows the change in every figure as arithmetic', () => {
    const { lines, missing } = compareAffidavits(aff('a'), later('b'));
    expect(missing).toEqual([]);
    expect(lines).toEqual([
      'Movable assets (all columns): ₹6,95,000.00 - ₹5,70,000.00 = ₹1,25,000.00',
      'Immovable assets (all columns): ₹18,00,000.00 - ₹15,00,000.00 = ₹3,00,000.00',
      'Liabilities (total as printed): ₹1,50,000.00 - ₹2,00,000.00 = -₹50,000.00',
      'Income in the last return shown (candidate): ₹4,10,000.00 - ₹3,60,000.00 = ₹50,000.00',
      'Pending cases declared (count): 0 - 0 = 0',
    ]);
  });
  it('names a field that became blank instead of comparing it', () => {
    const f = find(analyseAffidavits([aff('a'), later('b', { liabilitiesTotal: BLANK })]), 'a-b-compare');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/Not compared: Liabilities \(total as printed\): left blank/);
  });
  it('uses the latest affidavit when one election has a revised one', () => {
    const rev = later('c', { filedOn: '2026-03-25', version: 'revised', movableSelf: '530000', movableTotal: '705000' });
    const { used, superseded } = latestPerElection([aff('a'), later('b'), rev]);
    expect(used.map((x) => x.id).sort()).toEqual(['a', 'c']);
    expect(superseded[0].older.map((x) => x.id)).toEqual(['b']);
    const out = analyseAffidavits([aff('a'), later('b'), rev]);
    expect(find(out, 'c-revised').level).toBe('note');
    expect(find(out, 'a-c-compare')).toBeDefined();
    expect(find(out, 'a-b-compare')).toBeUndefined();
  });
});

describe('candidate identity and source authenticity', () => {
  it('keeps two candidates with the same printed name apart', () => {
    const out = analyseAffidavits([aff('a'), aff('x', { candidateKey: 'Candidate 2', constituency: 'Example South' })]);
    expect(find(out, 'a-samename').text).toMatch(/a shared name does not show that two affidavits are of the same person/);
    expect(out.some((f) => f.id.endsWith('-compare'))).toBe(false);
  });
  it('asks to confirm identity when one key has differently printed names', () => {
    expect(find(analyseAffidavits([aff('a'), later('b', { nameAsPrinted: 'Example Candidate Aa' })]), 'a-names').level).toBe('check');
  });
  it('labels a copy from someone else and says so in a comparison', () => {
    const out = analyseAffidavits([aff('a'), later('b', {}, 'copy')]);
    expect(find(out, 'b-source').text).toMatch(/Compare it with the affidavit on the Election Commission.s portal/);
    expect(find(out, 'a-b-compare').text).toMatch(/One of the two is not from an official source/);
  });
});

describe('neutral presentation', () => {
  const { state, errors } = loadExample(ws);
  it('loads the example and shows points to check without judging anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseAffidavits(state.records, { today: ws.example.today });
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) {
      const all = `${f.text} ${(f.calculation || []).join(' ')}`;
      expect(wordingProblem(all)).toBeNull();
      expect(all).not.toMatch(NEUTRAL);
    }
    expect(find(out, 'r1-r2-compare').text).toMatch(/draws no conclusion/);
  });
  it('keeps the definition text free of loaded words', () => {
    const text = JSON.stringify({ ...ws, example: undefined });
    expect(text).not.toMatch(NEUTRAL);
  });
  it('leaves private notes out of the packet and refuses identifiers', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'mismatch' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private opinion' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('https://affidavit.eci.gov.in/');
    expect(packet).not.toContain('my private opinion');
    const { errors: e } = buildRecord(ws, 'mismatch', { fields: { candidateKey: { raw: 'Candidate 1' }, detail: { raw: 'PAN ABCPE1234F on page 3' } }, provenance: 'own' });
    expect(e.detail).toMatch(/PAN/);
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
  it('labels every affidavit field, offers the four states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add an affidavit');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-affidavit-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-affidavit-${f.id}"]`)).not.toBeNull();
    }
    const states = host.querySelector('select[aria-label="Movable assets: spouse: what the document shows"]').textContent;
    for (const word of ['Left blank', 'Not applicable', 'Unreadable']) expect(states).toContain(word);
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-sec-reading')).not.toBeNull();
  });
});
