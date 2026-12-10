// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { CivicFormPractice, CivicFormPracticeIndex } from './CivicFormPracticePage.jsx';
import { findForm, loadForms } from '../services/civicFormPracticeService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const form = findForm('residence-certificate-practice');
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
function set(el, value) {
  act(() => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const fieldEl = (id) => host.querySelector(`#ff-${id}`);
function fillAll(overrides = {}) {
  const v = { name: 'Lakshmi Devi Rao', dob: '1985-07-14', house: '12 Kumbar Lane, Near the Old Well', town: 'Greenfield', pin: '999001', category: 'General', moved: '2021-04-01', proof: 'rent', ...overrides };
  Object.entries(v).forEach(([id, value]) => set(fieldEl(id), value));
}

describe('first screen', () => {
  it('is clearly a simulation, with privacy caution, persona card, labelled fields and sources', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CivicFormPractice form={form} /></MemoryRouter>);
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('Simulation only.');
    expect(html).toContain('Never type your own details here.');
    expect(html).toContain('Privacy caution.');
    expect(html).toContain('Lakshmi Devi Rao');
    expect(html).toContain('for="ff-name"');
    expect(html).toContain('id="ff-name-hint"');
    expect(html).toContain('Last verified: 2026-12-10.');
    expect(html).not.toContain('type="file"');
  });

  it('lists forms on the index', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CivicFormPracticeIndex forms={loadForms()} /></MemoryRouter>);
    expect(html).toContain('href="/learn/form-practice/residence-certificate-practice"');
  });
});

describe('playing', () => {
  it('shows each mistake with advice, lets it be fixed, then reviews and ends with a nothing-was-sent message', () => {
    mount(<CivicFormPractice form={form} />);
    fillAll({ pin: '99901', proof: 'photo' });
    click(button('Review my practice form'));
    expect(host.textContent).toContain('2 fields need fixing');
    expect(fieldEl('pin').getAttribute('aria-invalid')).toBe('true');
    expect(host.textContent).toContain('A wrong digit in the PIN code');
    expect(host.textContent).toContain('You attached "Photo of the applicant (invented)"');
    expect(host.textContent).not.toContain('Review before the pretend submit');

    set(fieldEl('pin'), '999001');
    set(fieldEl('proof'), 'rent');
    click(button('Review my practice form'));
    expect(host.textContent).toContain('Review before the pretend submit');
    expect(host.textContent).toContain('Lakshmi Devi Rao');

    click(button('Pretend submit'));
    expect(host.querySelector('[role=status]').textContent).toContain('Nothing was sent');
    expect(host.textContent).toContain('Mistakes people often make');

    click(button('Practise again (clears everything)'));
    expect(fieldEl('name').value).toBe('');
  });

  it('keeps what was typed when going back from the review to edit', () => {
    mount(<CivicFormPractice form={form} />);
    fillAll();
    click(button('Review my practice form'));
    click(button('Go back and edit'));
    expect(fieldEl('name').value).toBe('Lakshmi Devi Rao');
  });
});
