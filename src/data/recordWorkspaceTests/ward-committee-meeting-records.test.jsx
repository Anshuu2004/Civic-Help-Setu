// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseWardCommittee, latestVersions, meetings, routeWardCommittee, wardOn } from '../recordWorkspaces/ward-committee-meeting-records.js';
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
const W = 'Ward 12 Example Nagar';
const find = (out, id) => out.find((f) => f.id === id);
const run = (records, today = '2026-12-11') => analyseWardCommittee(records, { today });
const ward = (id, over = {}) => rec('ward', { wardName: W, validFrom: '2026-01-01', validTo: NA, meetingsPerYear: NA, noticeDays: '7', checkedOn: NA, ...over }, id, 'official');
const doc = (id, kind, meetingOn, issuedOn, over = {}, provenance = 'official') => rec('document', { kind, ward: W, meetingOn, issuedOn, version: 'original', attendanceTotal: NA, membersTotal: NA, checkedOn: NA, ...over }, id, provenance);
const resolution = (id, over = {}, provenance = 'official') => rec('resolution', { number: 'R-7', meetingOn: '2026-08-10', subject: 'Streetlights', forwardedTo: 'Electrical department', forwardedOn: '2026-08-25', response: 'none', responseOn: NA, ...over }, id, provenance);

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('ward-committee-meeting-records')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('never asks for residents\' personal details', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/resident.s name|names of|phone|e-mail|house number|aadhaar|voter id/);
  });
  it('routes the body and stays uncertain when unsure', () => {
    expect(routeWardCommittee({ body: 'areaSabha', stateLaw: 'yes', aim: 'track' }).text).toMatch(/only where a State.s municipal law/);
    expect(routeWardCommittee({ body: 'wardCommittee', stateLaw: 'no', aim: 'submit' }).reasons.join(' ')).toMatch(/India Code/);
    expect(routeWardCommittee({ body: 'wardCommittee', stateLaw: 'yes', aim: 'track' }).uncertain).toBe(false);
    expect(routeWardCommittee({ body: 'unsure', stateLaw: 'unsure', aim: 'unsure' }).uncertain).toBe(true);
  });
});

describe('ward boundary changes', () => {
  const old = ward('w1', { validFrom: '2015-01-01', validTo: '2025-12-31' });
  const now = ward('w2');
  it('finds the ward record in force on a day', () => {
    expect(wardOn([old, now], W, '2025-12-31').id).toBe('w1');
    expect(wardOn([old, now], 'ward 12  example-nagar', '2026-01-01').id).toBe('w2');
    expect(wardOn([old], W, '2026-01-01')).toBeNull();
  });
  it('notes the redrawing and flags a document outside every period', () => {
    const out = run([old, now, doc('d1', 'notice', '2014-06-01', '2014-05-20')]);
    expect(find(out, 'w2-boundary').calculation).toEqual(['2015-01-01 to 2025-12-31', '2026-01-01 to now']);
    expect(find(out, 'd1-outside').level).toBe('check');
  });
  it('uses the notice days of the ward record in force at the meeting', () => {
    const f = find(run([old, ward('w2', { noticeDays: '10' }), doc('n1', 'notice', '2025-12-20', '2025-12-12')]), 'n1-notice');
    expect(f.level).toBe('note');
    expect(f.calculation).toEqual(['2025-12-20 - 2025-12-12 = 8 days', 'Notice the rules you entered mention = 7 days']);
  });
});

describe('meeting document amendments', () => {
  it('uses the latest version and keeps all of them', () => {
    const m1 = doc('m1', 'minutes', '2026-08-10', '2026-08-20');
    const m2 = doc('m2', 'minutes', '2026-08-10', '2026-09-02', { version: 'amended' });
    expect(latestVersions([m2, m1]).minutes.latest.id).toBe('m2');
    const f = find(run([ward('w1'), m1, m2]), 'm2-amended');
    expect(f.calculation).toEqual(['2026-08-20: original (official record)', '2026-09-02: amended (official record)']);
  });
  it('will not pick a latest version when one has no issue date', () => {
    const f = find(run([ward('w1'), doc('m1', 'minutes', '2026-08-10', { state: 'unknown' }), doc('m2', 'minutes', '2026-08-10', '2026-09-02')]), 'm1-amended');
    expect(f.level).toBe('gap');
  });
  it('notes a corrigendum and groups documents by ward and meeting date', () => {
    const c = doc('c1', 'corrigendum', '2026-08-10', '2026-08-08');
    expect(meetings([c, doc('n1', 'notice', '2026-08-10', '2026-08-01'), doc('n2', 'notice', '2026-09-10', '2026-09-01')]).length).toBe(2);
    expect(find(run([ward('w1'), c]), 'c1-corrigendum').level).toBe('note');
  });
});

describe('missing records and attendance', () => {
  it('treats missing minutes as a gap in your records, only after the meeting day', () => {
    const f = find(run([ward('w1'), doc('n1', 'notice', '2026-11-10', '2026-11-01')]), 'n1-nominutes');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/not that they were not written/);
    expect(find(run([ward('w1'), doc('n1', 'notice', '2026-12-20', '2026-12-10')]), 'n1-nominutes')).toBeUndefined();
  });
  it('keeps community minutes apart from official ones', () => {
    expect(find(run([ward('w1'), doc('m1', 'minutes', '2026-08-10', '2026-08-12', {}, 'community')]), 'm1-unofficial').level).toBe('note');
  });
  it('shows attendance as published and flags a total above the members', () => {
    expect(find(run([ward('w1'), doc('m1', 'minutes', '2026-08-10', '2026-08-12', { attendanceTotal: '9', membersTotal: '15' })]), 'm1-attendance').calculation).toEqual(['9 / 15 = 60%']);
    expect(find(run([ward('w1'), doc('m1', 'minutes', '2026-08-10', '2026-08-12', { attendanceTotal: '16', membersTotal: '15' })]), 'm1-attendance').level).toBe('check');
  });
  it('counts meetings in the last year against the rules entered', () => {
    const out = run([ward('w1', { meetingsPerYear: '4' }), doc('a', 'notice', '2025-12-12', '2025-12-01'), doc('b', 'notice', '2026-05-10', '2026-05-01'), doc('c', 'notice', '2025-12-11', '2025-12-01')]);
    const f = find(out, 'w1-frequency');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['Meetings with a document dated 2025-12-12 to 2026-12-11: 2']);
  });
});

describe('resolution status', () => {
  it('says when forwarding is not recorded', () => {
    expect(find(run([resolution('r1', { forwardedOn: { state: 'unknown' } })]), 'r1-status').level).toBe('gap');
  });
  it('counts days since forwarding while no response is recorded', () => {
    expect(find(run([resolution('r1')]), 'r1-status').calculation).toEqual(['Passed on 2026-08-10, forwarded on 2026-08-25: 15 days', '2026-12-11 - 2026-08-25 = 108 days since forwarding']);
  });
  it('never reads a reported action as work done', () => {
    const f = find(run([resolution('r1', { response: 'actionReported', responseOn: '2026-10-01' })]), 'r1-status');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/not the same as work done on the ground/);
    expect(f.text).not.toMatch(/completed|implemented|done\./i);
  });
  it('marks a resolution taken from a community note', () => {
    expect(find(run([resolution('r1', {}, 'community')]), 'r1-status').text).toMatch(/^This entry comes from a community or personal note/);
  });
});

describe('example, privacy and freshness', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    expect(out.some((f) => f.level === 'gap')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('flags online records not looked at for more than 180 days', () => {
    expect(find(run(state.records, ws.example.today), 'r2-fresh').calculation).toEqual(['2026-12-11 - 2026-03-01 = 285 days (re-check after 180)']);
  });
  it('leaves private notes out of the packet and refuses phone numbers', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'submission' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private note' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('Ward 12 Example Nagar');
    expect(packet).not.toContain('my private note');
    const { errors: e } = buildRecord(ws, 'communityNote', { fields: { observed: { raw: 'Call 9876501234 for details' } }, provenance: 'community' });
    expect(e.observed).toMatch(/phone number/);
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
  it('labels every document field, offers states, announces findings and shows the template', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a meeting document');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'document').fields) {
      expect(host.querySelector(`#rw-document-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-document-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Meeting date: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-sec-template')).not.toBeNull();
    expect(host.querySelector('#rw-evidence-input')).not.toBeNull();
  });
});
