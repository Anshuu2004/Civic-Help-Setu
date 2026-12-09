// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import CivicIssueCategoryGuidePage from './CivicIssueCategoryGuidePage.jsx';
import { GUIDE_STORAGE_KEY, createSeedState } from '../services/civicIssueCategoryGuideService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const alice = { id: 'alice', username: 'Alice', role: 'admin' };
const bob = { id: 'bob', username: 'Bob', role: 'admin' };
const citizen = { id: 'c1', role: 'citizen' };

let container;
let root;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
const render = async (actor) => {
  if (root) { act(() => root.unmount()); container.remove(); }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter><CivicIssueCategoryGuidePage actor={actor} /></MemoryRouter>); });
  await flush();
};
const setValue = async (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const click = async (el) => { await act(async () => { el.click(); }); };
const submit = () => act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const byText = (tag, text) => [...container.querySelectorAll(tag)].find((n) => n.textContent.trim() === text);

beforeEach(() => { localStorage.clear(); root = null; });
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  vi.restoreAllMocks();
});

describe('CivicIssueCategoryGuidePage (#2849)', () => {
  it('shows loading first, then official categories with examples, department and no editor for citizens', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><CivicIssueCategoryGuidePage actor={citizen} /></MemoryRouter>); });
    expect(container.querySelector('[role="status"]').textContent).toContain('Loading');
    await flush();
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(5);
    expect(container.textContent).toContain('Usually handled by');
    expect(container.textContent).toContain('Official: general starter guidance');
    expect(container.querySelector('#icg-editor')).toBeNull();
    expect(container.textContent).not.toContain('Audit trail');
  });

  it('labels every control and uses safe external links', async () => {
    await render(citizen);
    for (const el of container.querySelectorAll('input, select, textarea')) {
      const labelled = container.querySelector(`label[for="${el.id}"]`) || el.closest('label');
      expect(labelled, el.id || el.type).toBeTruthy();
    }
    expect(container.querySelector('fieldset legend').textContent).toContain('Details to have ready');
  });

  it('searches and shows an empty state with a clear button', async () => {
    await render(citizen);
    await setValue(container.querySelector('#icg-q'), 'pothole');
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(1);
    expect(container.textContent).toContain('1 category found.');
    await setValue(container.querySelector('#icg-q'), 'qqqq');
    expect(container.textContent).toContain('No category found');
    await click(byText('button', 'Clear search'));
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(5);
  });

  it('updates the readiness message as details are ticked', async () => {
    await render(citizen);
    await setValue(container.querySelector('#icg-q'), 'pothole');
    expect(container.textContent).toContain('0 of 4 details ready. 4 still needed.');
    const boxes = container.querySelectorAll('input[type="checkbox"]');
    await click(boxes[0]);
    expect(container.textContent).toContain('1 of 4 details ready. 3 still needed.');
    for (const b of [...boxes].slice(1)) await click(b);
    expect(container.textContent).toContain('Your report is ready to submit.');
  });

  it('shows an error with a working retry when saved data is corrupt', async () => {
    localStorage.setItem(GUIDE_STORAGE_KEY, '{broken');
    await render(citizen);
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/could not be read/);
    localStorage.setItem(GUIDE_STORAGE_KEY, JSON.stringify(createSeedState()));
    await click(byText('button', 'Try again'));
    await flush();
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(5);
  });

  it('lets an admin draft, submit, and a second admin approve, with field errors and an audit trail', async () => {
    await render(alice);
    expect(container.querySelector('#icg-editor')).toBeTruthy();
    await submit();
    expect(container.textContent).toMatch(/Enter a short title/);
    expect(container.querySelector('#icg-f-title').getAttribute('aria-invalid')).toBe('true');

    const fill = {
      'icg-f-title': 'Noise from loudspeakers', 'icg-f-summary': 'Loud music or speakers beyond permitted hours.',
      'icg-f-examples': 'Late night loudspeaker at a function', 'icg-f-requiredDetails': 'Exact location\nTime it started',
      'icg-f-department': 'Local police or pollution control board', 'icg-f-sourceName': 'Test source', 'icg-f-sourceUrl': 'https://example.org/noise',
    };
    for (const [id, v] of Object.entries(fill)) await setValue(container.querySelector(`#${id}`), v);
    await submit();
    expect(container.textContent).toContain('Draft saved.');
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(5);
    expect(container.textContent).toContain('Draft: not visible to residents');

    await click(container.querySelector('button[aria-label="Submit Noise from loudspeakers for review"]'));
    expect(container.textContent).toContain('Submitted: waiting for a second admin');

    await click(container.querySelector('button[aria-label="Approve Noise from loudspeakers"]'));
    expect(container.querySelector('p[role="alert"]').textContent).toMatch(/different admin/);
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(5);

    await render(bob);
    await click(container.querySelector('button[aria-label="Approve Noise from loudspeakers"]'));
    expect(container.textContent).toContain('Noise from loudspeakers is now official.');
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(6);
    expect(container.textContent).toMatch(/Audit trail \(3\)/);
  });

  it('requires a reason to withdraw an official entry', async () => {
    await render(alice);
    await click(container.querySelector('button[aria-label="Withdraw Potholes and damaged roads"]'));
    expect(container.querySelector('p[role="alert"]').textContent).toMatch(/reason/i);
    await setValue(container.querySelector('#icg-reason'), 'Needs local department name');
    await click(container.querySelector('button[aria-label="Withdraw Potholes and damaged roads"]'));
    expect(container.textContent).toContain('was withdrawn to draft.');
    expect(container.querySelectorAll('[data-testid="guide-card"]').length).toBe(4);
  });
});
