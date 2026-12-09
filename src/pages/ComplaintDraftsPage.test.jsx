// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ComplaintDraftsPage from './ComplaintDraftsPage.jsx';
import { COMPLAINT_DRAFTS_KEY } from '../services/complaintDraftService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const alice = { id: 'alice-1', username: 'Alice', role: 'citizen' };
const bob = { id: 'bob-1', username: 'Bob', role: 'citizen' };

let container;
let root;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
const render = async (user) => {
  if (root) { act(() => root.unmount()); container.remove(); }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter><ComplaintDraftsPage user={user} /></MemoryRouter>); });
  await flush();
};
const setValue = async (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const click = async (el) => { await act(async () => { el.click(); }); };
const byText = (tag, text) => [...container.querySelectorAll(tag)].find((n) => n.textContent.trim() === text);
const q = (id) => container.querySelector(`#${id}`);

const fillComplete = async () => {
  await setValue(q('cd-subject'), 'Broken street light');
  await setValue(q('cd-category'), 'Road, Water or Waste Issue');
  await setValue(q('cd-location'), 'Near the market gate, Ward 4');
  await setValue(q('cd-description'), 'The street light has been off for ten days and the lane is unsafe at night.');
};

beforeEach(() => { localStorage.clear(); root = null; });
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  vi.restoreAllMocks();
});

describe('ComplaintDraftsPage (#2850)', () => {
  it('asks signed-out visitors to sign in and shows no form', async () => {
    await render(null);
    expect(container.textContent).toContain('Sign in to save drafts');
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('a[href="/login"]')).toBeTruthy();
  });

  it('labels every control and shows the empty drafts state', async () => {
    await render(alice);
    for (const el of container.querySelectorAll('input, select, textarea')) {
      expect(container.querySelector(`label[for="${el.id}"]`), el.id).toBeTruthy();
    }
    expect(container.textContent).toContain('You have no saved drafts.');
    expect(container.textContent).toContain('Not saved');
  });

  it('shows a loading message first', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><ComplaintDraftsPage user={alice} /></MemoryRouter>); });
    expect(container.querySelector('[role="status"]').textContent).toContain('Loading');
    await flush();
    expect(container.querySelector('form')).toBeTruthy();
  });

  it('refuses a blank save and personal data with readable errors', async () => {
    await render(alice);
    await click(byText('button', 'Save draft'));
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/Write something before saving/);
    await setValue(q('cd-description'), 'Call me on 9876543210 about the pothole');
    await click(byText('button', 'Save draft'));
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/a phone number/);
    expect(localStorage.getItem(COMPLAINT_DRAFTS_KEY)).toBeNull();
  });

  it('saves a partial draft, lets the user come back and resume it, then submit on purpose', async () => {
    await render(alice);
    await setValue(q('cd-subject'), 'Broken street light');
    await setValue(q('cd-description'), 'Light is off');
    expect(container.textContent).toContain('Unsaved changes');
    await click(byText('button', 'Save draft'));
    expect(container.textContent).toContain('Draft saved.');
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(1);
    expect(container.textContent).toContain('Still needed: category, location, description.');
    expect(container.textContent).toContain('Submitted (0)');

    // Come back later: a fresh render of the page
    await render(alice);
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(1);
    await click(container.querySelector('button[aria-label="Resume draft Broken street light"]'));
    expect(q('cd-description').value).toBe('Light is off');
    expect(container.textContent).toContain('Saved draft');

    // Submitting an incomplete draft shows field errors and does not file anything
    await click(byText('button', 'Submit complaint'));
    await click(byText('button', 'Yes, submit'));
    expect(container.textContent).toMatch(/Not ready to submit/);
    expect(q('cd-category').getAttribute('aria-invalid')).toBe('true');
    expect(localStorage.getItem('civic_grievance_tickets')).toBeNull();
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(1);

    // Complete it and submit with the explicit confirmation
    await setValue(q('cd-category'), 'Road, Water or Waste Issue');
    await setValue(q('cd-location'), 'Near the market gate, Ward 4');
    await setValue(q('cd-description'), 'The street light has been off for ten days and the lane is unsafe at night.');
    await click(byText('button', 'Submit complaint'));
    expect(container.textContent).toContain('Submit this complaint now?');
    expect(localStorage.getItem('civic_grievance_tickets')).toBeNull();
    await click(byText('button', 'Yes, submit'));
    expect(container.textContent).toContain('Complaint submitted');
    const tickets = JSON.parse(localStorage.getItem('civic_grievance_tickets'));
    expect(tickets).toHaveLength(1);
    expect(container.textContent).toContain(tickets[0].id);
    expect(container.textContent).toContain('Submitted (1)');
    expect(container.textContent).toContain('You have no saved drafts.');
    // One record only, not a copy per attempt
    expect(JSON.parse(localStorage.getItem(COMPLAINT_DRAFTS_KEY))).toHaveLength(1);
  });

  it('can cancel the submit confirmation without filing', async () => {
    await render(alice);
    await fillComplete();
    await click(byText('button', 'Submit complaint'));
    await click(byText('button', 'Keep editing'));
    expect(container.textContent).not.toContain('Submit this complaint now?');
    expect(localStorage.getItem('civic_grievance_tickets')).toBeNull();
  });

  it('deletes a draft only after confirmation', async () => {
    await render(alice);
    await setValue(q('cd-description'), 'A short note to delete');
    await click(byText('button', 'Save draft'));
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await click(container.querySelector('button[aria-label^="Delete draft"]'));
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(1);
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await click(container.querySelector('button[aria-label^="Delete draft"]'));
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(0);
    expect(container.textContent).toContain('Draft deleted.');
  });

  it('keeps one user drafts invisible to another user', async () => {
    await render(alice);
    await setValue(q('cd-description'), 'Alice private draft note');
    await click(byText('button', 'Save draft'));
    await render(bob);
    expect(container.querySelectorAll('[data-testid="draft-item"]').length).toBe(0);
    expect(container.textContent).not.toContain('Alice private');
  });

  it('shows an error with a working retry when saved drafts are corrupt', async () => {
    localStorage.setItem(COMPLAINT_DRAFTS_KEY, '{broken');
    await render(alice);
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/could not be read/);
    localStorage.setItem(COMPLAINT_DRAFTS_KEY, '[]');
    await click(byText('button', 'Try again'));
    await flush();
    expect(container.querySelector('form')).toBeTruthy();
  });
});
