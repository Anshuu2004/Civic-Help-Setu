// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  FEE_TABLE,
  LIMIT_VERSIONS,
  addYears,
  analyseConsumerCase,
  commissionFor,
  documentFindings,
  feeFinding,
  feeFor,
  jurisdictionFinding,
  limitVersionOn,
  limitationFinding,
  territorialFinding,
} from '../recordWorkspaces/consumer-commission-filing.js';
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

const UNKNOWN = { state: 'unknown' };
const NA = { state: 'na' };
const TODAY = '2026-12-11';
const LAKH = 10000000; // paise
const dispute = (over = {}) => rec('dispute', {
  kind: 'goods', consideration: '40,000', valueSure: 'yes', unfairContract: 'no', relief: 'Refund', complainantDistrict: 'Riverside',
  causeDistrict: 'Riverside', chosenLevel: 'district', chosenDistrict: 'Riverside', filingOn: '2026-12-15', ...over,
}, 'd');
const party = (id, label, place) => rec('party', { label, role: 'seller', place }, id);
const cause = (id, kind, on) => rec('causeDate', { kind, on }, id);
const doc = (id, title, category, over = {}) => rec('document', { title, category, dated: '2026-01-10', held: 'copy', amount: NA, ...over }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and cites official sources with check dates', () => {
    expect(findWorkspace('consumer-commission-filing')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    for (const s of ws.sources) {
      expect(s.url).toMatch(/^https:\/\/[^/]*(gov\.in|nic\.in)\//);
      expect(s.checkedOn).toBe('2026-12-11');
    }
    expect(ws.sources.map((s) => s.id)).toEqual(expect.arrayContaining(['act', 'doca', 'ejagriti', 'ncdrc', 'nalsa']));
  });
  it('says it does not file a case or decide one', () => {
    expect(ws.reviewNote).toMatch(/does not file a case/);
    expect(ws.reviewNote).toMatch(/legal-aid/);
  });
  it('keeps the four checks separate and gives an indexed evidence checklist', () => {
    expect(ws.sections[0].items.map((x) => x.split(':')[0])).toEqual(['Jurisdiction', 'Limitation', 'Fee', 'Documents']);
    const evidence = ws.checklists.find((c) => c.id === 'evidence').items.join(' ');
    for (const word of ['Invoice', 'Warranty', 'Letters', 'relief']) expect(evidence).toContain(word);
  });
});

describe('threshold changes and source-version history', () => {
  it('keeps the limits as enacted and the 2021 Rules as dated versions', () => {
    expect(LIMIT_VERSIONS.map((v) => [v.id, v.effectiveFrom, v.effectiveTo])).toEqual([['act2019', null, '2021-12-29'], ['rules2021', '2021-12-30', null]]);
    expect(limitVersionOn('2021-12-29').id).toBe('act2019');
    expect(limitVersionOn('2021-12-30').id).toBe('rules2021');
  });
  it('routes by value at the edges of each limit, upper limits included', () => {
    const v = limitVersionOn(TODAY);
    expect(commissionFor(50 * LAKH, v)).toBe('district');
    expect(commissionFor(50 * LAKH + 1, v)).toBe('state');
    expect(commissionFor(200 * LAKH, v)).toBe('state');
    expect(commissionFor(200 * LAKH + 1, v)).toBe('national');
  });
  it('uses the limits in force on the filing date', () => {
    const value = '75,00,000';
    expect(find([jurisdictionFinding([dispute({ consideration: value, filingOn: '2021-06-01', chosenLevel: UNKNOWN })], TODAY)], 'pecuniary').text).toMatch(/District Commission/);
    const now = jurisdictionFinding([dispute({ consideration: value, chosenLevel: UNKNOWN })], TODAY);
    expect(now.text).toMatch(/State Commission/);
    expect(now.calculation[1]).toBe('Limits used: Jurisdiction Rules, 2021 (G.S.R. 912(E)), in force from 2021-12-30');
  });
  it('sends unfair-contract complaints to the State or National Commission only', () => {
    const v = limitVersionOn(TODAY);
    expect(commissionFor(10 * LAKH, v, true)).toBe('state');
    expect(commissionFor(1000 * LAKH + 1, v, true)).toBe('national');
  });
  it('lets you add a newer limit notification, used from its date and flagged for checking', () => {
    const newer = rec('limitVersion', { title: 'Example newer limits', effectiveFrom: '2026-12-01', districtUpTo: '1,00,00,000', stateUpTo: '5,00,00,000' }, 'v');
    const records = [dispute({ consideration: '75,00,000', chosenLevel: UNKNOWN }), newer];
    const f = jurisdictionFinding(records, TODAY);
    expect(f.text).toMatch(/District Commission/);
    expect(f.calculation[1]).toMatch(/Example newer limits, in force from 2026-12-01 \(entered by you; confirm the source\)/);
    expect(find(analyseConsumerCase(records, { today: TODAY }), 'v-version').level).toBe('check');
    expect(jurisdictionFinding([dispute({ consideration: '75,00,000', filingOn: '2026-11-30', chosenLevel: UNKNOWN }), newer], TODAY).text).toMatch(/State Commission/);
  });
});

describe('valuation that is uncertain goes to legal aid', () => {
  it('flags a value within ten per cent of a limit', () => {
    const f = jurisdictionFinding([dispute({ consideration: '47,00,000' })], TODAY);
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/within ten per cent of the ₹50,00,000.00 limit.*legal-aid clinic/);
    expect(jurisdictionFinding([dispute({ consideration: '40,00,000' })], TODAY).level).toBe('note');
  });
  it('flags an unknown or unsure value and a chosen commission that differs', () => {
    expect(jurisdictionFinding([dispute({ consideration: UNKNOWN })], TODAY).text).toMatch(/not by the compensation you ask for/);
    expect(jurisdictionFinding([dispute({ valueSure: 'no' })], TODAY).level).toBe('gap');
    const f = jurisdictionFinding([dispute({ chosenLevel: 'state' })], TODAY);
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/You chose the State Commission/);
  });
});

describe('territorial edge cases', () => {
  it('lists each ground and accepts a choice that fits one, ignoring case and spaces', () => {
    const f = territorialFinding([dispute({ chosenDistrict: '  riverside ' }), party('p1', 'Seller', 'Hill Town')]);
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/Riverside; Hill Town/);
    expect(f.calculation).toContain('Where Seller lives, carries on business, has a branch office or personally works for gain: Hill Town');
  });
  it('flags a district that fits no ground', () => {
    expect(territorialFinding([dispute({ chosenDistrict: 'Far Away' }), party('p1', 'Seller', 'Hill Town')]).level).toBe('check');
  });
  it('needs permission when only one of several opposite parties is in the chosen district', () => {
    const records = [dispute({ complainantDistrict: 'Riverside', causeDistrict: 'Riverside', chosenDistrict: 'Hill Town' }), party('p1', 'Seller', 'Hill Town'), party('p2', 'Manufacturer', 'Port City')];
    const f = territorialFinding(records);
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/only some of the opposite parties.*permission/);
  });
  it('treats a district shared by every opposite party as a plain ground', () => {
    const f = territorialFinding([dispute({ chosenDistrict: 'Hill Town' }), party('p1', 'Seller', 'Hill Town'), party('p2', 'Manufacturer', 'hill town')]);
    expect(f.level).toBe('note');
    expect(f.calculation).toContain('Where each opposite party lives, carries on business, has a branch office or personally works for gain: Hill Town');
  });
  it('marks the list incomplete when a place is not known', () => {
    const f = territorialFinding([dispute({ causeDistrict: UNKNOWN }), party('p1', 'Seller', UNKNOWN)]);
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/2 places are not known/);
  });
});

describe('limitation dates and their ambiguity', () => {
  it('adds two calendar years, with 29 February falling back to 28 February', () => {
    expect(addYears('2024-02-29', 2)).toBe('2026-02-28');
    expect(addYears('2025-03-01', 2)).toBe('2027-03-01');
  });
  it('counts the last day as still within time', () => {
    expect(limitationFinding([dispute({ filingOn: '2026-12-10' }), cause('c', 'purchase', '2024-12-10')], TODAY).level).toBe('note');
    expect(limitationFinding([dispute({ filingOn: '2026-12-11' }), cause('c', 'purchase', '2024-12-10')], TODAY).level).toBe('check');
  });
  it('calls it a legal question when dates disagree', () => {
    const f = limitationFinding([dispute(), cause('c1', 'purchase', '2024-10-01'), cause('c2', 'refusal', '2025-08-20')], TODAY);
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/That is a legal question; ask legal aid/);
    expect(f.calculation).toEqual([
      'Purchase or service date 2024-10-01 + 2 years = 2026-10-01 (passed by 75 days on 2026-12-15)',
      'Refusal or last reply from the other side 2025-08-20 + 2 years = 2027-08-20 (248 days left on 2026-12-15)',
    ]);
  });
  it('mentions condonation without promising it, and uses today when no filing date is set', () => {
    const f = limitationFinding([dispute({ filingOn: UNKNOWN }), cause('c', 'defect', '2023-01-05')], TODAY);
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/by 2026-12-11.*may admit.*sufficient cause/);
    expect(limitationFinding([dispute(), cause('c', 'defect', UNKNOWN)], TODAY).level).toBe('gap');
  });
});

describe('fee', () => {
  it('finds the band with inclusive upper limits', () => {
    expect(FEE_TABLE).toHaveLength(11);
    expect(feeFor(5 * LAKH, TODAY).fee).toBe(0);
    expect(feeFor(5 * LAKH + 1, TODAY).fee).toBe(20000);
    expect(feeFor(1000 * LAKH + 1, TODAY)).toEqual({ fee: 750000, band: 'above ₹10,00,00,000.00' });
  });
  it('does not guess a fee before the table checked here applied', () => {
    expect(feeFinding([dispute({ filingOn: '2022-06-01' })], TODAY).level).toBe('gap');
    expect(feeFinding([dispute({ consideration: '12,00,000' })], TODAY).text).toMatch(/up to ₹20,00,000.00 has a fee of ₹400.00/);
  });
});

describe('documents and objections', () => {
  it('says what to do when the invoice is missing', () => {
    const out = documentFindings([dispute(), doc('e1', 'UPI payment screenshot', 'payment'), doc('e2', 'Invoice copy', 'invoice', { held: 'none' })]);
    expect(find(out, 'missing-invoice').text).toMatch(/proof of payment is listed/);
    expect(find(out, 'missing-documents').text).toMatch(/warranty/);
  });
  it('numbers the evidence index and checks invoice totals against the value', () => {
    const out = documentFindings([dispute({ consideration: '40,000' }), doc('e1', 'Invoice', 'invoice', { amount: '30,000' }), doc('e2', 'Installation bill', 'invoice', { amount: '10,000' }), doc('e3', 'Warranty card', 'warranty'), doc('e4', 'Chat', 'correspondence'), doc('e5', 'Repair estimate', 'relief')]);
    expect(find(out, 'document-index').calculation[0]).toBe('E1. Invoice (Invoice or bill; dated 2026-01-10; copy held)');
    expect(find(out, 'invoice-value')).toBeUndefined();
    expect(find(out, 'missing-documents')).toBeUndefined();
  });
  it('keeps an open objection as a point to check, and an answered one as a note', () => {
    const o1 = rec('objection', { on: '2026-12-01', kind: 'fee', text: 'Fee not paid', status: 'open' }, 'o1');
    const o2 = rec('objection', { on: '2026-12-01', kind: 'format', text: 'Pages not numbered', status: 'cured' }, 'o2');
    const out = analyseConsumerCase([dispute(), o1, o2], { today: TODAY });
    expect(find(out, 'o1-objection').text).toMatch(/fee objection .* still open after 10 days/);
    expect(find(out, 'o2-objection').level).toBe('note');
  });
});

describe('example and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads and uses neutral wording', () => {
    expect(errors).toEqual([]);
    const out = analyseConsumerCase(state.records, { today: ws.example.today });
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('prints the evidence index and the source list with dates', () => {
    const packet = buildPacket(ws, state, { today: TODAY });
    expect(packet).toContain('E1. Tax invoice');
    expect(packet).toContain('https://e-jagriti.gov.in/');
    expect(packet).toContain('2026-12-11');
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
  it('labels the dispute fields and offers not-known states', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add the dispute details');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) expect(host.querySelector(`label[for="rw-dispute-${f.id}"]`)).not.toBeNull();
    expect(host.querySelector('select[aria-label="Value of the goods or services paid as consideration: what the document shows"]')).not.toBeNull();
  });
});
