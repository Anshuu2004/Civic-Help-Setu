// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  MIN_WORK_DAYS,
  analyseConstructionWorker,
  contributionFindings,
  monthsBetween,
  renewalFinding,
  ruleVersionOn,
  workDaysBefore,
} from '../recordWorkspaces/construction-worker-welfare-board.js';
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
const profile = (over = {}) => rec('profile', { state: 'State A', registeredOn: '2024-01-15', validUntil: '2027-06-30', age: '34', ...over }, 'p1');
const cert = (id, from, to, days) => rec('workCert', { from, to, days: String(days), issuer: 'contractor' }, id);
const rule = (id, over = {}) => rec('boardRule', {
  title: `Rule ${id}`, state: 'State A', path: 'benefit', category: 'education', effectiveFrom: '2025-04-01', effectiveTo: NA, citation: `N-${id}`,
  evidence: 'School certificate', amount: '6000', minMonths: '12', windowDays: '90', lastChecked: '2026-11-01', ...over,
}, id);
const app = (id, over = {}) => rec('application', { path: 'benefit', category: 'education', eventOn: '2025-06-01', appliedOn: '2025-07-01', receipt: 'R1', status: 'pending', decidedOn: NA, reason: NA, ...over }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and uses neutral wording', () => {
    expect(findWorkspace('construction-worker-welfare-board')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('keeps the four paths separate and never asks for bank or identity credentials', () => {
    expect(ws.recordTypes.find((t) => t.id === 'application').fields.find((f) => f.id === 'path').options.map((o) => o.id)).toEqual(['registration', 'renewal', 'benefit', 'appeal']);
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/aadhaar|bank|account|ifsc|password|otp|phone|card number/);
  });
  it('explains the official cess channels without accusing anyone', () => {
    const cess = ws.sections.find((s) => s.id === 'cess');
    expect(cess.paragraphs.join(' ')).toMatch(/local authority/);
    expect(cess.paragraphs.join(' ')).toMatch(/not an allegation/);
  });
});

describe('work days in the twelve months before an application', () => {
  it('counts certificates inside the window, including its first and last day', () => {
    const w = workDaysBefore([cert('c1', '2025-01-10', '2025-03-31', 60), cert('c2', '2025-12-01', '2026-01-09', 31)], '2026-01-10');
    expect(w.start).toBe('2025-01-10');
    expect(w.end).toBe('2026-01-09');
    expect(w.total).toBe(91);
    expect(w.lines.at(-1)).toBe('Total = 91 days');
  });
  it('leaves out a certificate that crosses the window edge and one with more days than its period', () => {
    const w = workDaysBefore([cert('c1', '2024-12-01', '2025-02-28', 60), cert('c2', '2025-06-01', '2025-06-10', 15)], '2026-01-10');
    expect(w.total).toBe(0);
    expect(w.straddling).toEqual(['c1']);
    expect(w.unknown).toEqual(['c2']);
  });
  it('gives a note at 90 days, a check below it, and a gap when uncounted certificates could change it', () => {
    const at = analyseConstructionWorker([profile(), cert('c1', '2025-03-01', '2025-08-31', MIN_WORK_DAYS), app('a1', { path: 'registration', category: NA, eventOn: NA, appliedOn: '2025-12-01' })], { today: TODAY });
    expect(find(at, 'a1-days').level).toBe('note');
    const below = analyseConstructionWorker([profile(), cert('c1', '2025-03-01', '2025-08-31', 89), app('a1', { path: 'registration', category: NA, eventOn: NA, appliedOn: '2025-12-01' })], { today: TODAY });
    expect(find(below, 'a1-days').level).toBe('check');
    const unsure = analyseConstructionWorker([profile(), cert('c1', '2025-03-01', '2025-08-31', 50), rec('workCert', { from: '2025-09-01', to: '2025-10-01', days: UNKNOWN, issuer: 'union' }, 'c2'), app('a1', { path: 'renewal', category: NA, eventOn: NA, appliedOn: '2025-12-01' })], { today: TODAY });
    expect(find(unsure, 'a1-days').level).toBe('gap');
  });
  it('flags an age outside the range the Code uses', () => {
    expect(find(analyseConstructionWorker([profile({ age: '60' })], { today: TODAY }), 'profile-age').level).toBe('check');
    expect(find(analyseConstructionWorker([profile({ age: '18' })], { today: TODAY }), 'profile-age')).toBeUndefined();
  });
});

describe('renewal dates', () => {
  it('notes a registration valid for more than 60 days', () => {
    expect(renewalFinding(profile({ validUntil: '2027-02-10' }), [], TODAY)).toMatchObject({ level: 'note', calculation: ['Valid until = 2027-02-10', 'Today = 2026-12-11', 'Days left = 61'] });
  });
  it('warns within 60 days and on the last day', () => {
    expect(renewalFinding(profile({ validUntil: '2027-02-09' }), [], TODAY).level).toBe('check');
    expect(renewalFinding(profile({ validUntil: TODAY }), [], TODAY).text).toMatch(/valid for 0 more days/);
  });
  it('flags a passed date and mentions the last renewal recorded', () => {
    const f = renewalFinding(profile({ validUntil: '2026-11-30' }), [app('a1', { path: 'renewal', category: NA, eventOn: NA, appliedOn: '2025-11-20' })], TODAY);
    expect(f.level).toBe('check');
    expect(f.calculation).toContain('Days since it ended = 11');
    expect(f.text).toMatch(/applied for on 2025-11-20/);
  });
  it('treats an unknown or blank date as a gap', () => {
    expect(renewalFinding(profile({ validUntil: { state: 'blank' } }), [], TODAY).level).toBe('gap');
  });
  it('counts whole months of membership', () => {
    expect(monthsBetween('2024-01-15', '2025-01-14')).toBe(11);
    expect(monthsBetween('2024-01-15', '2025-01-15')).toBe(12);
    expect(monthsBetween('2024-01-31', '2024-02-29')).toBe(0);
  });
});

describe('benefit versions and State board variants', () => {
  const v1 = rule('v1', { effectiveFrom: '2023-04-01', effectiveTo: '2025-03-31', amount: '5000' });
  const v2 = rule('v2');
  it('picks the version in force on the day of the application', () => {
    expect(ruleVersionOn([v1, v2], { state: 'state a', path: 'benefit', category: 'education' }, '2025-03-31').live.map((r) => r.id)).toEqual(['v1']);
    expect(ruleVersionOn([v1, v2], { state: 'State A', path: 'benefit', category: 'education' }, '2025-04-01').live.map((r) => r.id)).toEqual(['v2']);
  });
  it('cites the version, its evidence and amount, and checks membership and the time to apply', () => {
    const f = find(analyseConstructionWorker([profile(), v1, v2, app('a1', { eventOn: '2025-06-01', appliedOn: '2025-09-15' })], { today: TODAY }), 'a1-rule');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/"Rule v2" \(N-v2\)/);
    expect(f.calculation).toEqual([
      'Version in force on 2025-09-15: "Rule v2" (N-v2), from 2025-04-01',
      'Evidence the rule asks for: School certificate',
      'Amount printed in the rule: ₹6,000.00',
      'Membership: 2024-01-15 to 2025-09-15 = 20 whole months; the rule asks for 12',
      'Applied 106 days after the event on 2025-06-01; the rule allows 90 days',
    ]);
  });
  it('asks which version applies when two overlap, and gives a gap when none was in force', () => {
    const overlap = rule('v3', { effectiveFrom: '2025-01-01' });
    expect(find(analyseConstructionWorker([profile(), v2, overlap, app('a1')], { today: TODAY }), 'a1-rule').level).toBe('check');
    expect(find(analyseConstructionWorker([profile(), v2, app('a1', { appliedOn: '2025-01-10' })], { today: TODAY }), 'a1-rule').text).toMatch(/None of the versions/);
  });
  it('ignores another State\'s board rule and says so', () => {
    const other = rule('o1', { state: 'State B', effectiveFrom: '2020-01-01' });
    const out = analyseConstructionWorker([profile(), other, app('a1')], { today: TODAY });
    expect(find(out, 'o1-other-state').text).toMatch(/State B board/);
    expect(find(out, 'a1-rule').text).toMatch(/No State A rule/);
  });
  it('flags a membership shorter than the rule asks for, and an unknown registration date as a gap', () => {
    expect(find(analyseConstructionWorker([profile({ registeredOn: '2025-01-01' }), v2, app('a1')], { today: TODAY }), 'a1-rule').text).toMatch(/6 months, fewer than the 12/);
    expect(find(analyseConstructionWorker([profile({ registeredOn: UNKNOWN }), v2, app('a1')], { today: TODAY }), 'a1-rule').level).toBe('gap');
  });
});

describe('incomplete records', () => {
  it('asks for the registration details, the State, citations and check dates', () => {
    const out = analyseConstructionWorker([rule('r1', { citation: { state: 'blank' }, lastChecked: UNKNOWN })], { today: TODAY });
    expect(find(out, 'profile').level).toBe('gap');
    expect(find(out, 'r1-citation').level).toBe('gap');
    expect(find(out, 'r1-fresh').level).toBe('gap');
    expect(find(analyseConstructionWorker([profile({ state: UNKNOWN })], { today: TODAY }), 'profile-state').level).toBe('gap');
  });
  it('flags a stale board rule', () => {
    expect(find(analyseConstructionWorker([profile(), rule('r1', { lastChecked: '2026-06-13' })], { today: TODAY }), 'r1-fresh').text).toMatch(/181 days ago/);
  });
  it('finds gaps between contribution periods and refuses to total unknown amounts', () => {
    const c1 = rec('contribution', { paidOn: '2024-01-15', periodFrom: '2024-01-15', periodTo: '2025-01-14', amount: '120', receipt: 'A' }, 'k1');
    const c2 = rec('contribution', { paidOn: '2025-01-15', periodFrom: '2025-01-15', periodTo: '2026-01-14', amount: UNKNOWN, receipt: 'B' }, 'k2');
    const c3 = rec('contribution', { paidOn: '2026-03-01', periodFrom: '2026-03-01', periodTo: '2027-02-28', amount: '120.50', receipt: 'C' }, 'k3');
    const out = contributionFindings([c3, c1, c2]);
    expect(find(out, 'k2-gap')).toBeUndefined();
    expect(find(out, 'k3-gap').calculation).toEqual(['2026-03-01 - 2026-01-14 - 1 = 45 days']);
    expect(find(out, 'contributions').level).toBe('gap');
  });
  it('points to the appeal route after a rejection, or says none is recorded', () => {
    const rejected = app('a1', { status: 'rejected', reason: 'Late' });
    expect(find(analyseConstructionWorker([profile(), rule('v2'), rejected], { today: TODAY }), 'a1-rejected').level).toBe('gap');
    const appealRule = rule('ap', { path: 'appeal', category: NA, title: 'Board review rule' });
    expect(find(analyseConstructionWorker([profile(), rule('v2'), appealRule, rejected], { today: TODAY }), 'a1-rejected').text).toMatch(/"Board review rule" \(N-ap\)/);
  });
});

describe('invented example and safe export', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check without accusing anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseConstructionWorker(state.records, { today: ws.example.today });
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('makes a packet with the chronology and cited rules but no private notes', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'application' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: TODAY });
    expect(packet).toContain('CHRONOLOGY');
    expect(packet).toContain('Version in force on 2025-09-15: "Example Board education assistance notice (revised)" (EX-BOARD-2/2025), from 2025-04-01');
    expect(packet).toContain('https://indiacode.gov.in/');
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

  it('labels every application field, offers value states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add an application');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'application').fields) {
      expect(host.querySelector(`#rw-application-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-application-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Reason given, as written: what the document shows"]').textContent).toContain('Not applicable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-sec-cess')).not.toBeNull();
  });
});
