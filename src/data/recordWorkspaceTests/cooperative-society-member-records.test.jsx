// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { addMonths, analyseCooperative, bylawInForce, noticeDays, routeCooperative, FRESH_DAYS } from '../recordWorkspaces/cooperative-society-member-records.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, loadState, saveState, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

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
const find = (out, id) => out.find((f) => f.id === id);
const run = (records, today = '2026-12-11') => analyseCooperative(records, { today });

const original = (over = {}) => rec('bylaw', { version: 'Original bylaws', adoptedOn: '2001-06-15', registeredOn: NA, noticeDays: '14', noticeCount: 'clear', agmMonths: '6', checkedOn: NA, ...over }, over.id || 'b1');
const reg = (id, over = {}) => rec('registration', { registeredUnder: 'stateAct', category: 'housing', registrar: 'Assistant Registrar, Old office', from: '2001-06-15', change: 'registered', checkedOn: NA, ...over }, id);
const notice = (id, issuedOn, meetingOn, kind = 'agm') => rec('notice', { kind, issuedOn, meetingOn, checkedOn: NA }, id);

describe('definition', () => {
  it('is registered, valid and neutral', () => {
    expect(findWorkspace('cooperative-society-member-records')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.length).toBeGreaterThanOrEqual(3);
  });
  it('never asks for a member list, contact details or identity numbers', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/member name|names of members|phone|e-mail|aadhaar|pan\b|account number|address/);
  });
});

describe('society type routing', () => {
  it('sends a multi-State society to the Central Registrar', () => {
    const r = routeCooperative({ area: 'many', category: 'housing', concern: 'inspect' });
    expect(r.title).toBe('Central Registrar of Cooperative Societies');
    expect(r.uncertain).toBe(false);
  });
  it('sends a one-State society to the State Registrar and adds the category note', () => {
    const r = routeCooperative({ area: 'one', category: 'credit', concern: 'complaint' });
    expect(r.title).toMatch(/State/);
    expect(r.reasons.join(' ')).toMatch(/Reserve Bank of India/);
    expect(r.reasons.join(' ')).toMatch(/arbitration or tribunal/);
  });
  it('stays uncertain when any answer is unsure or missing', () => {
    expect(routeCooperative({ area: 'unsure', category: 'unsure', concern: 'unsure' }).uncertain).toBe(true);
    expect(routeCooperative({ area: 'one', category: 'dairy' }).uncertain).toBe(true);
    expect(routeCooperative({}).uncertain).toBe(true);
  });
});

describe('dates and notice days', () => {
  it('adds months and keeps month ends, including leap years', () => {
    expect(addMonths('2025-03-31', 6)).toBe('2025-09-30');
    expect(addMonths('2023-08-31', 6)).toBe('2024-02-29');
    expect(addMonths('2022-08-31', 6)).toBe('2023-02-28');
    expect(addMonths('2025-02-30', 1)).toBeNull();
  });
  it('counts plain and clear days', () => {
    expect(noticeDays('2025-09-14', '2025-09-28')).toEqual({ plain: 14, clear: 13 });
    expect(noticeDays('2025-09-13', '2025-09-28')).toEqual({ plain: 15, clear: 14 });
  });
  it('meets a 14 clear day notice exactly at the boundary and not one day later', () => {
    const ok = find(run([original(), notice('n1', '2025-09-13', '2025-09-28')]), 'n1-notice');
    expect(ok.level).toBe('note');
    expect(ok.calculation).toContain('Clear days (neither the notice day nor the meeting day counted) = 14');
    const short = find(run([original(), notice('n1', '2025-09-14', '2025-09-28')]), 'n1-notice');
    expect(short.level).toBe('check');
    expect(short.text).toMatch(/13 days counted as the bylaws say/);
  });
  it('says it depends on the counting when the bylaws do not say how', () => {
    const f = find(run([original({ noticeCount: UNKNOWN }), notice('n1', '2025-09-14', '2025-09-28')]), 'n1-notice');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/clear days/);
  });
  it('only counts the days of an election programme, without comparing them to the bylaws', () => {
    const f = find(run([original(), notice('e1', '2025-10-01', '2025-10-05', 'election')]), 'e1-notice');
    expect(f.level).toBe('note');
    expect(f.text).toMatch(/election rules or election authority/);
  });
});

describe('amended bylaws', () => {
  const amended = (over = {}) => rec('bylaw', { version: 'Amendment 2024', adoptedOn: '2024-09-29', registeredOn: '2025-01-20', noticeDays: '7', noticeCount: 'clear', agmMonths: '6', checkedOn: NA, ...over }, 'b2');
  it('uses a registered amendment only from its registration date', () => {
    expect(bylawInForce([original(), amended()], '2025-01-19').id).toBe('b1');
    expect(bylawInForce([original(), amended()], '2025-01-20').id).toBe('b2');
    const f = find(run([original(), amended(), notice('n1', '2025-09-18', '2025-09-28')]), 'n1-notice');
    expect(f.level).toBe('note');
    expect(f.calculation.join(' ')).toMatch(/Amendment 2024" ask for 7 days/);
  });
  it('keeps the earlier version while the amendment has no registration date', () => {
    const out = run([original(), amended({ registeredOn: UNKNOWN }), notice('n1', '2025-09-18', '2025-09-28')]);
    expect(find(out, 'b2-unregistered').level).toBe('check');
    expect(find(out, 'n1-notice').level).toBe('check');
    expect(find(out, 'n1-notice').calculation.join(' ')).toMatch(/Original bylaws" ask for 14/);
  });
  it('flags a registration date before the adoption date', () => {
    expect(find(run([amended({ registeredOn: '2024-09-01' })]), 'b2-order').level).toBe('check');
  });
});

describe('AGM timing', () => {
  const st = rec('statement', { yearEnd: '2025-03-31', auditDate: '2025-08-10', placedOn: NA, checkedOn: NA }, 's1');
  it('compares the first AGM after the year end with the months in the bylaws', () => {
    expect(find(run([original(), st, notice('n1', '2025-09-01', '2025-09-30')]), 's1-agm').level).toBe('note');
    const late = find(run([original(), st, notice('n1', '2025-09-20', '2025-10-01')]), 's1-agm');
    expect(late.level).toBe('check');
    expect(late.calculation).toEqual(['2025-03-31 + 6 months = 2025-09-30', 'AGM in your records after the year end: 2025-10-01', '2025-10-01 - 2025-09-30 = 1 days']);
  });
  it('treats a missing AGM notice as a gap in the papers, not proof', () => {
    const f = find(run([original(), st]), 's1-agm');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/not proof that no meeting was held/);
    expect(find(run([original(), st], '2025-06-01'), 's1-agm').level).toBe('note');
  });
});

describe('jurisdiction changes', () => {
  it('notes a change of Registrar office and counts documents on each side', () => {
    const out = run([reg('r1'), reg('r2', { registrar: 'Deputy Registrar, New office', from: '2024-04-01', change: 'transfer' }), notice('n1', '2023-09-01', '2023-09-20'), notice('n2', '2025-09-01', '2025-09-20')]);
    const f = find(out, 'r2-change');
    expect(f.level).toBe('note');
    expect(f.calculation).toEqual(['Documents you entered dated before 2024-04-01: 1', 'Documents dated on or after 2024-04-01: 1']);
  });
  it('asks which office holds earlier records when the Act changes', () => {
    const f = find(run([reg('r1'), reg('r2', { registeredUnder: 'multiState', from: '2024-04-01', change: 'conversion' })]), 'r2-change');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/Multi-State Co-operative Societies Act, 2002/);
  });
  it('flags documents dated before the first registration', () => {
    expect(find(run([reg('r1'), notice('n1', '1999-01-01', '1999-01-20')]), 'registration-before').level).toBe('check');
    expect(find(run([]), 'registration-missing').level).toBe('gap');
  });
});

describe('missing online records and source freshness', () => {
  const search = (lookedFor) => rec('search', { lookedFor, where: 'the department website', on: '2026-10-01', found: 'notFound' }, 'q1');
  it('keeps "not found online" apart from "not prepared"', () => {
    const f = find(run([search('accounts')]), 'q1-search');
    expect(f.level).toBe('gap');
    expect(f.text).toMatch(/not proof that the society did not prepare, file or publish it/);
  });
  it('notes when a copy is held from another source', () => {
    const st = rec('statement', { yearEnd: '2025-03-31', checkedOn: NA }, 's1');
    expect(find(run([search('accounts'), st]), 'q1-search').level).toBe('note');
  });
  it(`asks for a fresh look after ${FRESH_DAYS} days, and not before`, () => {
    const at = (checkedOn) => run([reg('r1', { checkedOn })]).find((f) => f.id === 'r1-fresh');
    expect(at('2026-06-14')).toBeUndefined();
    const old = at('2026-06-13');
    expect(old.level).toBe('check');
    expect(old.calculation).toEqual([`2026-12-11 - 2026-06-13 = 181 days (re-check after ${FRESH_DAYS})`]);
    expect(at('2026-12-12').text).toMatch(/after today/);
  });
});

describe('example, privacy and storage', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    expect(out.some((f) => f.level === 'gap')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('leaves private notes out of the packet', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'request' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private worry about the treasurer' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-12-11' });
    expect(packet).toContain('CHRONOLOGY');
    expect(packet).toContain('Clear days (neither the notice day nor the meeting day counted) = 11');
    expect(packet).not.toContain('my private worry');
  });
  it('refuses phone numbers and e-mail addresses typed into a field', () => {
    const { errors: e1 } = buildRecord(ws, 'request', { fields: { kind: { raw: 'inspect' }, to: { raw: 'Secretary 9876543210' } } });
    expect(e1.to).toMatch(/phone number/);
    const { errors: e2 } = buildRecord(ws, 'request', { fields: { kind: { raw: 'inspect' }, to: { raw: 'secretary@example.org' } } });
    expect(e2.to).toMatch(/e-mail/);
  });
  it('saves to this device only when asked', () => {
    const mem = new Map();
    const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    expect(ws.persistence).toBe('device');
    expect(saveState(ws, state, store)).toBe(true);
    expect(loadState(ws, store).state.records.length).toBe(state.records.length);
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
  it('labels every registration field, offers states and announces findings', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-12-11" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a registration record');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes[0].fields) {
      expect(host.querySelector(`#rw-registration-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-registration-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Registered under: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelectorAll('input[name="rw-q-area"]').length).toBe(3);
  });
});
