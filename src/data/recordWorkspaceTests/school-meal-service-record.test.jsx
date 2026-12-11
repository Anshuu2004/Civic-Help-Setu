// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseSchoolMeals, dayOutcome, holidayDays, menuFor, routeSchoolMeals, servingDays, weekdayOf } from '../recordWorkspaces/school-meal-service-record.js';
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
const period = (over = {}) => rec('period', { schoolLabel: 'School A', from: '2026-11-02', to: '2026-11-14', servingDays: 'monSat', ...over }, 'p1', 'community');
const holiday = (id, from, to = NA) => rec('holiday', { from, to, reason: 'local' }, id, 'school');
const day = (id, date, served, provenance = 'school', over = {}) => rec('day', { date, served, menuFollowed: NA, whatServed: NA, ...over }, id, provenance);

describe('definition', () => {
  it('is registered, valid and never collects children\'s details', () => {
    expect(findWorkspace('school-meal-service-record')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/student|child|caste|health|attendance|roll|aadhaar|admission number/);
  });
  it('keeps nothing on the device', () => {
    expect(ws.persistence).toBe('none');
    const store = { getItem: () => '{"version":1}', setItem: () => { throw new Error('must not save'); }, removeItem: () => {} };
    expect(saveState(ws, loadExample(ws).state, store)).toBe(false);
    expect(loadState(ws, store)).toEqual({ state: { version: 1, slug: ws.slug, nextId: 1, records: [] }, saved: false, notice: '' });
  });
  it('offers the glossary in Hindi as well', () => {
    for (const g of ws.glossary) expect(g.also).toMatch(/[ऀ-ॿ]/);
  });
});

describe('school and State scheme variants', () => {
  it('routes government and aided schools to PM POSHAN', () => {
    expect(routeSchoolMeals({ school: 'govt', scheme: 'lunch', concern: 'missed' })).toMatchObject({ title: 'PM POSHAN, run with the State government', uncertain: false });
    expect(routeSchoolMeals({ school: 'aided', scheme: 'lunch', concern: 'info' }).uncertain).toBe(false);
  });
  it('says a private unaided school is usually outside the scheme', () => {
    expect(routeSchoolMeals({ school: 'private', scheme: 'lunch', concern: 'missed' }).title).toBe('Usually outside PM POSHAN');
  });
  it('adds a State meal note and stays uncertain for other institutions or unsure answers', () => {
    expect(routeSchoolMeals({ school: 'govt', scheme: 'state', concern: 'menu' }).reasons[0]).toMatch(/run their own meal/);
    expect(routeSchoolMeals({ school: 'other', scheme: 'lunch', concern: 'missed' }).uncertain).toBe(true);
    expect(routeSchoolMeals({ school: 'unsure', scheme: 'unsure', concern: 'unsure' }).uncertain).toBe(true);
  });
});

describe('holiday calendars and serving days', () => {
  it('knows the weekday of a date', () => {
    expect(weekdayOf('2026-11-02')).toBe('mon');
    expect(weekdayOf('2028-02-29')).toBe('tue');
    expect(weekdayOf('2027-02-29')).toBeNull();
  });
  it('counts serving days for Monday to Saturday and Monday to Friday', () => {
    expect(servingDays(period(), []).days.length).toBe(12);
    expect(servingDays(period({ servingDays: 'monFri' }), []).days.length).toBe(10);
  });
  it('subtracts holidays once, even when they overlap or fall on a Sunday', () => {
    const hs = [holiday('h1', '2026-11-09', '2026-11-10'), holiday('h2', '2026-11-10', '2026-11-11'), holiday('h3', '2026-11-08')];
    expect(holidayDays(hs).size).toBe(4);
    const s = servingDays(period(), hs);
    expect(s.days.length).toBe(9);
    expect(s.lines).toEqual([
      'Calendar days from 2026-11-02 to 2026-11-14 = 13',
      'Of these on Monday to Saturday = 12',
      'Holidays you entered that fall on those days = 3',
      'Serving days expected = 12 - 3 = 9',
    ]);
  });
  it('counts 29 February in a leap year', () => {
    const p = period({ from: '2028-02-26', to: '2028-03-04' });
    expect(servingDays(p, []).days).toContain('2028-02-29');
    expect(servingDays(p, [holiday('h1', '2028-02-29')]).days.length).toBe(6);
  });
  it('says it cannot count when the serving weekdays are not known', () => {
    const f = find(analyseSchoolMeals([period({ servingDays: { state: 'unknown' } })]), 'p1-days');
    expect(f.level).toBe('gap');
  });
  it('notes a meal reported on a holiday and a report on a non-serving weekday', () => {
    const out = analyseSchoolMeals([period({ servingDays: 'monFri' }), holiday('h1', '2026-11-09'), day('d1', '2026-11-09', 'served'), day('d2', '2026-11-07', 'served')]);
    expect(find(out, 'd1-holiday').text).toMatch(/Holiday lists are sometimes revised/);
    expect(find(out, 'd2-weekday').text).toMatch(/Saturday, outside the serving weekdays/);
  });
});

describe('conflicting and aggregate reports', () => {
  it('keeps school and community reports side by side when they differ', () => {
    const a = day('d1', '2026-11-05', 'served', 'school');
    const b = day('d2', '2026-11-05', 'notServed', 'community');
    expect(dayOutcome([a, b]).outcome).toBe('conflict');
    const f = find(analyseSchoolMeals([period(), a, b]), 'p1-2026-11-05-conflict');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['school-reported: meal served', 'community-observed: no meal served']);
    expect(f.text).toMatch(/neither is treated as settled/);
  });
  it('counts days only, with the calculation', () => {
    const out = analyseSchoolMeals([period(), day('d1', '2026-11-02', 'served'), day('d2', '2026-11-03', 'notServed', 'community'), day('d3', '2026-11-04', 'partial', 'department')]);
    const f = find(out, 'p1-days');
    expect(f.level).toBe('check');
    expect(f.calculation.slice(-5)).toEqual(['Reported as served = 1', 'Reported as not served = 1', 'Reported as partly served = 1', 'Reports that differ = 0', 'No report entered = 9']);
    expect(f.text).toMatch(/counts of days only/);
  });
  it('agreeing reports from two sources count once', () => {
    expect(dayOutcome([day('d1', '2026-11-02', 'served'), day('d2', '2026-11-02', 'served', 'department')]).outcome).toBe('served');
  });
});

describe('menu', () => {
  const m1 = rec('menu', { weekday: 'wed', items: 'Rice, dal, egg', effectiveFrom: '2025-04-01', checkedOn: '2026-11-01' }, 'm1', 'department');
  const m2 = rec('menu', { weekday: 'wed', items: 'Khichdi, egg', effectiveFrom: '2026-07-01', checkedOn: '2026-11-01' }, 'm2', 'department');
  it('uses the menu in force on the day', () => {
    expect(menuFor([m1, m2], '2026-06-24').id).toBe('m1');
    expect(menuFor([m1, m2], '2026-11-04').id).toBe('m2');
    expect(menuFor([m1, m2], '2026-11-05')).toBeNull();
  });
  it('puts the menu next to what was reported when it was not followed', () => {
    const f = find(analyseSchoolMeals([m1, m2, day('d1', '2026-11-04', 'partial', 'community', { menuFollowed: 'partly', whatServed: 'Khichdi only' })], { today: '2026-12-11' }), 'd1-menu');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['Menu in force for Wednesday: Khichdi, egg', 'Reported as served: Khichdi only']);
  });
  it('asks for a fresh look at an old menu and notes a missing one', () => {
    const old = rec('menu', { weekday: 'all', items: 'As published', checkedOn: '2026-01-01' }, 'm3', 'school');
    expect(find(analyseSchoolMeals([old], { today: '2026-12-11' }), 'm3-fresh').level).toBe('check');
    expect(find(analyseSchoolMeals([day('d1', '2026-11-02', 'served')]), 'menu-missing').level).toBe('gap');
  });
});

describe('example and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = analyseSchoolMeals(state.records, { today: ws.example.today });
    expect(find(out, 'r2-days').calculation).toContain('Serving days expected = 12 - 1 = 11');
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${f.calculation.join(' ')}`)).toBeNull();
  });
  it('leaves private notes out of the packet and refuses phone numbers', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'day' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private note' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('community-observed: no meal served');
    expect(packet).not.toContain('my private note');
    const { errors: e } = buildRecord(ws, 'day', { fields: { date: { raw: '2026-11-02' }, whatServed: { raw: 'Call 9876543210' } }, provenance: 'community' });
    expect(e.whatServed).toMatch(/phone number/);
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
  it('labels every day-report field, offers states, announces findings and says nothing is saved', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={null} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a day report');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const type = ws.recordTypes.find((t) => t.id === 'day');
    for (const f of type.fields) {
      expect(host.querySelector(`#rw-day-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-day-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Meal: what the document shows"]').textContent).toContain('Not known');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.textContent).toContain('Nothing you enter here is saved anywhere');
    expect(host.querySelector('section[aria-labelledby="rw-privacy"] input[type="checkbox"]')).toBeNull();
    expect(host.textContent).toContain('मध्याह्न भोजन');
  });
});
