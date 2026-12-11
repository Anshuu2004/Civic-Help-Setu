// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RecordWorkspacePage, { RecordWorkspace, RecordWorkspaceIndex } from './RecordWorkspacePage.jsx';
import { NOT_ADVICE, storageKey } from '../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// An invented workspace, so the page tests do not depend on any one definition.
function fixture(overrides = {}) {
  return {
    slug: 'page-fixture',
    issue: 1,
    title: 'Page fixture workspace',
    summary: 'An invented workspace used only by the page tests.',
    jurisdiction: 'Nowhere. Invented test data.',
    reviewNote: 'Invented test data that nobody should rely on.',
    intro: ['Enter invented entries.'],
    persistence: 'device',
    evidence: true,
    provenance: [{ id: 'own', label: 'Own note' }, { id: 'official', label: 'Official record' }],
    sources: [
      { id: 'a', label: 'Source A portal', url: 'https://example.gov.in/', checkedOn: '2026-12-01', covers: 'Covers the invented steps.' },
      { id: 'b', label: 'Source B portal', url: 'https://example.nic.in/', checkedOn: '2026-12-05', covers: 'Covers the invented forms.' },
    ],
    steps: [{ title: 'Ask the office', what: 'Ask for a written reply.', who: 'Office', sources: ['a'] }],
    checklists: [{ id: 'docs', title: 'Papers', items: ['Receipt', 'Letter'] }],
    glossary: [{ term: 'Ledger', meaning: 'A list of amounts.' }],
    questions: [{ id: 'q1', text: 'Did the office reply?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }, { id: 'unsure', label: 'Not sure' }] }],
    route: (a) => (a.q1 === 'yes' ? { title: 'Read the reply', text: 'Compare it with your entries.', uncertain: false } : { title: 'Start with the office', text: 'Ask for a written reply first.', uncertain: a.q1 !== 'no' }),
    recordTypes: [{
      id: 'entry',
      label: 'Entry',
      plural: 'entries',
      compare: true,
      dates: [{ field: 'on', label: 'Dated' }],
      summary: (r) => `Entry ${r.values.title.value}`,
      fields: [
        { id: 'title', label: 'Title', kind: 'text', required: true },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'amount', label: 'Amount', kind: 'money', states: ['unknown', 'na'] },
        { id: 'secret', label: 'Private note', kind: 'longtext', private: true },
      ],
    }],
    analyse: (records, { val }) => records.map((r) => ({ id: `${r.id}-a`, level: val(r, 'amount') === null ? 'gap' : 'note', text: `Amount for ${val(r, 'title')} is ${val(r, 'amount') === null ? 'not known' : 'entered'}.`, calculation: val(r, 'amount') === null ? [] : [`${val(r, 'amount') / 100} rupees`] })),
    example: { title: 'two invented entries', records: [
      { type: 'entry', provenance: 'official', values: { title: 'First', on: '2026-01-05', amount: '100', secret: 'only mine' } },
      { type: 'entry', provenance: 'own', values: { title: 'Second', on: { state: 'unknown' }, amount: { state: 'unknown' } } },
    ] },
    ...overrides,
  };
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
}

let root;
let host;
function mount(node) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
}
afterEach(() => {
  if (root) act(() => root.unmount());
  if (host) host.remove();
  root = null;
  host = null;
});
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const setValue = (el, value) => act(() => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const status = () => host.querySelector('section[aria-labelledby="rw-privacy"] [role=status]').textContent;

describe('RecordWorkspaceIndex', () => {
  it('lists workspaces with one h1 and the not-advice line', () => {
    const html = renderToStaticMarkup(<MemoryRouter><RecordWorkspaceIndex workspaces={[fixture()]} /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('href="/learn/workspaces/page-fixture"');
    expect(html).toContain(NOT_ADVICE.replace(/'/g, '&#x27;'));
  });
  it('says so when a slug is not known', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/learn/workspaces/no-such-workspace']}>
        <Routes><Route path="/learn/workspaces/:slug" element={<RecordWorkspacePage />} /></Routes>
      </MemoryRouter>,
    );
    expect(html).toContain('Workspace not found');
  });
});

describe('RecordWorkspace first screen', () => {
  const html = renderToStaticMarkup(<MemoryRouter><RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" /></MemoryRouter>);
  it('shows the disclaimer, review note, sources and last-checked date', () => {
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain(NOT_ADVICE.replace(/'/g, '&#x27;'));
    expect(html).toContain('Invented test data that nobody should rely on.');
    expect(html).toContain('Last checked: 2026-12-05.');
    expect(html).toContain('href="https://example.gov.in/"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
  it('keeps saving off by default and offers erase and an invented example', () => {
    expect(html).toMatch(/<input type="checkbox"\/> Keep my entries/);
    expect(html).toContain('Erase everything on this page');
    expect(html).toContain('Try it with an invented example');
  });
  it('labels the photo input and every live region', () => {
    expect(html).toContain('<label for="rw-evidence-input"');
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect((html.match(/aria-live="polite"/g) || []).length).toBeGreaterThanOrEqual(3);
  });
});

describe('RecordWorkspace interaction', () => {
  it('adds a record from the keyboard-reachable form, with labelled fields and state selects', () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    click(button('Add an entry'));
    const title = host.querySelector('#rw-entry-title');
    expect(host.querySelector('label[for="rw-entry-title"]').textContent).toBe('Title');
    expect(host.querySelector('select[aria-label="Date: what the document shows"]')).not.toBeNull();
    setValue(title, 'Rent');
    setValue(host.querySelector('#rw-entry-amount'), '1,250.50');
    click(button('Add entry'));
    expect(host.textContent).toContain('Entry Rent');
    expect(host.textContent).toContain('₹1,250.50');
    expect(host.textContent).toContain('Entry added.');
    expect(host.textContent).toContain('Amount for Rent is entered.');
  });

  it('keeps the form, announces the problem and moves focus to the first invalid field', () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    click(button('Add an entry'));
    setValue(host.querySelector('#rw-entry-amount'), 'abc');
    click(button('Add entry'));
    const alert = host.querySelector('[role=alert]');
    expect(alert.textContent).toMatch(/2 entries need attention\. Nothing was saved\./);
    expect(document.activeElement).toBe(host.querySelector('#rw-entry-title'));
    expect(host.querySelector('#rw-entry-title').getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#rw-entry-amount').getAttribute('aria-describedby')).toBe('rw-entry-amount-error');
  });

  it('refuses identity numbers typed into a text field', () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    click(button('Add an entry'));
    setValue(host.querySelector('#rw-entry-title'), 'PAN ABCPE1234F');
    click(button('Add entry'));
    expect(host.querySelector('#rw-entry-title-error').textContent).toMatch(/PAN/);
    expect(host.textContent).not.toContain('Entry PAN');
  });

  it('loads the invented example, routes all-unsure answers as uncertain, and leaves private notes out of the packet', () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    click(button('Try it with an invented example'));
    expect(status()).toMatch(/Invented example loaded/);
    const unsure = [...host.querySelectorAll('input[type=radio]')].find((r) => r.parentElement.textContent.trim() === 'Not sure');
    click(unsure);
    expect(host.textContent).toContain('Not settled yet');
    click(button('Show printable packet'));
    const packet = host.querySelector('#rw-packet').textContent;
    expect(packet).toContain('CHRONOLOGY');
    expect(packet).toContain('Start with the office');
    expect(packet).not.toContain('only mine');
    expect(button('Hide printable packet').getAttribute('aria-expanded')).toBe('true');
  });

  it('saves only after opting in, and erases saved entries on request', () => {
    const store = memoryStorage();
    mount(<RecordWorkspace workspace={fixture()} storage={store} today="2026-12-11" />);
    click(button('Try it with an invented example'));
    expect(store.getItem(storageKey('page-fixture'))).toBeNull();
    click(host.querySelector('section[aria-labelledby="rw-privacy"] input[type=checkbox]'));
    expect(JSON.parse(store.getItem(storageKey('page-fixture'))).records).toHaveLength(2);
    click(button('Erase everything on this page'));
    expect(store.getItem(storageKey('page-fixture'))).toBeNull();
    expect(host.textContent).toContain('Everything on this page was erased.');
    expect(host.textContent).toContain('Add records to see the calculations.');
  });

  it('never offers saving for a workspace that does not allow it, and quick exit erases first', () => {
    const replace = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, replace } });
    try {
      const store = memoryStorage();
      mount(<RecordWorkspace workspace={fixture({ persistence: 'none', quickExit: true })} storage={store} today="2026-12-11" />);
      expect(host.querySelector('section[aria-labelledby="rw-privacy"] input[type=checkbox]')).toBeNull();
      expect(host.textContent).toContain('Nothing you enter here is saved anywhere.');
      click(button('Try it with an invented example'));
      click(button('Leave this page quickly'));
      expect(replace).toHaveBeenCalledWith('https://www.google.com/');
      expect(host.textContent).toContain('Add records to see the calculations.');
      expect(Object.keys(store.data)).toEqual([]);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });

  it('compares two records with a captioned table', () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    click(button('Try it with an invented example'));
    const table = host.querySelector('table');
    expect(table.querySelector('caption').textContent).toBe('Field by field comparison');
    expect(table.textContent).toContain('now missing');
  });

  it('shows a plain message and keeps the page when a photo is not an image', async () => {
    mount(<RecordWorkspace workspace={fixture()} storage={memoryStorage()} today="2026-12-11" />);
    const input = host.querySelector('#rw-evidence-input');
    const file = new File(['%PDF-1.7 not a photo'], 'bill.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.textContent).toMatch(/bill\.pdf: PDFs cannot be added/);
    expect(host.querySelectorAll('#rw-evidence ~ ul li').length).toBe(0);
  });
});
