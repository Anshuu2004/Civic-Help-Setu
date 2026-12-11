// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseRte, routeRte, scheduleVersions, stageOf, NEAR_DAYS } from '../recordWorkspaces/rte-admission-lottery-status.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, loadState, saveState, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id, provenance) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields, provenance });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}
const NA = { state: 'na' };
const find = (out, id) => out.find((f) => f.id === id);
const run = (records, today = '2026-05-20') => analyseRte(records, { today });
const sched = (id, over = {}) => rec('schedule', { state: 'Example State', year: '2026-27', stage: 'application', round: NA, opensOn: '2026-02-01', closesOn: '2026-02-20', issuedOn: '2026-01-25', ...over }, id, 'portal');
const app = (id, label, over = {}) => rec('application', { label, state: 'Example State', year: '2026-27', submittedOn: '2026-02-10', ...over }, id, 'own');
const status = (id, appLabel, s, seenOn, provenance = 'portal') => rec('status', { app: appLabel, seenOn, status: s, round: NA, waitlistNo: NA, school: NA }, id, provenance);

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('rte-admission-lottery-status')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('never asks for a child\'s name, address, birth date or documents', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/child.s name|name of the child|address|date of birth|aadhaar|caste certificate|income certificate|document number|phone/);
  });
  it('keeps nothing on the device', () => {
    expect(ws.persistence).toBe('none');
    const store = { getItem: () => '{}', setItem: () => { throw new Error('must not save'); }, removeItem: () => {} };
    expect(saveState(ws, loadExample(ws).state, store)).toBe(false);
    expect(loadState(ws, store).saved).toBe(false);
  });
});

describe('lottery-stage branching', () => {
  it('describes each stage without predicting selection', () => {
    expect(routeRte({ stage: 'applied', portal: 'yes' }).text).toMatch(/cannot say whether a child will be selected/);
    expect(routeRte({ stage: 'waitlisted', portal: 'yes' }).text).toMatch(/not a seat/);
    expect(routeRte({ stage: 'refused', portal: 'no' }).title).toBe('A problem at the school');
    expect(routeRte({ stage: 'unsure', portal: 'unsure' }).uncertain).toBe(true);
    expect(routeRte({ stage: 'selected', portal: 'unsure' }).uncertain).toBe(true);
    expect(routeRte({ stage: 'selected', portal: 'yes' }).uncertain).toBe(false);
  });
  it('maps every status to one stage', () => {
    expect(stageOf(status('s', 'A', 'waitlisted', '2026-03-15'))).toBe('lottery');
    expect(stageOf(status('s', 'A', 'docsQuery', '2026-03-15'))).toBe('verification');
  });
  it('asks for the allotment letter when verification comes without an allotment', () => {
    const f = find(run([app('a1', 'A'), status('s1', 'A', 'selected', '2026-03-15'), status('s2', 'A', 'docsVerified', '2026-03-22', 'school')]), 'a1-order');
    expect(f.level).toBe('check');
  });
  it('notes an allotment after "not selected" as a later round', () => {
    const out = run([app('a1', 'A'), status('s1', 'A', 'notSelected', '2026-03-15'), status('s2', 'A', 'allotted', '2026-04-10')]);
    expect(find(out, 'a1-later').level).toBe('note');
    expect(find(out, 'a1-status').text).toMatch(/School allotted .*not a prediction/);
  });
  it('points to the appeal window after a refusal, or says none is entered', () => {
    const appeal = sched('ap', { stage: 'appeal', opensOn: '2026-05-01', closesOn: '2026-05-25' });
    const open = find(run([app('a1', 'A'), status('s1', 'A', 'allotted', '2026-04-10'), status('s2', 'A', 'refused', '2026-04-15', 'school'), appeal]), 'a1-appeal');
    expect(open).toMatchObject({ level: 'check', calculation: ['2026-05-25 - 2026-05-20 = 5 days'] });
    expect(find(run([app('a1', 'A'), status('s1', 'A', 'notSelected', '2026-03-15')]), 'a1-appeal').level).toBe('gap');
  });
});

describe('published data and what you were told', () => {
  it('shows a published status and a different note at the same stage side by side', () => {
    const f = find(run([app('a1', 'A'), status('s1', 'A', 'waitlisted', '2026-03-15'), status('s2', 'A', 'selected', '2026-03-16', 'office')]), 's1-s2-differ');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['2026-03-15: Waitlisted (published on the official portal or list)', '2026-03-16: Selected in the lottery (told or written by the education office)']);
  });
  it(`compares only statuses within ${NEAR_DAYS} days that involve the portal`, () => {
    expect(find(run([app('a1', 'A'), status('s1', 'A', 'waitlisted', '2026-03-15'), status('s2', 'A', 'selected', '2026-03-23', 'office')]), 's1-s2-differ')).toBeUndefined();
    expect(find(run([app('a1', 'A'), status('s1', 'A', 'waitlisted', '2026-03-15', 'school'), status('s2', 'A', 'selected', '2026-03-16', 'own')]), 's1-s2-differ')).toBeUndefined();
  });
  it('lists statuses that match no application', () => {
    expect(find(run([app('a1', 'A'), status('s1', 'Z', 'selected', '2026-03-15')]), 'status-orphans').level).toBe('gap');
  });
});

describe('revised schedules and State versions', () => {
  const v1 = sched('v1');
  const v2 = sched('v2', { issuedOn: '2026-02-18', closesOn: '2026-02-28', version: 'revised' });
  it('uses the latest schedule and shows both', () => {
    expect(scheduleVersions([v2, v1], v1).current.id).toBe('v2');
    const f = find(run([v1, v2]), 'v2-revised');
    expect(f.calculation).toEqual(['Earlier (issued 2026-01-25): 2026-02-01 to 2026-02-20', 'Latest (issued 2026-02-18): 2026-02-01 to 2026-02-28']);
  });
  it('does not guess without issue dates', () => {
    expect(find(run([sched('v1', { issuedOn: { state: 'unknown' } }), v2]), 'v2-revised').level).toBe('gap');
  });
  it('counts the days left with the closing date open, and warns at the end', () => {
    expect(find(run([v1, v2], '2026-02-20'), 'v2-window')).toMatchObject({ level: 'note', calculation: ['2026-02-28 - 2026-02-20 = 8 days'] });
    expect(find(run([v1, v2], '2026-02-28'), 'v2-window').text).toMatch(/Today is the last published date/);
    expect(find(run([v1, v2], '2026-03-01'), 'v2-window').text).toMatch(/closed on 2026-02-28/);
  });
  it('keeps rounds apart and flags schedules from two States for one year', () => {
    const r2 = sched('r2', { stage: 'lottery', round: '2', issuedOn: '2026-03-30' });
    const r1 = sched('r1', { stage: 'lottery', round: '1' });
    expect(scheduleVersions([r1, r2], r1).list.length).toBe(1);
    expect(find(run([v1, sched('o1', { state: 'Other State' })]), 'states-2026-27').level).toBe('check');
  });
});

describe('duplicate applications', () => {
  it('flags two applications for the same State and year', () => {
    const f = find(run([app('a1', 'A'), app('a2', 'B')]), 'a1-duplicate');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/If they are for the same child/);
  });
  it('does not flag applications for different years', () => {
    expect(find(run([app('a1', 'A'), app('a2', 'B', { year: '2027-28' })]), 'a1-duplicate')).toBeUndefined();
  });
});

describe('example and minor privacy', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('leaves the application number out of the packet', () => {
    const packet = buildPacket(ws, state, { today: '2026-05-20' });
    expect(packet).toContain('Application A');
    expect(packet).not.toContain('EX-APP-1001');
  });
  it('refuses Aadhaar and phone numbers in typed text', () => {
    const { errors: e1 } = buildRecord(ws, 'correction', { fields: { app: { raw: 'A' }, to: { raw: 'Helpdesk 2345 6789 0124' } }, provenance: 'own' });
    expect(e1.to).toMatch(/Aadhaar/);
    const { errors: e2 } = buildRecord(ws, 'correction', { fields: { app: { raw: 'A' }, to: { raw: 'Call 9123456780' } }, provenance: 'own' });
    expect(e2.to).toMatch(/phone number/);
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
  it('labels every status field, offers states, announces findings and says nothing is saved', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={null} today="2026-05-20" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a status seen');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'status').fields) {
      expect(host.querySelector(`#rw-status-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-status-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Waitlist position as published: what the document shows"]').textContent).toContain('Left blank');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.textContent).toContain('Nothing you enter here is saved anywhere');
  });
});
