// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  CENTRAL_PROVISIONS,
  STALE_AFTER_DAYS,
  analyseGigWorker,
  applicationFindings,
  conflictFindings,
  freshnessFinding,
  routeGigWorker,
  ruleStatusOn,
  stageCoverage,
} from '../recordWorkspaces/gig-platform-worker-benefits.js';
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
const rule = (id, over = {}) => rec('rule', {
  title: `Rule ${id}`, level: 'state', stateName: 'State A', stage: 'registration', status: 'inForce', effectiveFrom: '2026-01-01',
  effectiveTo: NA, citation: `Notification ${id}`, whereRead: 'gazette', lastChecked: '2026-12-01', benefitNote: NA, ...over,
}, id);
const step = (id, over = {}) => rec('step', { stage: 'benefit', on: '2026-06-01', underRule: UNKNOWN, reference: NA, outcome: 'pending', reason: NA, ...over }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

describe('definition', () => {
  it('is registered, valid and uses neutral wording', () => {
    expect(findWorkspace('gig-platform-worker-benefits')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('never asks for Aadhaar, bank details or platform credentials', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/aadhaar|bank|account|ifsc|password|login|otp|phone|mobile/);
    expect(ws.checklists.find((c) => c.id === 'keepAtHome').note).toMatch(/never needs their numbers/);
  });
  it('gives worker terms in Hindi as well', () => {
    expect(ws.glossary.filter((g) => g.also).length).toBeGreaterThanOrEqual(8);
    expect(ws.glossary.find((g) => g.term === 'Platform worker').also).toBe('प्लेटफ़ॉर्म कामगार');
  });
});

describe('effective dates', () => {
  it.each([
    [{ effectiveFrom: '2026-12-11' }, 'inForce'],
    [{ effectiveFrom: '2026-12-12' }, 'notYet'],
    [{ effectiveTo: '2026-12-11' }, 'inForce'],
    [{ effectiveTo: '2026-12-10' }, 'ended'],
    [{ status: 'notified', effectiveFrom: '2027-04-01' }, 'notYet'],
    [{ status: 'draft' }, 'notOperational'],
    [{ status: 'announced' }, 'notOperational'],
    [{ status: 'withdrawn' }, 'ended'],
    [{ effectiveFrom: UNKNOWN }, 'unknown'],
    [{ status: UNKNOWN }, 'unknown'],
  ])('%o is %s on 2026-12-11', (over, expected) => {
    expect(ruleStatusOn(rule('x', over), TODAY)).toBe(expected);
  });
  it('flags a rule that ends before it starts', () => {
    expect(find(analyseGigWorker([rule('r1', { effectiveFrom: '2026-05-01', effectiveTo: '2026-04-01' })], { today: TODAY }), 'r1-dates').level).toBe('check');
  });
  it('checks your step against the rule in force on the day of the step', () => {
    const r = rule('r1', { stage: 'benefit', effectiveFrom: '2026-07-01' });
    const f = find(applicationFindings([step('s1', { underRule: 'rule r1' })], [r], TODAY), 's1-rule');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/not yet in force/);
    expect(applicationFindings([step('s1', { underRule: 'Rule r1', on: '2026-07-01' })], [r], TODAY).find((x) => x.id === 's1-rule')).toBeUndefined();
    expect(find(applicationFindings([step('s1', { underRule: 'Missing rule' })], [r], TODAY), 's1-rule').level).toBe('gap');
  });
});

describe('when nothing operational can be verified', () => {
  it('gives a gap for every stage when no rule is recorded, and shows the built-in central provisions', () => {
    const out = analyseGigWorker([], { today: TODAY });
    for (const s of ['registration', 'contribution', 'benefit', 'appeal']) expect(find(out, `stage-${s}`).level).toBe('gap');
    expect(find(out, 'stage-benefit').text).toMatch(/no notified benefit scheme/);
    expect(find(out, 'stage-benefit').calculation[0]).toMatch(/section 114.*in force from 2025-11-21/);
    expect(CENTRAL_PROVISIONS.every((p) => p.enabling.length > 20)).toBe(true);
  });
  it('does not count a draft, an announcement or an unofficial source as operational', () => {
    const rules = [rule('r1', { stage: 'benefit', status: 'draft' }), rule('r2', { stage: 'benefit', whereRead: 'unofficial' }), rule('r3', { stage: 'benefit', status: 'announced' })];
    expect(stageCoverage(rules, TODAY).find((c) => c.stage === 'benefit').live).toEqual([]);
    expect(find(analyseGigWorker(rules, { today: TODAY }), 'stage-benefit').text).toMatch(/only proposed, or come from an unofficial place/);
  });
  it('notes a stage once an official rule in force is recorded', () => {
    const f = find(analyseGigWorker([rule('r1', { stage: 'appeal' })], { today: TODAY }), 'stage-appeal');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/is for the department or board to decide/);
  });
});

describe('conflicting notifications', () => {
  it('flags two rules for the same stage and State in force at once', () => {
    const out = conflictFindings([rule('r1'), rule('r2', { effectiveFrom: '2026-06-01', stateName: ' state a ' })], TODAY);
    expect(out).toHaveLength(1);
    expect(out[0].text).toMatch(/both in force on 2026-12-11/);
    expect(out[0].calculation).toEqual(['Rule r1: in force from 2026-01-01, no end date entered', 'Rule r2: in force from 2026-06-01, no end date entered']);
  });
  it('does not flag a replaced rule, another State, central against State, or another stage', () => {
    expect(conflictFindings([rule('r1', { effectiveTo: '2026-05-31' }), rule('r2', { effectiveFrom: '2026-06-01' })], TODAY)).toEqual([]);
    expect(conflictFindings([rule('r1'), rule('r2', { stateName: 'State B' })], TODAY)).toEqual([]);
    expect(conflictFindings([rule('r1'), rule('r2', { level: 'central', stateName: NA })], TODAY)).toEqual([]);
    expect(conflictFindings([rule('r1'), rule('r2', { stage: 'benefit' })], TODAY)).toEqual([]);
  });
});

describe('stale and unofficial links', () => {
  it(`asks for a fresh check after ${STALE_AFTER_DAYS} days`, () => {
    expect(freshnessFinding(rule('r1', { lastChecked: '2026-06-14' }), TODAY)).toBeNull();
    const f = freshnessFinding(rule('r1', { lastChecked: '2026-06-13' }), TODAY);
    expect(f.level).toBe('check');
    expect(f.calculation[0]).toBe('2026-12-11 - 2026-06-13 = 181 days');
  });
  it('treats an unknown check date as a gap and an unofficial source as a point to check', () => {
    expect(freshnessFinding(rule('r1', { lastChecked: UNKNOWN }), TODAY).level).toBe('gap');
    expect(freshnessFinding(rule('r1', { whereRead: 'unofficial' }), TODAY).text).toMatch(/unofficial place/);
  });
  it('asks for a citation and a State name', () => {
    const out = analyseGigWorker([rule('r1', { citation: { state: 'blank' }, stateName: UNKNOWN })], { today: TODAY });
    expect(find(out, 'r1-citation').level).toBe('gap');
    expect(find(out, 'r1-state').level).toBe('gap');
  });
});

describe('worker category', () => {
  it('is uncertain when every answer is "not sure" or nothing is answered', () => {
    expect(routeGigWorker({ arrangement: 'unsure', calledAs: 'unsure' }).uncertain).toBe(true);
    expect(routeGigWorker({}).uncertain).toBe(true);
  });
  it('separates platform, gig, employee and unorganised descriptions', () => {
    expect(routeGigWorker({ arrangement: 'app', calledAs: 'partner' })).toMatchObject({ title: 'Platform worker may fit', uncertain: false });
    expect(routeGigWorker({ arrangement: 'gigOther', calledAs: 'none' })).toMatchObject({ title: 'Gig worker may fit', uncertain: false });
    expect(routeGigWorker({ arrangement: 'employee', calledAs: 'employee' })).toMatchObject({ title: 'Employee routes may apply instead', uncertain: false });
    expect(routeGigWorker({ arrangement: 'selfEmployed', calledAs: 'none' }).title).toBe('Unorganised worker may fit');
  });
  it('flags the ambiguous case of app work under an employee agreement', () => {
    const r = routeGigWorker({ arrangement: 'app', calledAs: 'employee' });
    expect(r.uncertain).toBe(true);
    expect(r.title).toBe('Two descriptions may apply');
    expect(routeGigWorker({ arrangement: 'employee', calledAs: 'partner' }).uncertain).toBe(true);
  });
});

describe('your steps', () => {
  it('points to the appeal route after a rejection, and notes an appeal recorded after it', () => {
    expect(find(applicationFindings([step('s1', { outcome: 'rejected', reason: { state: 'blank' } })], [], TODAY), 's1-rejected').text).toMatch(/no written reason is recorded/);
    const out = applicationFindings([step('s1', { outcome: 'rejected' }), step('s2', { stage: 'appeal', on: '2026-06-20' })], [], TODAY);
    expect(find(out, 's1-rejected').level).toBe('note');
  });
  it('counts how long an application has been pending', () => {
    expect(find(applicationFindings([step('s1')], [], TODAY), 's1-pending').calculation).toEqual(['2026-12-11 - 2026-06-01 = 193 days']);
    expect(find(applicationFindings([step('s1', { on: '2026-11-20' })], [], TODAY), 's1-pending')).toBeUndefined();
  });
});

describe('invented example and privacy-safe packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check and gaps without accusing anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseGigWorker(state.records, { today: ws.example.today });
    expect(find(out, 'conflict-r1-r2').level).toBe('check');
    expect(find(out, 'stage-benefit').level).toBe('gap');
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('leaves private notes out of the packet and refuses identifiers in typed text', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'step' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: TODAY, routeResult: routeGigWorker({ arrangement: 'app', calledAs: 'partner' }) });
    expect(packet).toContain('WHERE THIS MAY GO');
    expect(packet).toContain('Platform worker may fit');
    expect(packet).toContain('https://eshram.gov.in/');
    expect(packet).not.toContain('my private worry');
    const { errors: errs } = buildRecord(ws, 'step', { fields: { stage: { raw: 'benefit' }, reason: { raw: 'call me on 9876543210' } } });
    expect(errs.reason).toMatch(/phone number/);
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

  it('labels every rule field, groups the questions and announces the route and findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    expect(host.querySelectorAll('input[type="radio"][name="rw-q-arrangement"]')).toHaveLength(5);
    const appRadio = host.querySelector('input[name="rw-q-arrangement"][value="app"]');
    act(() => appRadio.click());
    expect(host.querySelector('#rw-questions').parentElement.querySelector('[role="status"][aria-live="polite"]').textContent).toMatch(/Platform worker may fit/);
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a rule or scheme');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-rule-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-rule-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Takes effect from: what the document shows"]').textContent).toContain('Left blank in the document');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
  });
});
