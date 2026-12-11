// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseExamGrievance, expectedFee, noticesFor, routeExamGrievance, sameSession, windowPosition } from '../recordWorkspaces/university-exam-result-grievance.js';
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
const S = 'B.Sc. Semester 5, November 2026';
const find = (out, id) => out.find((f) => f.id === id);
const notice = (id, over = {}) => rec('notice', { session: S, route: 'reval', issuedOn: '2026-12-01', opensOn: '2026-12-01', lastDate: '2026-12-08', lateLastDate: NA, feePerPaper: '500', lateFee: NA, replyDays: '30', ...over }, id);
const result = (over = {}) => rec('result', { session: S, publishedOn: '2026-11-28', paper: 'PHY-501', maxMarks: '100', marksOriginal: '38', marksRevised: NA, ...over }, 'res');
const app = (id, over = {}) => rec('application', { route: 'reval', session: S, submittedOn: '2026-12-08', papers: '2', feePaid: '1000', ...over }, id);
const run = (records, today = '2026-12-11') => analyseExamGrievance(records, { today });

describe('definition', () => {
  it('is registered, valid and never asks for identity numbers', () => {
    expect(findWorkspace('university-exam-result-grievance')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/roll number|enrolment|enrollment|registration number|aadhaar|password|date of birth/);
  });
  it('never predicts marks anywhere in its route text', () => {
    for (const concern of ['total', 'see', 'marking', 'unsure']) {
      const r = routeExamGrievance({ concern, window: 'open', kind: 'state' });
      expect(`${r.title} ${r.text} ${r.reasons.join(' ')}`).not.toMatch(/will (increase|go up|change)|likely to|expected marks/i);
      expect(r.reasons).toContain('No route can say what the revised marks will be. This workspace never predicts them.');
    }
  });
});

describe('university rule variants', () => {
  it('explains each route differently', () => {
    expect(routeExamGrievance({ concern: 'total', window: 'open', kind: 'central' }).title).toBe('Scrutiny or re-totalling');
    expect(routeExamGrievance({ concern: 'see', window: 'open', kind: 'central' }).text).toMatch(/before a revaluation/);
    expect(routeExamGrievance({ concern: 'marking', window: 'open', kind: 'central' }).text).toMatch(/whether they can go down/);
  });
  it('adds the escalation route for the kind of university', () => {
    expect(routeExamGrievance({ concern: 'total', window: 'open', kind: 'central' }).reasons.join(' ')).toMatch(/CPGRAMS/);
    expect(routeExamGrievance({ concern: 'total', window: 'open', kind: 'state' }).reasons.join(' ')).toMatch(/State higher education department/);
  });
  it('is uncertain when any answer is unsure', () => {
    expect(routeExamGrievance({ concern: 'unsure', window: 'unsure', kind: 'unsure' }).uncertain).toBe(true);
    expect(routeExamGrievance({ concern: 'see', window: 'open', kind: 'unsure' }).uncertain).toBe(true);
    expect(routeExamGrievance({ concern: 'see', window: 'open', kind: 'other' }).uncertain).toBe(false);
  });
  it('keeps notices for different routes apart', () => {
    const out = run([notice('n1'), notice('n2', { route: 'scrutiny', feePerPaper: '200' }), app('a1')]);
    expect(find(out, 'a1-fee').calculation[0]).toBe('2 papers x ₹500.00 = ₹1,000.00');
  });
});

describe('deadline boundaries', () => {
  const n = notice('n1', { lateLastDate: '2026-12-10', lateFee: '100' });
  it('places days before, on and after the window', () => {
    expect(windowPosition(n, '2026-11-30')).toBe('early');
    expect(windowPosition(n, '2026-12-01')).toBe('onTime');
    expect(windowPosition(n, '2026-12-08')).toBe('onTime');
    expect(windowPosition(n, '2026-12-09')).toBe('late');
    expect(windowPosition(n, '2026-12-10')).toBe('late');
    expect(windowPosition(n, '2026-12-11')).toBe('after');
    expect(windowPosition(notice('n2'), '2026-12-09')).toBe('after');
  });
  it('accepts an application on the last date and mentions a closing time', () => {
    const f = find(run([n, result(), app('a1')]), 'a1-date');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/on the last date itself/);
    expect(f.calculation).toContain('2026-12-08 - 2026-12-08 = 0 days');
  });
  it('adds the late fee in the late period and flags a short payment', () => {
    expect(expectedFee(n, 2, true)).toEqual({ paise: 110000, lines: ['2 papers x ₹500.00 = ₹1,000.00', 'Late fee = ₹100.00', 'Total = ₹1,100.00'] });
    const f = find(run([n, result(), app('a1', { submittedOn: '2026-12-09' })]), 'a1-fee');
    expect(f.level).toBe('check');
    expect(f.calculation.slice(-2)).toEqual(['Paid = ₹1,000.00', 'Difference = -₹100.00']);
  });
  it('flags an application after the window', () => {
    expect(find(run([notice('n1'), result(), app('a1', { submittedOn: '2026-12-09' })]), 'a1-date').level).toBe('check');
  });
  it('counts the days left for an open notice and warns on the last days', () => {
    expect(find(run([notice('n1', { lastDate: '2026-12-20' })]), 'n1-window')).toMatchObject({ level: 'note', calculation: ['2026-12-20 - 2026-12-11 = 9 days'] });
    expect(find(run([notice('n1', { lastDate: '2026-12-11' })]), 'n1-window').text).toMatch(/Today is the last date/);
    expect(find(run([notice('n1', { lastDate: '2026-12-12' })]), 'n1-window').level).toBe('check');
  });
});

describe('amended notices', () => {
  const ext = notice('n2', { issuedOn: '2026-12-07', lastDate: '2026-12-12', version: 'extended' });
  it('uses the latest notice by issue date', () => {
    expect(noticesFor([ext, notice('n1')], 'reval', S).current.id).toBe('n2');
    const out = run([notice('n1'), ext, result(), app('a1', { submittedOn: '2026-12-10' })]);
    expect(find(out, 'a1-date').level).toBe('note');
    expect(find(out, 'n2-versions').calculation).toEqual([
      'Earlier notice issued 2026-12-01: last date 2026-12-08, fee per paper ₹500.00',
      'Latest notice issued 2026-12-07: last date 2026-12-12, fee per paper ₹500.00',
    ]);
  });
  it('will not guess which notice is newer without issue dates', () => {
    const f = find(run([notice('n1', { issuedOn: { state: 'unknown' } }), ext]), 'n2-versions');
    expect(f.level).toBe('gap');
  });
});

describe('result-session matching and responses', () => {
  it('matches session names that differ only in case, spaces and punctuation', () => {
    expect(sameSession('B.Sc. Semester 5, November 2026', 'b sc  semester 5 november 2026')).toBe(true);
    expect(sameSession('BSc Sem 5 Nov 2026', S)).toBe(false);
    expect(sameSession('', '')).toBe(false);
  });
  it('asks for the exact session when nothing matches', () => {
    const out = run([notice('n1'), result(), app('a1', { session: 'BSc Sem 5 Nov 2026' })]);
    expect(find(out, 'a1-session').level).toBe('gap');
    expect(find(out, 'a1-notice').level).toBe('gap');
  });
  it('flags an application dated before the result', () => {
    expect(find(run([notice('n1'), result({ publishedOn: '2026-12-05' }), app('a1', { submittedOn: '2026-12-02' })]), 'a1-before').level).toBe('check');
  });
  it('compares waiting time with the days the notice mentions', () => {
    expect(find(run([notice('n1'), result(), app('a1')], '2027-01-07'), 'a1-reply').level).toBe('note');
    const late = find(run([notice('n1'), result(), app('a1')], '2027-01-08'), 'a1-reply');
    expect(late.level).toBe('check');
    expect(late.calculation).toEqual(['2027-01-08 - 2026-12-08 = 31 days', 'The notice mentions 30 days']);
    const resp = rec('response', { route: 'reval', session: S, receivedOn: '2026-12-30', outcome: 'noChange' }, 'x1');
    expect(find(run([notice('n1'), result(), app('a1'), resp], '2027-01-08'), 'a1-reply').calculation).toEqual(['2026-12-30 - 2026-12-08 = 22 days']);
  });
  it('shows a published mark change as arithmetic only', () => {
    expect(find(run([result({ marksRevised: '44' })]), 'res-marks')).toMatchObject({ level: 'note', calculation: ['Revised 44 - original 38 = 6'] });
    expect(find(run([result({ marksRevised: '104' })]), 'res-marks').level).toBe('check');
  });
});

describe('example and privacy', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    expect(out.some((f) => f.level === 'gap')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('leaves private notes out of the packet and keeps storage opt-in', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'application' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('2 papers x ₹500.00 = ₹1,000.00');
    expect(packet).not.toContain('my private worry');
    expect(ws.persistence).toBe('device');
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
  it('labels every notice field, offers states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a university notice');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-notice-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-notice-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Fee per paper: what the document shows"]').textContent).toContain('Not applicable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-sec-routes')).not.toBeNull();
  });
});
