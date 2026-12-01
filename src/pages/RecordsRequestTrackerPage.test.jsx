// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import RecordsRequestTrackerPage from './RecordsRequestTrackerPage.jsx';
import { STORAGE_KEY } from '../services/recordsRequestService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const today = '2026-12-01';
const saved = { id: 'r1', agency: 'Public Works Department', reference: 'PWD/1', label: '', filedOn: '2026-11-10', replyOn: '', appealOn: '', lifeOrLiberty: false, reminderDays: 14 };
let root;
let host;

const render = (storage = window.localStorage) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <RecordsRequestTrackerPage storage={storage} today={today} />
      </MemoryRouter>
    )
  );
};
const $ = (selector) => host.querySelector(selector);
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const click = (el) => act(() => el.click());
const type = (name, value) =>
  act(() => {
    const el = $(`[name="${name}"]`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY));

describe('RecordsRequestTrackerPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.localStorage.clear();
  });

  it('lists what is missing and moves focus to the errors', () => {
    render();
    click(button('Save request'));
    expect($('#rr-errors').textContent).toContain('Public authority is required.');
    expect(document.activeElement.id).toBe('rr-errors');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('saves a request on the device and shows its dates and sources', () => {
    render();
    type('agency', 'Municipal Corporation');
    type('reference', 'MCD/R/9');
    type('filedOn', '2026-11-10');
    click(button('Save request'));
    const article = $('article');
    expect(article.textContent).toContain('Reply due from the PIO: 2026-12-10 (in 9 days)');
    expect(article.textContent).toContain('Section 7(1)');
    expect(document.activeElement).toBe(article.querySelector('h3'));
    expect($('[role="status"]').textContent).toBe('Request saved on this device.');
    expect(stored()[0]).toMatchObject({ agency: 'Municipal Corporation', reference: 'MCD/R/9', reminderDays: null });
    expect($('#rr-guidance').parentElement.textContent).toContain('estimate');
  });

  it('edits the filing date and recalculates the dates', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([saved]));
    render();
    click(button('Edit'));
    expect(document.activeElement.id).toBe('rr-agency');
    type('filedOn', '2026-11-20');
    click(button('Save changes'));
    expect($('article').textContent).toContain('2026-12-20 (in 19 days)');
    expect(stored()).toHaveLength(1);
    expect(stored()[0].filedOn).toBe('2026-11-20');
  });

  it('shows a due reminder and revokes it', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([saved]));
    render();
    expect($('[aria-labelledby="rr-reminders"] ul').textContent).toContain('Reply due from the PIO on 2026-12-10');
    click(button('Turn reminder off'));
    expect($('[aria-labelledby="rr-reminders"]').textContent).toContain('No reminders are set.');
    expect(stored()[0].reminderDays).toBeNull();
    expect(button('Turn reminder off')).toBeUndefined();
  });

  it('asks before deleting, returns focus when kept and removes the key when deleted', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([saved]));
    render();
    click(button('Delete'));
    expect(document.activeElement.id).toBe('rr-keep-r1');
    click(button('Keep it'));
    expect(document.activeElement.id).toBe('rr-delete-r1');
    click(button('Delete'));
    click(button('Yes, delete'));
    expect($('article')).toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(document.activeElement.id).toBe('rr-list');
  });

  it('recovers from unreadable saved data', () => {
    window.localStorage.setItem(STORAGE_KEY, '{broken');
    render();
    expect($('[role="alert"]').textContent).toContain('could not be read');
    click(button('Delete unreadable data'));
    expect(button('Delete unreadable data')).toBeUndefined();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('keeps the list unchanged when the browser refuses to save', () => {
    const refusing = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
    render(refusing);
    type('agency', 'Municipal Corporation');
    type('filedOn', '2026-11-10');
    click(button('Save request'));
    expect($('#rr-failure').textContent).toContain('Nothing was stored');
    expect($('article')).toBeNull();
    expect($('[name="agency"]').value).toBe('Municipal Corporation');
  });
});
