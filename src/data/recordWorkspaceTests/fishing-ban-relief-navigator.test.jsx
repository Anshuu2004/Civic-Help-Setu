// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseFishingBan, banDays, NOT_PERMITTED, overlap, resolveNotifications, routeFishingBan } from '../recordWorkspaces/fishing-ban-relief-navigator.js';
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
const find = (out, id) => out.find((f) => f.id === id);
const run = (records, today = '2026-05-01') => analyseFishingBan(records, { today });
const note = (id, over = {}) => rec('notification', { level: 'state', ref: id.toUpperCase(), issuedOn: '2026-03-05', zone: 'East coast', waters: 'territorial', from: '2026-04-15', to: '2026-06-14', supersedes: NA, coversMechanised: 'yes', coversMotorised: 'yes', coversTraditional: 'no', checkedOn: '2026-04-28', ...over }, id, 'gazette');
const boat = (over = {}) => rec('vessel', { label: 'Boat 1', type: 'motorised', zone: 'East coast', ...over }, 'v1', 'own');
const withoutPhrase = (t) => t.split(NOT_PERMITTED).join(' ');

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('fishing-ban-relief-navigator')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('never asks for registration, identity, bank or phone numbers', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/registration number|aadhaar|bank|account|phone|ifsc/);
  });
  it('routes territorial and outer waters and stays uncertain when unsure', () => {
    expect(routeFishingBan({ coast: 'east', waters: 'territorial', vessel: 'motorised' }).title).toBe('State or Union Territory notification');
    expect(routeFishingBan({ coast: 'west', waters: 'beyond', vessel: 'mechanised' }).text).toMatch(/Department of Fisheries, Government of India/);
    expect(routeFishingBan({ coast: 'east', waters: 'both', vessel: 'traditional' }).uncertain).toBe(false);
    expect(routeFishingBan({ coast: 'unsure', waters: 'unsure', vessel: 'unsure' }).uncertain).toBe(true);
    expect(routeFishingBan({ coast: 'east', waters: 'territorial', vessel: 'unsure' }).reasons.join(' ')).toMatch(/never says that fishing is permitted/);
  });
});

describe('ban days and leap years', () => {
  it('counts both the first and last day', () => {
    expect(banDays(note('a'))).toEqual({ days: 61, line: '2026-06-14 - 2026-04-15 + 1 = 61 days (both days counted)' });
  });
  it('counts 29 February in a leap year', () => {
    expect(banDays(note('a', { from: '2028-02-15', to: '2028-03-15' })).days).toBe(30);
    expect(banDays(note('a', { from: '2027-02-15', to: '2027-03-15' })).days).toBe(29);
  });
  it('refuses an end before the start', () => {
    expect(banDays(note('a', { to: '2026-04-01' }))).toBeNull();
    expect(find(run([note('a', { to: '2026-04-01' })]), 'a-today').level).toBe('gap');
  });
  it('places today before, during and after the ban without saying fishing is permitted', () => {
    expect(find(run([note('a')], '2026-04-10'), 'a-today').level).toBe('check');
    expect(find(run([note('a')], '2026-04-01'), 'a-today').level).toBe('note');
    expect(find(run([note('a')], '2026-06-14'), 'a-today').calculation).toContain('Day 61 of 61 on 2026-06-14');
    const after = find(run([note('a')], '2026-06-15'), 'a-today');
    expect(after.text).toContain(NOT_PERMITTED);
  });
});

describe('revised ban dates and source conflicts', () => {
  it('uses only the newer notification when it says it replaces the older one', () => {
    const old = note('st1', { from: '2026-04-12', to: '2026-06-11' });
    const rev = note('st2', { issuedOn: '2026-04-05', supersedes: 'ST1' });
    const { current, replaced } = resolveNotifications([old, rev]);
    expect(current.map((n) => n.id)).toEqual(['st2']);
    expect(replaced.get('st1').id).toBe('st2');
    const out = run([old, rev]);
    expect(find(out, 'st1-replaced').calculation).toEqual(['Earlier: 2026-04-12 to 2026-06-11', 'Newer: 2026-04-15 to 2026-06-14']);
    expect(find(out, 'st1-today')).toBeUndefined();
  });
  it('shows a conflict when two notifications for one zone and year differ and neither replaces the other', () => {
    const f = find(run([note('a'), note('b', { from: '2026-04-20', to: '2026-06-18', issuedOn: '2026-04-01' })]), 'a-b-conflict');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['A (issued 2026-03-05): 2026-04-15 to 2026-06-14', 'B (issued 2026-04-01): 2026-04-20 to 2026-06-18']);
  });
  it('does not call notifications for different years a conflict', () => {
    expect(find(run([note('a'), note('b', { from: '2027-04-15', to: '2027-06-14' })]), 'a-b-conflict')).toBeUndefined();
  });
});

describe('overlapping zones', () => {
  it('works out the overlap of two ranges', () => {
    expect(overlap(note('a'), note('b', { from: '2026-06-01', to: '2026-07-31' }))).toEqual({ from: '2026-06-01', to: '2026-06-14', days: 14 });
    expect(overlap(note('a'), note('b', { from: '2026-06-15', to: '2026-07-31' }))).toBeNull();
  });
  it('explains that central and State notifications each apply in their own waters', () => {
    const cen = note('c', { level: 'central', waters: 'beyond', from: '2026-04-12', to: '2026-06-11' });
    const f = find(run([cen, note('s')]), 'c-s-overlap');
    expect(f.text).toMatch(/Each applies in its own waters/);
    expect(f.calculation).toEqual(['2026-06-11 - 2026-04-15 + 1 = 58 days in both']);
  });
  it('asks which zone applies when two State zones overlap', () => {
    expect(find(run([note('a'), note('b', { zone: 'Northern districts' })]), 'a-b-overlap').text).toMatch(/Check which zone your fishing area falls in/);
  });
});

describe('vessel categories', () => {
  it('notes a vessel type the notification lists', () => {
    expect(find(run([note('a'), boat()]), 'v1-a-vessel').level).toBe('note');
  });
  it('treats an unclear category as a gap and never as permission', () => {
    const f = find(run([note('a', { coversMotorised: 'unclear' }), boat()]), 'v1-a-vessel');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/treat the ban as possibly applying/);
    expect(f.text).toContain(NOT_PERMITTED);
  });
  it('adds the reminder when a type is not listed', () => {
    expect(find(run([note('a'), boat({ type: 'traditional' })]), 'v1-a-vessel').text).toContain(NOT_PERMITTED);
  });
  it('asks for the type, and for a notification for the vessel\'s zone', () => {
    expect(find(run([note('a'), boat({ type: { state: 'unknown' } })]), 'v1-a-vessel').level).toBe('gap');
    expect(find(run([note('a'), boat({ zone: 'West coast' })]), 'v1-none').level).toBe('gap');
  });
});

describe('relief and freshness', () => {
  const relief = (over = {}) => rec('relief', { scheme: 'Example relief', operational: 'yes', amount: '5,000', applyFrom: '2026-04-21', applyTo: '2026-05-20', checkedOn: '2026-04-21', ...over }, 'rl', 'office');
  it('checks the amount received against the circular', () => {
    const claim = rec('claim', { scheme: 'example  relief', appliedOn: '2026-04-25', receivedOn: '2026-05-10', amountReceived: '4,000' }, 'cl', 'own');
    expect(find(run([relief(), claim]), 'cl-amount').calculation).toEqual(['Received ₹4,000.00 - stated ₹5,000.00 = -₹1,000.00']);
  });
  it('says when it is unclear whether a scheme is open, and counts the last days', () => {
    expect(find(run([relief({ operational: 'unclear' })]), 'rl-open').level).toBe('gap');
    expect(find(run([relief()], '2026-05-19'), 'rl-window').level).toBe('check');
  });
  it(`asks to look again after ${30} days only while a ban or window is still relevant`, () => {
    const f = find(run([note('a', { checkedOn: '2026-03-31' })]), 'a-fresh');
    expect(f.calculation).toEqual(['2026-05-01 - 2026-03-31 = 31 days (re-check after 30)']);
    expect(find(run([note('a', { checkedOn: '2026-04-01' })]), 'a-fresh')).toBeUndefined();
    expect(find(run([note('a', { checkedOn: '2026-03-31' })], '2026-07-01'), 'a-fresh')).toBeUndefined();
  });
});

describe('example and privacy', () => {
  const { state, errors } = loadExample(ws);
  it('loads, shows points to check and never says fishing is permitted', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    expect(out.some((f) => f.level === 'gap')).toBe(true);
    for (const f of out) {
      expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
      expect(withoutPhrase(f.text)).not.toMatch(/permitted|allowed|you (can|may) (fish|go)/i);
    }
  });
  it('leaves private notes out of the packet', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'claim' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private note' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-05-01' });
    expect(packet).toContain('2026-06-14 - 2026-04-15 + 1 = 61 days (both days counted)');
    expect(packet).not.toContain('my private note');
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
  it('labels every notification field, offers states, announces findings and shows the weather note', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-05-01" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a ban notification');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-notification-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-notification-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Ban until (last day): what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.textContent).toContain('For weather warnings and sea conditions');
  });
});
