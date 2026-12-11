// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  analyseWages,
  dailyEquivalent,
  ledger,
  minimumWageFinding,
  monthlyDivisor,
  overtimeDue,
  periodDue,
  wholeMonths,
} from '../recordWorkspaces/unpaid-wage-claim-ledger.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}

const NA = { state: 'na' };
const UNKNOWN = { state: 'unknown' };
const TODAY = '2026-12-11';
const daily = (id, over = {}) => rec('period', {
  from: '2026-08-01', to: '2026-08-31', basis: 'daily', rate: '420', daysWorked: '26', fullMonth: NA, divisor: NA, pieces: NA, hoursWorked: NA,
  attendance: 'diary', overtimeHours: NA, overtimeRate: NA, notification: NA, ...over,
}, id);
const monthly = (id, over = {}) => daily(id, { basis: 'monthly', rate: '15000', fullMonth: 'no', divisor: '30', daysWorked: '13', from: '2026-09-01', to: '2026-09-30', ...over });
const pay = (id, amount, paidOn = '2026-09-05') => rec('payment', { paidOn, amount, mode: 'cash', forWhat: NA, proof: 'none' }, id);
const rate = (id, over = {}) => rec('wageRate', { title: 'Zone B unskilled', state: 'State A', dailyRate: '450', effectiveFrom: '2026-04-01', effectiveTo: '2026-09-30', citation: `N-${id}`, whereRead: 'department', lastChecked: '2026-11-30', ...over }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and uses neutral wording', () => {
    expect(findWorkspace('unpaid-wage-claim-ledger')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('says the arithmetic is a preparation aid and never asks for bank or identity details', () => {
    expect(ws.reviewNote).toMatch(/not a legal determination/);
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/aadhaar|account number|ifsc|password|otp|phone|employer'?s name/);
  });
});

describe('daily, monthly, piece and hourly pay', () => {
  it('multiplies days by a daily rate', () => {
    expect(periodDue(daily('p'))).toEqual({ paise: 1092000, lines: ['26 days x ₹420.00 = ₹10,920.00'] });
  });
  it('prorates a monthly wage by the divisor chosen, and converts it to a daily figure', () => {
    expect(periodDue(monthly('p')).paise).toBe(650000);
    expect(periodDue(monthly('p', { divisor: '26' })).paise).toBe(750000);
    expect(periodDue(monthly('p', { divisor: 'calendar' })).lines).toEqual(['₹15,000.00 x 13 days / 30 = ₹6,500.00']);
    expect(monthlyDivisor(monthly('p', { divisor: 'calendar', from: '2027-02-01', to: '2027-02-28' }))).toBe(28);
    expect(dailyEquivalent(monthly('p', { divisor: '26' }))).toEqual({ paise: 57692, lines: ['₹15,000.00 / 26 days = ₹576.92 a day'] });
  });
  it('does not guess a divisor that is not stated', () => {
    const p = monthly('p', { divisor: UNKNOWN });
    expect(periodDue(p).gap).toMatch(/not stated/);
    expect(dailyEquivalent(p)).toBeNull();
  });
  it('pays whole months only for periods that start on the 1st and end on a month\'s last day', () => {
    expect(wholeMonths('2026-09-01', '2026-11-30')).toBe(3);
    expect(wholeMonths('2026-09-02', '2026-11-30')).toBeNull();
    expect(wholeMonths('2028-02-01', '2028-02-29')).toBe(1);
    expect(periodDue(monthly('p', { fullMonth: 'yes', from: '2026-09-01', to: '2026-11-30', daysWorked: NA })).lines).toEqual(['3 whole months x ₹15,000.00 = ₹45,000.00']);
    expect(periodDue(monthly('p', { from: '2026-09-15', to: '2026-10-14' })).gap).toMatch(/one record per calendar month/);
  });
  it('handles piece rates and hourly rates', () => {
    expect(periodDue(daily('p', { basis: 'piece', rate: '2.75', pieces: '1234', daysWorked: NA })).lines).toEqual(['1,234 pieces x ₹2.75 = ₹3,393.50']);
    expect(periodDue(daily('p', { basis: 'hourly', rate: '55.50', hoursWorked: '7.5', daysWorked: NA })).paise).toBe(41625);
  });
});

describe('rounding', () => {
  it('rounds a prorated monthly wage to the nearest paisa', () => {
    // 12,345.67 x 7 / 30 = 2,880.6563... rupees, shown as ₹2,880.66.
    expect(periodDue(monthly('p', { rate: '12345.67', daysWorked: '7' })).paise).toBe(288066);
    // 10,000 x 1 / 26 = 384.615... rupees, shown as ₹384.62.
    expect(periodDue(monthly('p', { rate: '10000', daysWorked: '1', divisor: '26' })).paise).toBe(38462);
  });
  it('rounds half a paisa away from zero and keeps paise exact when adding', () => {
    expect(periodDue(daily('p', { rate: '0.05', daysWorked: '0.5' })).paise).toBe(3);
    const l = ledger([daily('a', { rate: '0.10', daysWorked: '1' }), daily('b', { rate: '0.20', daysWorked: '1', from: '2026-09-01', to: '2026-09-30' }), pay('x', '0.30')]);
    expect(l.balance).toBe(0);
  });
});

describe('missing attendance records', () => {
  it('gives a gap when the days worked are not known, and leaves the period out of the balance', () => {
    const out = analyseWages([daily('p1'), daily('p2', { from: '2026-09-01', to: '2026-09-30', daysWorked: UNKNOWN, attendance: 'none' })], { today: TODAY });
    expect(find(out, 'p2-due').level).toBe('gap');
    expect(find(out, 'p2-due').text).toMatch(/no attendance figure/);
    expect(find(out, 'p2-attendance').level).toBe('note');
    expect(find(out, 'balance').level).toBe('gap');
    expect(find(out, 'balance').text).toMatch(/wages for 1 work period/);
  });
  it('refuses more days worked than the period has', () => {
    expect(periodDue(daily('p', { daysWorked: '32' })).gap).toMatch(/more than the 31 days/);
  });
  it('flags overlapping periods that could count days twice', () => {
    expect(find(analyseWages([daily('p1'), daily('p2', { from: '2026-08-31', to: '2026-09-15' })], { today: TODAY }), 'p2-overlap').level).toBe('check');
  });
});

describe('partial payments, deductions and overtime kept apart', () => {
  it('adds several partial payments and shows the balance step by step', () => {
    const f = find(analyseWages([daily('p1'), pay('a', '4,000'), pay('b', '3,500.50', '2026-09-20'), pay('c', '1,000', '2026-10-02')], { today: TODAY }), 'balance');
    expect(f.level).toBe('note');
    expect(f.calculation).toContain('Payments received = ₹8,500.50');
    expect(f.calculation).toContain('Balance = ₹10,920.00 + ₹0.00 - ₹8,500.50 = ₹2,419.50');
  });
  it('lists deductions without subtracting them, and notes ones with nothing in writing', () => {
    const d = rec('deduction', { on: '2026-09-05', kind: 'fine', amount: '250', documented: 'no' }, 'd1');
    const out = analyseWages([daily('p1'), pay('a', '10,000'), d], { today: TODAY });
    expect(find(out, 'balance').calculation).toContain('Deductions shown or told to you (kept separate, not subtracted) = ₹250.00');
    expect(find(out, 'balance').calculation).toContain('Balance = ₹10,920.00 + ₹0.00 - ₹10,000.00 = ₹920.00');
    expect(find(out, 'd1-undocumented').text).toMatch(/fine on 2026-09-05/);
  });
  it('keeps overtime separate and labels an unknown overtime rate as a gap', () => {
    expect(overtimeDue(daily('p', { overtimeHours: '10', overtimeRate: '105' }))).toEqual({ paise: 105000, hours: 10, lines: ['10 overtime hours x ₹105.00 = ₹1,050.00'] });
    const out = analyseWages([daily('p1', { overtimeHours: '10', overtimeRate: UNKNOWN })], { today: TODAY });
    expect(find(out, 'p1-overtime').level).toBe('gap');
    expect(find(out, 'balance').calculation).toContain('Overtime due (worked out, kept separate) = ₹0.00');
  });
  it('notes a payment before the first work period as a possible advance', () => {
    expect(find(analyseWages([daily('p1'), pay('a', '500', '2026-07-25')], { today: TODAY }), 'a-early').level).toBe('note');
  });
});

describe('changing wage rates', () => {
  const april = rate('r1');
  const october = rate('r2', { title: 'Zone B unskilled', dailyRate: '462', effectiveFrom: '2026-10-01', effectiveTo: NA });
  it('compares a period with the rate in force on its dates', () => {
    const f = minimumWageFinding(daily('p1'), [april, october]);
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['Agreed daily rate = ₹420.00', 'Rate in "Zone B unskilled" (in force from 2026-04-01) = ₹450.00 a day', 'Difference = -₹30.00 a day']);
    expect(minimumWageFinding(daily('p2', { from: '2026-10-01', to: '2026-10-31', rate: '470' }), [april, october]).level).toBe('note');
  });
  it('asks to split a period when the rate changes inside it', () => {
    const f = minimumWageFinding(daily('p1', { from: '2026-09-20', to: '2026-10-10', daysWorked: '18' }), [april, october]);
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/changed during .* \(on 2026-10-01\)/);
  });
  it('asks which notification applies when several cover the same days', () => {
    const other = rate('r3', { title: 'Zone A skilled', dailyRate: '600' });
    expect(minimumWageFinding(daily('p1'), [april, other]).text).toMatch(/More than one wage notification/);
    expect(minimumWageFinding(daily('p1', { notification: 'zone a skilled' }), [april, other]).level).toBe('check');
  });
  it('flags an old check, an unofficial source and a missing number', () => {
    const out = analyseWages([rate('r1', { lastChecked: '2026-06-13', whereRead: 'unofficial', citation: { state: 'blank' } })], { today: TODAY });
    expect(find(out, 'r1-fresh').text).toMatch(/181 days ago/);
    expect(find(out, 'r1-source').level).toBe('check');
    expect(find(out, 'r1-citation').level).toBe('gap');
  });
});

describe('invented example and factual ledger export', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check without accusing anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseWages(state.records, { today: ws.example.today });
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('makes a packet with the ledger arithmetic and no private notes', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'period' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: TODAY });
    expect(packet).toContain('Balance = ₹20,150.77 + ₹0.00 - ₹11,000.00 = ₹9,150.77');
    expect(packet).toContain('₹12,000.00 x 20 days / 26 = ₹9,230.77');
    expect(packet).toContain('not a legal determination');
    expect(packet).not.toContain('my private worry');
  });
});

describe('page, keyboard and screen reader', () => {
  let root;
  let host;
  afterEach(() => {
    if (root) act(() => root.unmount());
    if (host) host.remove();
    root = null;
    host = null;
  });

  it('labels every work period field, offers value states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a work period');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-period-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-period-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Overtime rate per hour, if you know the rule: what the document shows"]').textContent).toContain('Not known');
    expect(host.querySelector('#rw-period-rate').getAttribute('inputmode')).toBe('decimal');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
  });
});
