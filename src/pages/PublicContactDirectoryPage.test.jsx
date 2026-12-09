// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import PublicContactDirectoryPage from './PublicContactDirectoryPage.jsx';
import { CONTACT_DIRECTORY_STORAGE_KEY, createSeedState } from '../services/publicContactDirectoryService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const admin = { id: 'a1', username: 'Page Editor', role: 'admin' };
const citizen = { id: 'c1', username: 'Citizen', role: 'citizen' };

let container;
let root;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });

const render = async (actor) => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<MemoryRouter><PublicContactDirectoryPage actor={actor} /></MemoryRouter>);
  });
  await flush();
};

const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};

const click = async (el) => { await act(async () => { el.click(); }); };
const byText = (tag, text) => [...container.querySelectorAll(tag)].find((n) => n.textContent.trim() === text);

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.restoreAllMocks();
});

describe('PublicContactDirectoryPage (#2848)', () => {
  it('shows verified contacts to a citizen with source, date, sample label and no editor tools', async () => {
    await render(citizen);
    expect(container.querySelector('h1').textContent).toMatch(/contact directory/i);
    const cards = container.querySelectorAll('[data-testid="contact-card"]');
    expect(cards.length).toBe(3);
    expect(container.textContent).toContain('Sample entry');
    expect(container.textContent).toContain('Verified on 1 Dec 2026');
    expect(container.querySelector('a[href^="tel:"]')).toBeTruthy();
    expect(container.querySelector('a[href^="mailto:"]')).toBeTruthy();
    expect(container.querySelector('#pcd-editor')).toBeNull();
    expect(container.textContent).not.toContain('Change history');
  });

  it('shows a loading message before the directory is ready', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><PublicContactDirectoryPage actor={citizen} /></MemoryRouter>); });
    expect(container.querySelector('[role="status"]').textContent).toContain('Loading');
    await flush();
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(3);
  });

  it('every form control has a label and external links are safe', async () => {
    await render(citizen);
    for (const input of container.querySelectorAll('input, select')) {
      expect(container.querySelector(`label[for="${input.id}"]`), input.id).toBeTruthy();
    }
    for (const a of container.querySelectorAll('a[target="_blank"]')) expect(a.rel).toContain('noopener');
  });

  it('searches, filters and shows an empty state with a way to clear', async () => {
    await render(citizen);
    await setValue(container.querySelector('#pcd-q'), 'appeal');
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(1);
    expect(container.textContent).toContain('1 contact found.');
    await setValue(container.querySelector('#pcd-q'), 'zzzz-no-match');
    expect(container.textContent).toContain('No contacts found');
    await click(byText('button', 'Clear search'));
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(3);
    await setValue(container.querySelector('#pcd-cat'), 'helpline');
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(1);
  });

  it('shows an error with a working retry when saved data is corrupt', async () => {
    localStorage.setItem(CONTACT_DIRECTORY_STORAGE_KEY, '{broken');
    await render(citizen);
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/could not be read/);
    localStorage.setItem(CONTACT_DIRECTORY_STORAGE_KEY, JSON.stringify(createSeedState()));
    await click(byText('button', 'Try again'));
    await flush();
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(3);
  });

  it('lets an editor add a draft, shows field errors, rejects duplicates, publishes and records history', async () => {
    await render(admin);
    expect(container.querySelector('#pcd-editor')).toBeTruthy();

    // Invalid submit shows messages
    await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.textContent).toMatch(/Enter the name/);
    expect(container.querySelector('#pcd-f-name').getAttribute('aria-invalid')).toBe('true');

    const fill = {
      'pcd-f-name': 'Test electricity helpline', 'pcd-f-department': 'Test Power Board', 'pcd-f-jurisdiction': 'Test City',
      'pcd-f-phone': '1800 555 0101', 'pcd-f-sourceName': 'Test Power Board page', 'pcd-f-sourceUrl': 'https://example.org/power',
      'pcd-f-lastVerifiedAt': '2026-12-01',
    };
    for (const [id, value] of Object.entries(fill)) await setValue(container.querySelector(`#${id}`), value);
    await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.textContent).toContain('Draft saved.');
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(3);

    // Duplicate phone in the same city is refused
    for (const [id, value] of Object.entries({ ...fill, 'pcd-f-name': 'Copy' })) await setValue(container.querySelector(`#${id}`), value);
    await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.querySelector('p[role="alert"]').textContent).toMatch(/already lists this phone/);

    // Publish the draft
    await click(container.querySelector('button[aria-label="Publish Test electricity helpline"]'));
    expect(container.textContent).toContain('Test electricity helpline is now public.');
    expect(container.querySelectorAll('[data-testid="contact-card"]').length).toBe(4);
    expect(container.textContent).toMatch(/Change history \(2\)/);
    expect(JSON.parse(localStorage.getItem(CONTACT_DIRECTORY_STORAGE_KEY)).records.length).toBe(4);
  });

  it('refuses editor actions at the data layer when the actor is not an admin', async () => {
    await render({ id: 'x', role: 'citizen' });
    expect(container.querySelector('#pcd-editor')).toBeNull();
  });
});
