// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import CatalogBulkEditPanel from './CatalogBulkEditPanel.jsx';
import { setCurrentActor } from '../../services/accessControl';
import { CUSTOM_SERVICES_KEY, getServiceById } from '../../services/serviceCatalog';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const EDITOR = { id: 'a1', role: 'admin', username: 'Asha Editor' };
const REVIEWER = { id: 'a2', role: 'admin', username: 'Ravi Reviewer' };

let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<CatalogBulkEditPanel />));
};
const rerender = () => act(() => root.render(<CatalogBulkEditPanel key={Math.random()} />));

const setValue = (el, value) =>
  act(() => {
    const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] ?? HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
const click = (el) => act(() => el.click());
const $ = (selector) => host.querySelector(selector);
const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(text));
const checkbox = (name) => [...host.querySelectorAll('.cbe-choice')].find((l) => l.textContent.includes(name)).querySelector('input');
const status = () => $('[role="status"]').textContent;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setCurrentActor(EDITOR);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setCurrentActor(null);
  vi.restoreAllMocks();
});

describe('CatalogBulkEditPanel', () => {
  it('shows nothing editable to a citizen', () => {
    setCurrentActor({ id: 'c1', role: 'citizen', username: 'Meena' });
    render();
    expect(host.textContent).toContain('Only admins can make bulk edits.');
    expect($('form')).toBeNull();
  });

  it('labels every control and refuses a preview with nothing selected', () => {
    render();
    for (const id of ['cbe-filter', 'cbe-field', 'cbe-operation', 'cbe-value']) {
      expect($(`label[for="${id}"]`), id).not.toBeNull();
    }
    click(button('Preview changes'));
    expect($('[role="alert"]').textContent).toContain('Choose at least one service guide.');
  });

  it('previews the exact change, then applies it after a reason and a confirmation', () => {
    render();
    click(checkbox('Passport'));
    click(checkbox('Driving License'));
    setValue($('#cbe-field'), 'difficulty');
    setValue($('#cbe-value'), 'Hard');
    click(button('Preview changes'));

    expect(status()).toContain('Nothing was changed. 1 guide would change.');
    expect(document.activeElement).toBe($('#cbe-preview-title'));
    const rows = [...host.querySelectorAll('.cbe-preview tbody tr')].map((tr) => tr.textContent);
    expect(rows.find((r) => r.includes('Passport'))).toMatch(/Will change.*Medium.*Hard/);
    expect(rows.find((r) => r.includes('Driving License'))).toContain('No change needed');
    expect(localStorage.getItem(CUSTOM_SERVICES_KEY)).toBeNull();

    click(button('Apply to 1 guide'));
    expect(document.activeElement.textContent).toBe('Confirm and apply');
    click(button('Confirm and apply'));
    expect($('[role="alert"]').textContent).toContain('Say why');

    setValue($('#cbe-reason'), 'Biometrics visit added at the counter');
    click(button('Confirm and apply'));
    expect(status()).toContain('Changed 1 guide. 1 skipped.');
    expect(getServiceById('passport').difficulty).toBe('Hard');
    expect($('.cbe-batch').textContent).toContain('Applied');
    expect(button('Roll back')).toBeTruthy();
  });

  it('sends a fee change for approval and lets only another admin approve it', () => {
    render();
    click(checkbox('Passport'));
    setValue($('#cbe-field'), 'fees');
    expect($('.sdp-alert').textContent).toContain('Fees is a high-impact field');
    setValue($('#cbe-value'), 'Rs 2000 (revised)');
    click(button('Preview changes'));
    setValue($('#cbe-reason'), 'Fee revision');
    click(button('Send for approval'));
    expect($('[role="alert"]').textContent).toContain('official notice');

    setValue($('#cbe-source'), 'Passport Seva fee notice, 1 Dec 2026');
    click(button('Send for approval'));
    expect(status()).toContain('Another admin must approve it');
    expect($('.cbe-batch').textContent).toContain('Waiting for a second admin');
    expect($('.cbe-batch').textContent).toContain('You proposed this batch, so another admin must review it.');
    expect(button('Approve')).toBeUndefined();

    setCurrentActor(REVIEWER);
    rerender();
    setValue($('.cbe-batch textarea'), 'Matches the notice');
    click(button('Approve'));
    expect(status()).toContain('Batch approved');
    expect($('.cbe-batch').textContent).toContain('Ready to apply');
    expect(getServiceById('passport').fees).not.toBe('Rs 2000 (revised)');
  });
});
