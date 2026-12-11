// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  analyseProcurement,
  groupByToken,
  paymentReconciliation,
  showWeight,
  specFor,
  toGrams,
} from '../recordWorkspaces/procurement-centre-register.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id, provenance = 'slip') {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields, provenance });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}

const NA = { state: 'na' };
const TODAY = '2026-12-11';
const SEASON = 'RMS 2026-27';
const win = (over = {}) => rec('window', { crop: 'Wheat', season: SEASON, area: 'State A', opensOn: '2026-04-01', closesOn: '2026-05-31', pricePerQuintal: '2,500', citation: 'W-1', whereRead: 'order', lastChecked: '2026-11-01', ...over }, 'w', 'order');
const spec = (id, over = {}) => rec('spec', { crop: 'Wheat', season: SEASON, parameter: 'Moisture', maxValue: '12', unit: 'percent', effectiveFrom: '2026-04-01', citation: `S-${id}`, whereRead: 'order', lastChecked: '2026-11-01', ...over }, id, 'order');
const lot = (id, over = {}) => rec('lot', { token: 'T-100', crop: 'Wheat', season: SEASON, centre: 'Centre 7', agency: 'fci', tokenOn: '2026-04-10', arrivedOn: '2026-04-11', offered: '20', offeredUnit: 'quintal', bagKg: NA, ...over }, id);
const weigh = (id, by, net, unit = 'quintal', over = {}) => rec('weighment', { token: 'T-100', on: '2026-04-11', by, net, unit, bagKg: NA, ...over }, id, by === 'own' ? 'own' : 'slip');
const test = (id, value, result, over = {}, provenance = 'slip') => rec('qualityTest', { token: 'T-100', on: '2026-04-11', parameter: 'Moisture', value, result, ...over }, id, provenance);
const buy = (id, accepted, rejected, over = {}) => rec('purchase', { token: 'T-100', on: '2026-04-12', accepted, rejected, unit: 'quintal', bagKg: NA, reason: { state: 'blank' }, receipt: 'R-1', ...over }, id);
const pay = (id, amount, over = {}) => rec('payment', { token: 'T-100', on: '2026-04-20', amount, ref: 'P-1', ...over }, id, 'portal');
const find = (out, id) => out.find((f) => f.id === id);
const run = (records) => analyseProcurement(records, { today: TODAY });

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('procurement-centre-register')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('records roles, never names, and asks for no account or identity numbers', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).toContain('payment reference (not an account number)');
    expect(labels.replace('(not an account number)', '')).not.toMatch(/officer'?s name|staff name|name of|aadhaar|account number|ifsc|phone/);
    expect(labels).toMatch(/role or office, not a name/);
    expect(ws.reviewNote).toMatch(/never names or blames anyone/);
  });
  it('captures every stage with the source of the value, and explains the authority and route', () => {
    expect(ws.recordTypes.map((t) => t.id)).toEqual(['window', 'spec', 'lot', 'weighment', 'qualityTest', 'purchase', 'payment', 'dispute']);
    expect(ws.provenance.map((p) => p.id)).toContain('verbal');
    const route = ws.sections.find((s) => s.id === 'authority').items.join(' ');
    expect(route).toMatch(/district office/);
    expect(route).toMatch(/not read in an official procedure/);
  });
});

describe('unit conversions', () => {
  it('converts kg, quintals, tonnes and bags to whole grams', () => {
    expect(toGrams(1, 'quintal')).toBe(100000);
    expect(toGrams(2.5, 'tonne')).toBe(2500000);
    expect(toGrams(1234.5, 'kg')).toBe(1234500);
    expect(toGrams(80, 'bags', 50)).toBe(4000000);
    expect(toGrams(3, 'bags', 49.75)).toBe(149250);
  });
  it('does not guess a bag weight or an unknown unit', () => {
    expect(toGrams(80, 'bags', null)).toBeNull();
    expect(toGrams(5, 'maund')).toBeNull();
    expect(find(run([lot('l'), weigh('x', 'centre', '40', 'bags', { bagKg: { state: 'unknown' } })]), 'x-unit').text).toMatch(/weight of one bag is not known/);
  });
  it('shows weights in quintals and kg', () => {
    expect(showWeight(1234500)).toBe('12.345 quintals (1,234.5 kg)');
  });
  it('compares a centre weighment in quintals with your own in kg', () => {
    const f = find(run([lot('l'), weigh('c', 'centre', '19.8'), weigh('o', 'own', '2,010', 'kg')]), 'l-weight');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['Centre weighment = 19.8 quintals (1,980 kg)', 'Your own weighing = 20.1 quintals (2,010 kg)', 'Difference = 30 kg (1.52 per cent of the centre weight)']);
    expect(find(run([lot('l'), weigh('c', 'centre', '20'), weigh('o', 'own', '2', 'tonne')]), 'l-weight').level).toBe('note');
  });
});

describe('quality parameter versions', () => {
  const v1 = spec('s1');
  const v2 = spec('s2', { maxValue: '14', effectiveFrom: '2026-04-15' });
  it('uses the limit in force on the test date', () => {
    expect(specFor([v2, v1], 'Wheat', SEASON, 'moisture', '2026-04-14').spec.id).toBe('s1');
    expect(specFor([v2, v1], 'Wheat', SEASON, 'Moisture', '2026-04-15').spec.id).toBe('s2');
  });
  it('compares the value with that version and notes a later one', () => {
    const f = find(run([lot('l'), v1, v2, test('t', '13', 'rejected')]), 't-quality');
    expect(f.level).toBe('note');
    expect(f.calculation).toContain('Limit in S-s1 (from 2026-04-01) = up to 12%');
    expect(f.calculation).toContain('A later version of this limit starts 2026-04-15; it does not apply to a test on 2026-04-11.');
    const g = find(run([lot('l'), v1, v2, test('t', '13', 'rejected', { on: '2026-04-16' })]), 't-quality');
    expect(g.level).toBe('check');
    expect(g.text).toMatch(/within the limit .* recorded as rejected/);
  });
  it('flags a parameter with no published limit, a missing value and a value only told', () => {
    expect(find(run([lot('l'), v1, test('t', '3', 'rejected', { parameter: 'Damaged grains' })]), 't-spec').level).toBe('gap');
    expect(find(run([lot('l'), v1, test('t', { state: 'unknown' }, 'rejected')]), 't-value').level).toBe('gap');
    const told = find(run([lot('l'), v1, test('t', '11', 'accepted', {}, 'verbal')]), 't-quality');
    expect(told.level).toBe('gap');
    expect(told.text).toMatch(/only told to you/);
  });
});

describe('duplicate tokens', () => {
  it('flags the same token on two lots, ignoring case, spaces and hyphens', () => {
    const records = [lot('l1'), lot('l2', { token: 't 100' })];
    expect(groupByToken(records).duplicates).toHaveLength(1);
    const f = find(run(records), 'l1-duplicate');
    expect(f.level).toBe('check');
    expect(f.recordIds).toEqual(['l1', 'l2']);
    expect(find(run([lot('l1'), lot('l2', { crop: 'Paddy' })]), 'l1-duplicate').text).toMatch(/different crops/);
  });
  it('flags a stage record whose token matches no lot', () => {
    expect(find(run([lot('l'), pay('p', '100', { token: 'T-999' })]), 'p-orphan').level).toBe('gap');
  });
});

describe('partial procurement', () => {
  it('shows the share bought and asks for the reason for the rest', () => {
    const f = find(run([lot('l'), weigh('c', 'centre', '20'), buy('b', '15', '5')]), 'l-partial');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/15 quintals \(1,500 kg\) of 20 quintals \(2,000 kg\)/);
    expect(find(run([lot('l'), weigh('c', 'centre', '20'), buy('b', '15', '5', { reason: 'Moisture above limit' })]), 'l-partial').level).toBe('note');
  });
  it('flags quantities that do not add up to the weighment', () => {
    const f = find(run([lot('l'), weigh('c', 'centre', '20'), buy('b', '15', '4.5')]), 'l-reconcile');
    expect(f.calculation).toContain('Weighed - bought - not bought = 50 kg');
  });
  it('falls back to the quantity brought, converting bags', () => {
    const f = find(run([lot('l', { offered: '40', offeredUnit: 'bags', bagKg: '50' }), buy('b', '1,500', '500', { unit: 'kg' })]), 'l-partial');
    expect(f.text).toMatch(/of 20 quintals/);
  });
});

describe('payment-stage reconciliation', () => {
  it('works out the amount due in paise and compares payments', () => {
    const r = paymentReconciliation(lot('l'), [buy('b', '12.345', '0')], [pay('p1', '20,000'), pay('p2', '10,862.50')], [win()]);
    expect(r.due).toBe(3086250);
    expect(r.difference).toBe(0);
    expect(r.lines).toEqual(['12.345 quintals (1,234.5 kg) x ₹2,500.00 a quintal = ₹30,862.50', 'Payments recorded = ₹20,000.00 + ₹10,862.50 = ₹30,862.50', 'Due - paid = ₹0.00']);
  });
  it('rounds to the nearest paisa', () => {
    expect(paymentReconciliation(lot('l'), [buy('b', '0.333', '0')], [], [win({ pricePerQuintal: '2,425.50' })]).due).toBe(80769);
  });
  it('flags a short payment, no payment and an unknown price', () => {
    expect(find(run([win(), lot('l'), buy('b', '10', '0'), pay('p', '24,000')]), 'l-payment').level).toBe('check');
    expect(find(run([win(), lot('l'), buy('b', '10', '0')]), 'l-payment').text).toMatch(/₹25,000.00 is due/);
    expect(find(run([win({ pricePerQuintal: { state: 'unknown' } }), lot('l'), buy('b', '10', '0')]), 'l-payment').text).toMatch(/price per quintal is not known/);
  });
});

describe('procurement window and sources', () => {
  it('checks arrival against the window, inclusive of both ends', () => {
    expect(find(run([win(), lot('l', { arrivedOn: '2026-05-31' })]), 'l-window').level).toBe('note');
    expect(find(run([win(), lot('l', { arrivedOn: '2026-06-01' })]), 'l-window').text).toMatch(/after the procurement window/);
    expect(find(run([win(), lot('l', { arrivedOn: '2026-03-31' })]), 'l-window').calculation).toEqual(['2026-04-01 - 2026-03-31 = 1 days early']);
    expect(find(run([lot('l')]), 'l-window').level).toBe('gap');
  });
  it('flags unofficial, unnumbered or old sources', () => {
    const out = run([win({ whereRead: 'unofficial', citation: { state: 'blank' }, lastChecked: '2026-05-01' })]);
    expect(find(out, 'w-source').level).toBe('gap');
    expect(find(out, 'w-citation').level).toBe('gap');
    expect(find(out, 'w-fresh').level).toBe('check');
  });
});

describe('example and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads with neutral wording and no accusations', () => {
    expect(errors).toEqual([]);
    const out = run(state.records);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('prints the reconciliation and leaves private notes out', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'lot' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my own worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: TODAY });
    expect(packet).toContain('Due - paid = ₹2,000.00');
    expect(packet).not.toContain('my own worry');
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
  it('labels the weighment fields', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a weighment');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'weighment').fields) expect(host.querySelector(`label[for="rw-weighment-${f.id}"]`)).not.toBeNull();
    expect(host.querySelector('#rw-sec-authority')).not.toBeNull();
  });
});
