// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  LATE_PROVISO_FROM,
  SIX_MONTH_LIMIT_FROM,
  addMonths,
  analyseAccidentClaim,
  dateFindings,
  documentFindings,
  expenseTotals,
  jurisdictionFinding,
  jurisdictionOptions,
  roleFindings,
  timeLimitFinding,
} from '../recordWorkspaces/road-accident-compensation-claim.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, loadState, saveState, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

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
const UNKNOWN = { state: 'unknown' };
const accident = (over = {}) => rec('accident', { accidentDate: '2026-03-14', accidentDistrict: 'District One, State A', claimContext: 'injury', policeReport: 'yes', policeRef: 'PS One', vehicle: 'identified', ...over }, over.id || 'a1');
const party = (id, over = {}) => rec('party', { shortLabel: id, role: 'injured', relation: NA, residenceDistrict: 'District Two, State A', dateOfDeath: NA, ...over }, id);
const event = (id, kind, on, over = {}) => rec('event', { on, kind, reference: NA, detail: NA, ...over }, id);
const doc = (id, over = {}) => rec('document', { title: 'Police report', group: 'police', dated: '2026-03-15', held: 'copy', extraDetails: 'no', covered: NA, ...over }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and uses neutral wording', () => {
    expect(findWorkspace('road-accident-compensation-claim')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.length).toBeGreaterThanOrEqual(2);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('never asks for names, phone numbers, identity or bank numbers', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/phone|mobile|aadhaar|account number|bank|password|otp|e-mail/);
  });
  it('has separate checklists for injury, disability and fatal-accident claims and an urgent-help note', () => {
    expect(ws.checklists.map((c) => c.id)).toEqual(expect.arrayContaining(['injury', 'disability', 'fatal']));
    expect(ws.urgentNote).toMatch(/112/);
    expect(ws.urgentNote).toMatch(/15100/);
    for (const c of ws.checklists.filter((x) => x.id !== 'sharing')) expect(c.note).toMatch(/do not need to upload/);
  });
});

describe('dates: missing and contradictory', () => {
  it('reports an unknown or unreadable accident date as a gap', () => {
    expect(find(dateFindings([accident({ accidentDate: UNKNOWN })]), 'date-accident').level).toBe('gap');
    expect(find(dateFindings([accident({ accidentDate: { state: 'unreadable' } })]), 'date-accident').text).toMatch(/unreadable/);
    expect(find(analyseAccidentClaim([accident({ accidentDate: UNKNOWN })], { today: '2026-12-11' }), 'time-limit').level).toBe('gap');
  });
  it('flags an event or expense dated before the accident, with the day count', () => {
    const out = dateFindings([accident(), event('e1', 'admission', '2026-03-10'), rec('expense', { category: 'medicines', paidOn: '2025-03-25', amount: '10', paper: 'copy', reimbursed: 'no', reimbursedAmount: NA }, 'x1')]);
    expect(find(out, 'e1-before-accident').calculation).toEqual(['2026-03-10 is 4 days before 2026-03-14']);
    expect(find(out, 'x1-before-accident').level).toBe('check');
  });
  it('flags a discharge before the admission, two dates of death and an order before the filing', () => {
    const out = dateFindings([
      accident({ claimContext: 'death' }),
      event('e1', 'admission', '2026-03-16'),
      event('e2', 'discharge', '2026-03-15'),
      event('e3', 'death', '2026-03-18'),
      party('p1', { role: 'deceased', dateOfDeath: '2026-03-19' }),
      event('e4', 'tribunalFiling', '2026-05-01'),
      event('e5', 'tribunalOrder', '2026-04-01'),
    ]);
    expect(find(out, 'e2-discharge-order').level).toBe('check');
    expect(find(out, 'death-dates').text).toMatch(/2026-03-18, 2026-03-19/);
    expect(find(out, 'e5-order-order').level).toBe('check');
  });
  it('flags dates after today', () => {
    expect(find(dateFindings([accident(), event('e1', 'tribunalHearing', '2027-01-05')], '2026-12-11'), 'e1-future').level).toBe('check');
  });
});

describe('time to apply to the Claims Tribunal', () => {
  it('adds calendar months and clamps to the end of a short month', () => {
    expect(addMonths('2026-03-14', 6)).toBe('2026-09-14');
    expect(addMonths('2025-08-31', 6)).toBe('2026-02-28');
    expect(addMonths('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('not a date', 6)).toBeNull();
  });
  it('uses the effective dates read on India Code', () => {
    expect(SIX_MONTH_LIMIT_FROM).toBe('2022-04-01');
    expect(LATE_PROVISO_FROM).toBe('2026-08-15');
  });
  it('counts the days left and warns in the last month', () => {
    const early = timeLimitFinding('2026-10-01', '2026-12-11');
    expect(early.level).toBe('note');
    expect(early.calculation).toEqual(['Accident date = 2026-10-01', 'Six calendar months later = 2027-04-01', 'Today = 2026-12-11', 'Days left = 111']);
    const late = timeLimitFinding('2026-06-20', '2026-12-11');
    expect(late.level).toBe('check');
    expect(late.text).toMatch(/Only 9 days are left/);
  });
  it('after six months, mentions the proviso without deciding it', () => {
    const f = timeLimitFinding('2026-03-14', '2026-12-11');
    expect(f.level).toBe('check');
    expect(f.calculation).toContain('Days since 2026-09-14 = 88');
    expect(f.text).toMatch(/proviso in force from 15 August 2026/);
    expect(f.text).toMatch(/to about 2027-09-14/);
    expect(f.text).toMatch(/police accident report/);
  });
  it('compares a recorded filing with the six months', () => {
    expect(timeLimitFinding('2026-03-14', '2026-12-11', '2026-09-14').level).toBe('note');
    const f = timeLimitFinding('2026-03-14', '2026-12-11', '2026-10-01');
    expect(f.level).toBe('check');
    expect(f.calculation).toContain('Filed on 2026-10-01: 17 days after 2026-09-14');
  });
  it('does not apply the limit to an accident before it was added to the Act', () => {
    const f = timeLimitFinding('2022-03-31', '2026-12-11');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/before 1 April 2022/);
  });
});

describe('claimant roles', () => {
  it('needs a claimant and, for a death, legal representatives', () => {
    expect(find(roleFindings([accident(), party('Owner', { role: 'owner' })]), 'role-claimant').level).toBe('gap');
    const death = roleFindings([accident({ claimContext: 'death' }), party('Person who died', { role: 'deceased', dateOfDeath: '2026-03-14' })]);
    expect(find(death, 'role-legal-rep').level).toBe('gap');
  });
  it('lists every legal representative and says the ones who do not join are made respondents', () => {
    const f = find(roleFindings([
      accident({ claimContext: 'death' }),
      party('Person who died', { role: 'deceased', dateOfDeath: '2026-03-14' }),
      party('Spouse', { role: 'legalRep', relation: 'spouse' }),
      party('Child 1', { role: 'legalRep', relation: 'child' }),
    ]), 'role-legal-rep');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/2 legal representatives are recorded \(Spouse, Child 1\)/);
    expect(f.text).toMatch(/made respondents/);
  });
  it('asks to confirm a legal representative on an injury claim, and names agents and unknown roles', () => {
    const out = roleFindings([accident(), party('Rep', { role: 'legalRep' }), party('Helper', { role: 'agent' }), party('Someone', { role: UNKNOWN })]);
    expect(find(out, 'role-mismatch').level).toBe('check');
    expect(find(out, 'role-agent').text).toMatch(/written authority/);
    expect(find(out, 'role-unknown').text).toMatch(/Someone/);
  });
  it('asks for the claim context when it is not known', () => {
    expect(find(roleFindings([accident({ claimContext: UNKNOWN }), party('A')]), 'role-context').level).toBe('gap');
  });
});

describe('jurisdiction: only the places the Act names, never a tribunal', () => {
  it('lists the accident place, the claimant\'s place and the respondent\'s place once each', () => {
    const records = [accident(), party('A', { residenceDistrict: 'district one, state a' }), party('Owner', { role: 'owner', residenceDistrict: 'District Three, State B' })];
    const opts = jurisdictionOptions(records);
    expect(opts.distinct).toEqual(['District One, State A', 'District Three, State B']);
    const f = jurisdictionFinding(records);
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/State Government's notification/);
    expect(f.calculation).toContain('Where a respondent lives: District Three, State B');
  });
  it('marks unknown places as a gap instead of guessing, and never lists the insurer\'s office', () => {
    const f = jurisdictionFinding([accident({ accidentDistrict: UNKNOWN }), party('A', { residenceDistrict: UNKNOWN }), party('Insurer', { role: 'insurer', residenceDistrict: 'Head Office City' })]);
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/No place is known yet/);
    expect(f.calculation).toEqual(['Where the accident happened: not known', 'Where a claimant lives or carries on business (A): not known']);
  });
});

describe('expenses and documents', () => {
  it('adds expenses in whole paise and keeps reimbursements apart', () => {
    const t = expenseTotals([
      rec('expense', { category: 'medicines', paidOn: '2026-03-20', amount: '0.10', paper: 'copy', reimbursed: 'no', reimbursedAmount: NA }, 'x1'),
      rec('expense', { category: 'medicines', paidOn: '2026-03-21', amount: '0.20', paper: 'none', reimbursed: 'partly', reimbursedAmount: '0.05' }, 'x2'),
      rec('expense', { category: 'hospital', paidOn: '2026-03-21', amount: UNKNOWN, paper: 'none', reimbursed: 'no', reimbursedAmount: NA }, 'x3'),
    ]);
    expect(t.byCat).toEqual({ medicines: 30 });
    expect(t.total).toBe(30);
    expect(t.reimbursed).toBe(5);
    expect(t.unknown).toEqual(['x3']);
    expect(t.noPaper).toEqual(['x2']);
  });
  it('indexes documents and asks about covering extra details before sharing', () => {
    const out = documentFindings([doc('d1'), doc('d2', { title: 'Discharge summary', group: 'medical', extraDetails: 'yes', covered: 'no' }), doc('d3', { title: 'Lab report', group: 'medical', extraDetails: 'yes', covered: 'yes' })], 'injury');
    expect(find(out, 'document-index').calculation[1]).toBe('D2. Discharge summary (Medical; dated 2026-03-15; copy held)');
    expect(find(out, 'd2-mask').level).toBe('check');
    expect(find(out, 'd3-mask')).toBeUndefined();
    expect(find(out, 'document-groups')).toBeUndefined();
  });
  it('names the document groups a fatal claim has not listed yet', () => {
    expect(find(documentFindings([doc('d1')], 'death'), 'document-groups').text).toMatch(/death, relationship or legal heir/);
  });
});

describe('invented example, packet and privacy', () => {
  const { state, errors } = loadExample(ws);
  const out = analyseAccidentClaim(state.records, { today: ws.example.today });
  it('loads and shows points to check without accusing anyone', () => {
    expect(errors).toEqual([]);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    expect(find(out, 'r9-before-accident').level).toBe('check');
    expect(find(out, 'channels').text).toMatch(/not a tribunal filing/);
    expect(find(out, 'expenses').calculation).toContain('Not reimbursed = ₹20,760.50 - ₹1,000.00 = ₹19,760.50');
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('makes an indexed packet with the chronology and sources but no private notes', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'accident' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('CHRONOLOGY');
    expect(packet).toMatch(/1\. 2025-03-25 {2}Paid: Medicines/);
    expect(packet).toContain('D2. Discharge summary (Medical; dated 2026-03-20; original held)');
    expect(packet).toContain('https://indiacode.gov.in/');
    expect(packet).not.toContain('my private worry');
    expect(packet).not.toContain('Your private note');
  });
  it('saves only when the person opts in, on this device', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    expect(ws.persistence).toBe('device');
    expect(loadState(ws, storage).saved).toBe(false);
    expect(saveState(ws, state, storage)).toBe(true);
    expect(loadState(ws, storage).state.records).toHaveLength(state.records.length);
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

  it('labels every field, offers value states, announces findings and shows an accessible packet', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a document');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'document').fields) {
      expect(host.querySelector(`#rw-document-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-document-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Date on the document: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.textContent).toContain('NALSA helpline 15100');
    const show = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Show printable packet');
    expect(show.getAttribute('aria-controls')).toBe('rw-packet');
    act(() => show.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const pre = host.querySelector('#rw-packet');
    expect(pre.getAttribute('aria-label')).toBe('Printable packet');
    expect(pre.getAttribute('tabindex')).toBe('0');
    expect(show.getAttribute('aria-expanded')).toBe('true');
  });
});
