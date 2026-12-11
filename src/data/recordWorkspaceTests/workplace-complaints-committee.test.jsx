// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  APPEAL_DAYS,
  CONTACT_STALE_DAYS,
  addMonths,
  analyseCommittee,
  contactFinding,
  routeCommittee,
  timeFinding,
} from '../recordWorkspaces/workplace-complaints-committee.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildPacket, buildRecord, findWorkspace, loadExample, loadState, saveState, storageKey, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}

const TODAY = '2026-12-11';
const contact = (id, over = {}) => rec('contact', { kind: 'lc', area: 'District A', office: 'Local Committee office', where: 'districtSite', checkedOn: '2026-12-01', ...over }, id);
const date = (id, kind, on) => rec('keyDate', { kind, on }, id);
const find = (findings, id) => findings.find((f) => f.id === id);

function memoryStorage() {
  const data = {};
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: vi.fn((k, v) => { data[k] = String(v); }), removeItem: vi.fn((k) => { delete data[k]; }) };
}

describe('definition', () => {
  it('is registered, valid, never saves and offers a quick exit', () => {
    expect(findWorkspace('workplace-complaints-committee')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.persistence).toBe('none');
    expect(ws.quickExit).toBe(true);
    expect(ws.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
  });
  it('never asks what happened, who was involved, or for any contact detail', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => `${f.label} ${f.kind}`.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/longtext|describe|what happened|name of|phone|mobile|e-mail|email|aadhaar/);
    expect(ws.recordTypes.find((t) => t.id === 'keyDate').fields.map((f) => f.id)).toEqual(['kind', 'on']);
  });
});

describe('jurisdiction branching', () => {
  it.each([
    [{ workplace: 'organisation', size: 'tenOrMore', respondent: 'other', icExists: 'yes' }, 'ic', false],
    [{ workplace: 'organisation', size: 'tenOrMore', respondent: 'other', icExists: 'no' }, 'lc', false],
    [{ workplace: 'organisation', size: 'underTen', respondent: 'other', icExists: 'no' }, 'lc', false],
    [{ workplace: 'organisation', size: 'tenOrMore', respondent: 'employer', icExists: 'yes' }, 'lc', false],
    [{ workplace: 'household', size: 'unsure', respondent: 'unsure', icExists: 'unsure' }, 'lc', false],
    [{ workplace: 'informal', size: 'underTen', respondent: 'other', icExists: 'no' }, 'lc', true],
    [{ workplace: 'organisation', size: 'unsure', respondent: 'other', icExists: 'yes' }, null, true],
    [{ workplace: 'organisation', size: 'tenOrMore', respondent: 'other', icExists: 'unsure' }, null, true],
    [{ workplace: 'organisation', size: 'tenOrMore', respondent: 'unsure', icExists: 'yes' }, 'ic', true],
  ])('%o goes to %s (uncertain: %s)', (answers, committee, uncertain) => {
    const r = routeCommittee(answers);
    expect(r.committee).toBe(committee);
    expect(r.uncertain).toBe(uncertain);
    expect(wordingProblem(r.text)).toBeNull();
  });
  it('is uncertain when every answer is "not sure" or nothing is answered', () => {
    expect(routeCommittee(Object.fromEntries(ws.questions.map((q) => [q.id, 'unsure']))).uncertain).toBe(true);
    expect(routeCommittee({}).uncertain).toBe(true);
  });
  it('gives the statutory reasons for the route', () => {
    expect(routeCommittee({ workplace: 'organisation', size: 'underTen', respondent: 'other' }).reasons).toEqual(['Fewer than ten workers']);
    expect(routeCommittee({ workplace: 'organisation', respondent: 'employer' }).text).toMatch(/against the employer themselves/);
  });
});

describe('contact freshness', () => {
  it(`notes a contact checked within ${CONTACT_STALE_DAYS} days and flags an older one`, () => {
    expect(contactFinding(contact('c1', { checkedOn: '2026-09-12' }), TODAY).level).toBe('note');
    const old = contactFinding(contact('c1', { checkedOn: '2026-09-11' }), TODAY);
    expect(old.level).toBe('check');
    expect(old.calculation).toContain('2026-12-11 - 2026-09-11 = 91 days');
  });
  it('treats an unknown date as a gap, a future date and an unofficial source as points to check', () => {
    expect(contactFinding(contact('c1', { checkedOn: { state: 'unknown' } }), TODAY).level).toBe('gap');
    expect(contactFinding(contact('c1', { checkedOn: '2026-12-12' }), TODAY).text).toMatch(/after today/);
    expect(contactFinding(contact('c1', { where: 'word' }), TODAY).text).toMatch(/unofficial place/);
  });
  it('asks for a district contact when only an Internal Committee is recorded', () => {
    expect(find(analyseCommittee([contact('c1', { kind: 'ic' })], { today: TODAY }), 'district-contact').level).toBe('gap');
    expect(find(analyseCommittee([contact('c1', { kind: 'nodal' })], { today: TODAY }), 'district-contact')).toBeUndefined();
    expect(analyseCommittee([], { today: TODAY })).toEqual([]);
  });
  it('refuses a phone number or e-mail typed as a contact', () => {
    const { errors } = buildRecord(ws, 'contact', { fields: { kind: { raw: 'lc' }, office: { raw: 'call 9876543210' } } });
    expect(errors.office).toMatch(/phone number/);
    const { errors: e2 } = buildRecord(ws, 'contact', { fields: { kind: { raw: 'lc' }, office: { raw: 'lc@example.gov.in' } } });
    expect(e2.office).toMatch(/e-mail/);
  });
});

describe('broad time limits', () => {
  it('counts three months from the last incident, and three more if extended, without deciding', () => {
    const f = timeFinding(date('d1', 'lastIncident', '2026-10-20'), TODAY);
    expect(f.level).toBe('note');
    expect(f.calculation.slice(0, 3)).toEqual(['Date entered = 2026-10-20', 'Three calendar months later = 2027-01-20', 'Up to three more months, if extended = 2027-04-20']);
    expect(f.text).toMatch(/Only the committee decides this/);
    expect(timeFinding(date('d1', 'lastIncident', '2026-08-31'), TODAY).level).toBe('check');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
  });
  it(`counts ${APPEAL_DAYS} days for an appeal from the recommendations`, () => {
    const f = timeFinding(date('d1', 'recommendations', '2026-10-01'), TODAY);
    expect(f.calculation).toEqual(['Recommendations dated 2026-10-01', '2026-10-01 + 90 days = 2026-12-30', 'Days left = 19']);
    expect(f.level).toBe('note');
    expect(timeFinding(date('d1', 'recommendations', '2026-09-20'), TODAY).level).toBe('check');
  });
  it('mentions the ninety-day inquiry without counting a deadline from a date the Act does not give', () => {
    const f = timeFinding(date('d1', 'complaintGiven', '2026-11-01'), TODAY);
    expect(f.text).toMatch(/within 90 days/);
    expect(f.calculation).toEqual(['Complaint given on 2026-11-01', 'Days since then = 40']);
  });
  it('flags a date after today and an unknown date', () => {
    expect(timeFinding(date('d1', 'lastIncident', '2026-12-25'), TODAY).level).toBe('check');
    expect(timeFinding(rec('keyDate', { kind: 'lastIncident', on: { state: 'unknown' } }, 'd2'), TODAY).level).toBe('gap');
  });
});

describe('no data is kept', () => {
  const { state, errors } = loadExample(ws);
  it('loads an example that shows a point to check without accusing anyone', () => {
    expect(errors).toEqual([]);
    const out = analyseCommittee(state.records, { today: ws.example.today });
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('never writes to storage and never reads an old copy', () => {
    const store = memoryStorage();
    store.data[storageKey(ws.slug)] = JSON.stringify({ version: 1, slug: ws.slug, nextId: 2, records: state.records });
    expect(saveState(ws, state, store)).toBe(false);
    expect(store.setItem).not.toHaveBeenCalled();
    expect(loadState(ws, store).state.records).toEqual([]);
  });
  it('keeps the packet to contacts and dates', () => {
    const packet = buildPacket(ws, state, { today: TODAY, routeResult: routeCommittee({ workplace: 'household' }) });
    expect(packet).toContain('Local Committee of the district');
    expect(packet).toContain('Contact checked: Local Committee of the district (Example District)');
    expect(packet).toContain('https://indiacode.gov.in/');
  });
});

describe('page: keyboard, screen reader and safe exit', () => {
  let root;
  let host;
  afterEach(() => {
    if (root) act(() => root.unmount());
    if (host) host.remove();
    root = null;
    host = null;
  });
  const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
  const click = (el) => act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));

  it('puts the quick exit first, groups each question, and announces the route', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = memoryStorage();
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons[0].textContent.trim()).toBe('Leave this page quickly');
    expect(buttons[0].getAttribute('type')).toBe('button');
    expect(host.querySelector('section[aria-labelledby="rw-privacy"] input[type=checkbox]')).toBeNull();
    expect(host.textContent).toContain('Nothing you enter here is saved anywhere.');
    const fieldsets = [...host.querySelectorAll('section[aria-labelledby="rw-questions"] fieldset')];
    expect(fieldsets).toHaveLength(ws.questions.length);
    for (const fs of fieldsets) expect(fs.querySelector('legend').textContent.length).toBeGreaterThan(10);
    act(() => host.querySelector('input[name="rw-q-workplace"][value="household"]').click());
    expect(host.querySelector('section[aria-labelledby="rw-questions"] [role="status"]').textContent).toMatch(/Local Committee of the district/);
    click(button('Add an official contact you checked'));
    for (const f of ws.recordTypes[0].fields) expect(host.querySelector(`label[for="rw-contact-${f.id}"]`)).not.toBeNull();
    expect(host.querySelector('select[aria-label="Date you checked it: what the document shows"]')).not.toBeNull();
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('erases everything, then leaves, when the quick exit is used', () => {
    const replace = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, replace } });
    try {
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      const store = memoryStorage();
      act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
      click(button('Try it with an invented example'));
      act(() => host.querySelector('input[name="rw-q-workplace"][value="household"]').click());
      expect(host.textContent).toContain('Internal Committee of the employer (Example office, unit 2)');
      click(button('Leave this page quickly'));
      expect(replace).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain('Add records to see the calculations.');
      expect(host.querySelector('input[name="rw-q-workplace"]:checked')).toBeNull();
      expect(store.setItem).not.toHaveBeenCalled();
      expect(store.removeItem).toHaveBeenCalledWith(storageKey(ws.slug));
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });
});
