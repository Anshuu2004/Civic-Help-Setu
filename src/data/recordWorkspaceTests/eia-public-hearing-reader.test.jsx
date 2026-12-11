// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, { analyseEia, datedItem, docFor } from '../recordWorkspaces/eia-public-hearing-reader.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildChronology, buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id, provenance = 'portal') {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields, provenance });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}
const NA = { state: 'na' };
const find = (out, id) => out.find((f) => f.id === id);
const run = (records, today = '2026-11-12') => analyseEia(records, { today });
const doc = (id, over = {}) => rec('document', { kind: 'notice', title: 'Public hearing notice', versionLabel: 'Notice v1', issuedOn: '2026-10-01', publishedBy: 'spcb', scanned: 'no', totalPages: '2', checkedOn: NA, ...over }, id);
const ex = (id, over = {}) => rec('extract', { docLabel: 'Notice v1', item: 'location', page: '1', words: 'Example village', dateValue: NA, speaker: 'authority', confidence: 'exact', reviewed: 'yes', ...over }, id);

describe('definition', () => {
  it('is registered and valid', () => {
    expect(findWorkspace('eia-public-hearing-reader')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
  });
  it('never offers a generated summary: the only summary option is the person\'s own, marked as such', () => {
    const conf = ws.recordTypes.find((t) => t.id === 'extract').fields.find((f) => f.id === 'confidence');
    expect(conf.options.map((o) => o.id)).toEqual(['exact', 'typed', 'summary']);
    expect(conf.options[2].label).toMatch(/Your own summary, not the original words/);
  });
});

describe('page-level citations', () => {
  it('matches an extract to its document by title or version label', () => {
    const d = doc('d1');
    expect(docFor(ex('x', { docLabel: 'public hearing  notice' }), [d])).toBe(d);
    expect(docFor(ex('x', { docLabel: 'Notice v2' }), [d])).toBeNull();
    expect(find(run([d, ex('x1', { docLabel: 'Notice v2' })]), 'x1-doc').level).toBe('gap');
  });
  it('asks for a page number when it is missing or unreadable', () => {
    expect(find(run([doc('d1'), ex('x1', { page: { state: 'unknown' } })]), 'x1-page').level).toBe('gap');
    expect(find(run([doc('d1'), ex('x1', { page: { state: 'unreadable' } })]), 'x1-page').text).toMatch(/page number is unreadable/);
  });
  it('flags a page after the last page of the document', () => {
    const f = find(run([doc('d1'), ex('x1', { page: '3' })]), 'x1-page');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['Page cited 3 > 2 pages']);
  });
  it('lists the notice items not yet extracted with a page', () => {
    expect(find(run([doc('d1'), ex('x1')]), 'd1-items').text).toBe('Not yet extracted with a page from the public hearing notice "Public hearing notice": project, hearing date, hearing venue, how and where to send comments.');
  });
});

describe('scanned documents and extraction confidence', () => {
  const eia = doc('d2', { kind: 'draftEia', title: 'Draft EIA', versionLabel: 'Draft EIA', publishedBy: 'consultant', scanned: 'yes', totalPages: '320' });
  it('notes text typed from a scan until a second person checks it', () => {
    expect(find(run([eia, ex('x1', { docLabel: 'Draft EIA', page: '145', item: 'impact', speaker: 'consultant', confidence: 'typed', reviewed: 'no' })]), 'x1-typed').level).toBe('note');
    expect(find(run([eia, ex('x1', { docLabel: 'Draft EIA', page: '145', item: 'impact', speaker: 'consultant', confidence: 'typed', reviewed: 'yes' })]), 'x1-typed')).toBeUndefined();
  });
  it('says the original page decides over a person\'s own summary', () => {
    expect(find(run([eia, ex('x1', { docLabel: 'Draft EIA', page: '212', confidence: 'summary', speaker: 'consultant' })]), 'x1-summary').text).toMatch(/The original page decides/);
  });
  it('keeps applicant claims, consultant findings and authority decisions apart', () => {
    const f = find(run([eia, ex('x1', { docLabel: 'Draft EIA', page: '212' })]), 'x1-speaker');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/published by the consultant/);
    const counts = find(run([eia, ex('x1', { docLabel: 'Draft EIA', page: '2', speaker: 'applicant' }), ex('x2', { docLabel: 'Draft EIA', page: '3', speaker: 'consultant' })]), 'speakers');
    expect(counts.calculation).toEqual(['Applicant\'s claim: 1', 'Consultant\'s finding: 1']);
  });
});

describe('amended notices and dates', () => {
  const v1 = doc('d1');
  const corr = doc('d2', { kind: 'corrigendum', title: 'Corrigendum', versionLabel: 'Corrigendum 1', issuedOn: '2026-10-20', totalPages: '1' });
  const h1 = ex('h1', { item: 'hearingDate', dateValue: '2026-11-05' });
  const h2 = ex('h2', { docLabel: 'Corrigendum 1', item: 'hearingDate', dateValue: '2026-11-20' });
  it('uses the hearing date in the latest issued document and shows the history', () => {
    expect(datedItem([h2, h1], [v1, corr], 'hearingDate').current.x.id).toBe('h2');
    const out = run([v1, corr, h1, h2]);
    expect(find(out, 'hearingDate-changed').calculation).toEqual([
      '2026-11-05 in public hearing notice "Public hearing notice" issued 2026-10-01, page 1',
      '2026-11-20 in corrigendum or addendum "Corrigendum" issued 2026-10-20, page 1',
    ]);
    expect(find(out, 'hearingDate-when').calculation).toEqual(['2026-11-20 - 2026-11-12 = 8 days', 'Days from the document issued 2026-10-20 to the hearing = 31']);
    expect(find(out, 'corrigenda').level).toBe('note');
  });
  it('does not pick a date when the issue dates cannot tell which is latest', () => {
    const same = doc('d2', { kind: 'corrigendum', title: 'Corrigendum', versionLabel: 'Corrigendum 1', issuedOn: '2026-10-01' });
    expect(find(run([v1, same, h1, h2]), 'hearingDate-conflict').level).toBe('gap');
    const undated = doc('d2', { kind: 'corrigendum', title: 'Corrigendum', versionLabel: 'Corrigendum 1', issuedOn: { state: 'unknown' } });
    expect(find(run([v1, undated, h1, h2]), 'hearingDate-conflict').level).toBe('gap');
  });
  it('counts down to the comment deadline and warns in the last days', () => {
    const dl = (d) => ex('c1', { item: 'deadline', dateValue: d, page: '2' });
    expect(find(run([doc('d1', { totalPages: '3' }), dl('2026-11-14')]), 'deadline-when').level).toBe('check');
    expect(find(run([doc('d1', { totalPages: '3' }), dl('2026-11-20')]), 'deadline-when').level).toBe('note');
    expect(find(run([doc('d1', { totalPages: '3' }), dl('2026-11-11')]), 'deadline-when').text).toMatch(/has passed/);
  });
  it('lists document versions in date order in the chronology', () => {
    const { dated } = buildChronology(ws, [corr, v1, doc('d3', { kind: 'draftEia', title: 'Draft EIA', versionLabel: 'Draft EIA', issuedOn: '2026-09-15' })]);
    expect(dated.map((e) => e.date)).toEqual(['2026-09-15', '2026-10-01', '2026-10-20']);
  });
});

describe('example and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads and shows points to check in neutral words', () => {
    expect(errors).toEqual([]);
    const out = run(state.records, ws.example.today);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('keeps private notes out of the packet and the original words in it', () => {
    const withNote = { ...state, records: state.records.map((r) => (r.type === 'question' ? { ...r, values: { ...r.values, note: { state: 'value', value: 'my private plan' } } } : r)) };
    const packet = buildPacket(ws, withNote, { today: '2026-11-12' });
    expect(packet).toContain('The hearing is rescheduled to 20.11.2026.');
    expect(packet).not.toContain('my private plan');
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
  it('labels every extract field, offers states, announces findings and shows the worksheet', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today="2026-11-12" /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add an extract with page citation');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'extract').fields) {
      expect(host.querySelector(`#rw-extract-${f.id}`)).not.toBeNull();
      expect(host.querySelector(`label[for="rw-extract-${f.id}"]`)).not.toBeNull();
    }
    expect(host.querySelector('select[aria-label="Page number: what the document shows"]').textContent).toContain('Unreadable');
    expect(host.querySelector('section[aria-labelledby="rw-findings"] [aria-live="polite"]')).not.toBeNull();
    expect(host.querySelector('#rw-sec-worksheet').textContent).toBe('Question-preparation worksheet');
    expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toContain('Official sources');
  });
});
