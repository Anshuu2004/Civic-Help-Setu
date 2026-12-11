// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseElectricity, slabCharge, unitsFromReadings } from '../recordWorkspaces/electricity-bill-dispute.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';
import { prepareEvidence } from '../../services/recordWorkspaceEvidence.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Build a record from typed values: a string is what the person typed, an object is a state.
function rec(typeId, values, id) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}

const NA = { state: 'na' };
const tariff = (over = {}) => rec('tariff', { tariffVersion: 'LT-1 Domestic 2025-26', effectiveFrom: '2025-04-01', basis: 'period', upto1: '100', rate1: '3.50', upto2: '200', rate2: '5.00', upto3: NA, rate3: NA, rateAbove: '6.80', ...over }, over.id || 't1');
const bill = (id, over = {}) => rec('bill', {
  periodFrom: '2025-06-01', periodTo: '2025-06-30', readingType: 'actual', previousReading: '1000', currentReading: '1150', multiplier: NA,
  unitsBilled: '150', tariffVersion: 'LT-1 Domestic 2025-26', energyCharge: '600', fixedCharge: '60', duty: '33', otherCharges: '0',
  adjustment: NA, deposit: NA, arrears: '0', totalPayable: '693', ...over,
}, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and uses neutral wording', () => {
    expect(findWorkspace('electricity-bill-dispute')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('never asks for an account number, password or identity number', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/password|account number|consumer number|aadhaar|otp/);
  });
});

describe('slab boundaries', () => {
  const t = tariff();
  it.each([
    [0, 0],
    [99.5, 34825],
    [100, 35000],
    [100.5, 35250],
    [200, 85000],
    [201, 85680],
    [350, 187000],
  ])('%s kWh costs %s paise', (units, paise) => {
    expect(slabCharge(t, units).paise).toBe(paise);
  });
  it('shows one calculation line per slab used', () => {
    expect(slabCharge(t, 201).lines).toEqual([
      '100 kWh (0 to 100 kWh) x ₹3.50 = ₹350.00',
      '100 kWh (100 to 200 kWh) x ₹5.00 = ₹500.00',
      '1 kWh (above 200 kWh) x ₹6.80 = ₹6.80',
    ]);
  });
  it('refuses an incomplete or out-of-order table instead of guessing', () => {
    expect(slabCharge(tariff({ rate2: { state: 'unknown' } }), 150)).toBeNull();
    expect(slabCharge(tariff({ upto2: '50' }), 150)).toBeNull();
    expect(slabCharge(tariff({ rateAbove: { state: 'unknown' } }), 150)).toBeNull();
  });
  it('rounds each slab to the paisa, half a paisa upwards, before adding', () => {
    const odd = tariff({ rate1: '3.33', rate2: '4.99' });
    // 0.5 x 333 paise = 166.5 paise, shown on a bill as ₹1.67.
    expect(slabCharge(odd, 0.5)).toEqual({ paise: 167, lines: ['0.5 kWh (0 to 100 kWh) x ₹3.33 = ₹1.67'] });
    // 100 x 333 = 33,300 and 0.5 x 499 = 249.5, so 249.5 rounds to 250 before adding.
    expect(slabCharge(odd, 100.5).paise).toBe(33550);
  });
  it('refuses rates that are not whole paise', () => {
    expect(() => tariff({ rate1: '3.333' })).toThrow(/rate1/);
  });
});

describe('units and readings', () => {
  it('works out units with the multiplying factor', () => {
    expect(unitsFromReadings(bill('b', { multiplier: '2' }))).toBe(300);
    expect(unitsFromReadings(bill('b'))).toBe(150);
    expect(unitsFromReadings(bill('b', { multiplier: { state: 'unknown' } }))).toBeNull();
  });
  it('flags units that do not match the readings, with the calculation', () => {
    const f = find(analyseElectricity([bill('b1', { unitsBilled: '160' })]), 'b1-units');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['(1,150 - 1,000) x 1 = 150 kWh', 'Units billed = 160 kWh', 'Difference = 10 kWh']);
  });
  it('reports missing readings as a gap and names them', () => {
    const f = find(analyseElectricity([bill('b1', { currentReading: { state: 'unreadable' } })]), 'b1-units');
    expect(f.level).toBe('gap');
    expect(f.text).toContain('current reading is not known');
  });
  it('treats a lower current reading as a question about a meter change', () => {
    const f = find(analyseElectricity([bill('b1', { currentReading: '900' })]), 'b1-units');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/meter is replaced or rolls over/);
  });
  it('checks that each bill starts where the last one ended, and flags gaps and overlaps', () => {
    const b1 = bill('b1');
    const b2 = bill('b2', { periodFrom: '2025-07-05', periodTo: '2025-07-31', previousReading: '1160', currentReading: '1300', unitsBilled: '140', energyCharge: '550', totalPayable: '643' });
    const out = analyseElectricity([b2, b1]);
    expect(find(out, 'b2-continuity').calculation).toContain('Difference = 10');
    expect(find(out, 'b2-gap').text).toMatch(/^4 days between 2025-06-30 and 2025-07-05/);
    const b3 = bill('b3', { periodFrom: '2025-06-25', periodTo: '2025-07-24', previousReading: '1150', currentReading: '1250', unitsBilled: '100', energyCharge: '350', totalPayable: '443' });
    expect(find(analyseElectricity([b1, b3]), 'b3-overlap').text).toMatch(/overlap by 6 days/);
  });
});

describe('estimated, actual and corrected readings', () => {
  const b1 = bill('b1');
  const est = bill('b2', { periodFrom: '2025-07-01', periodTo: '2025-07-31', readingType: 'estimated', previousReading: '1150', currentReading: { state: 'blank' }, unitsBilled: '180', energyCharge: '750', totalPayable: '843' });
  it('does not treat an estimate as a meter reading', () => {
    expect(find(analyseElectricity([b1, est]), 'b2-units').text).toMatch(/marked as estimated/);
  });
  it('reconciles a run of estimates against the next actual reading', () => {
    const actual = bill('b3', { periodFrom: '2025-08-01', periodTo: '2025-08-31', previousReading: '1150', currentReading: '1440', unitsBilled: '120', energyCharge: '450', totalPayable: '543' });
    const f = find(analyseElectricity([b1, est, actual]), 'b3-estimates');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual([
      'Meter: (1,440 - 1,150) x 1 = 290 kWh',
      'Units billed on these 2 bills: 180 + 120 = 300 kWh',
      'Difference = 10 kWh',
    ]);
    expect(f.text).toMatch(/differ from what the meter recorded by 10 kWh/);
  });
  it('accepts a corrected reading as the end of an estimated run', () => {
    const corrected = bill('b3', { periodFrom: '2025-08-01', periodTo: '2025-08-31', readingType: 'corrected', previousReading: '1150', currentReading: '1440', unitsBilled: '110', energyCharge: '400', totalPayable: '493' });
    expect(find(analyseElectricity([b1, est, corrected]), 'b3-estimates').level).toBe('note');
  });
  it('says the estimates cannot be reconciled when a value is unknown', () => {
    const actual = bill('b3', { periodFrom: '2025-08-01', periodTo: '2025-08-31', previousReading: '1150', currentReading: '1440', unitsBilled: { state: 'unknown' } });
    expect(find(analyseElectricity([b1, est, actual]), 'b3-estimates').level).toBe('gap');
  });
});

describe('totals, negative adjustments and rounding', () => {
  it('adds negative adjustments, deposit interest credits and advances', () => {
    const b = bill('b1', { adjustment: '-120.50', deposit: '-12.25', arrears: '-50', totalPayable: '510.25' });
    const f = find(analyseElectricity([b]), 'b1-total');
    expect(f.level).toBe('note');
    expect(f.calculation).toContain('Adjustments: -₹120.50');
    expect(f.calculation).toContain('Sum of the parts = ₹510.25');
  });
  it('explains a difference under one rupee as possible rounding', () => {
    const f = find(analyseElectricity([bill('b1', { duty: '32.60' })]), 'b1-total');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/₹0\.40, less than one rupee/);
  });
  it('flags a difference of one rupee or more with the calculation', () => {
    const f = find(analyseElectricity([bill('b1', { totalPayable: '700' })]), 'b1-total');
    expect(f.level).toBe('check');
    expect(f.calculation.slice(-3)).toEqual(['Sum of the parts = ₹693.00', 'Total printed on the bill = ₹700.00', 'Difference = ₹7.00']);
  });
  it('counts blank and not-applicable parts as zero but refuses to add unknown ones', () => {
    expect(find(analyseElectricity([bill('b1', { otherCharges: { state: 'blank' } })]), 'b1-total').level).toBe('note');
    const f = find(analyseElectricity([bill('b1', { duty: { state: 'unknown' } })]), 'b1-total');
    expect(f.level).toBe('gap');
    expect(f.text).toContain('electricity duty and taxes');
  });
  it('keeps paise exact where floating point would drift', () => {
    const b = bill('b1', { energyCharge: '0.10', fixedCharge: '0.20', duty: '0', unitsBilled: '0', currentReading: '1000', totalPayable: '0.30' });
    expect(find(analyseElectricity([b]), 'b1-total').calculation).toContain('Difference = ₹0.00');
  });
});

describe('tariff versions', () => {
  it('uses the tariff named on the bill and compares the energy charge', () => {
    const f = find(analyseElectricity([tariff(), bill('b1', { energyCharge: '650', totalPayable: '743' })]), 'b1-slab');
    expect(f.level).toBe('check');
    expect(f.calculation[0]).toBe('Using the tariff named on the bill: LT-1 Domestic 2025-26');
    expect(f.calculation).toContain('Difference = ₹50.00');
  });
  it('falls back to the tariff in force when the bill does not name one', () => {
    const f = find(analyseElectricity([tariff(), bill('b1', { tariffVersion: { state: 'blank' } })]), 'b1-slab');
    expect(f.calculation[0]).toBe('Using the latest tariff in force when the period began: LT-1 Domestic 2025-26');
    expect(f.level).toBe('note');
  });
  it('does not work out a charge when the tariff changed during the period', () => {
    const newer = tariff({ id: 't2', tariffVersion: 'LT-1 Domestic 2025-26 revised', effectiveFrom: '2025-06-16', rate1: '3.80' });
    const f = find(analyseElectricity([tariff(), newer, bill('b1')]), 'b1-slab');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/took effect during the bill/);
    expect(f.calculation).toBeUndefined();
  });
  it('does not stretch monthly slab limits over a longer period', () => {
    const f = find(analyseElectricity([tariff({ basis: 'monthly' }), bill('b1', { periodFrom: '2025-05-01', periodTo: '2025-06-30' })]), 'b1-slab');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/covers 61 days/);
  });
});

describe('invented example and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows at least one point to check without accusing anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseElectricity(state.records);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(f.text)).toBeNull();
  });
  it('makes a packet with the chronology, calculations and sources but no private notes or photo bytes', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'bill' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11', evidence: [{ name: 'meter.jpg', type: 'image/jpeg', size: 4096, sha256: 'c'.repeat(64), removed: ['GPS location'], bytes: new Uint8Array([1, 2, 3]) }] });
    expect(packet).toContain('CHRONOLOGY');
    expect(packet).toContain('Units billed on these 2 bills: 180 + 110 = 290 kWh');
    expect(packet).toContain('https://indiacode.gov.in/');
    expect(packet).toContain('meter.jpg (image/jpeg, 4 KB, SHA-256');
    expect(packet).not.toContain('my private worry');
    expect(packet).not.toMatch(/\b1,2,3\b/);
  });
});

describe('meter photos', () => {
  it('refuses malformed uploads with a plain message', async () => {
    await expect(prepareEvidence(new TextEncoder().encode('%PDF-1.4'), 'bill.pdf')).rejects.toThrow(/PDFs cannot be added/);
    await expect(prepareEvidence(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), 'meter.png')).rejects.toThrow(/damaged or incomplete/);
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

  it('labels every bill field, offers a state for unknown values and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a bill');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      const input = host.querySelector(`#rw-bill-${f.id}`);
      expect(input).not.toBeNull();
      expect(host.querySelector(`label[for="rw-bill-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Previous reading: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-evidence-input').getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
  });
});
