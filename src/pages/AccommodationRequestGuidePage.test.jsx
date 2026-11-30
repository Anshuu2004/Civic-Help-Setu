// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import AccommodationRequestGuidePage from './AccommodationRequestGuidePage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<AccommodationRequestGuidePage />));
};
const all = (selector) => [...host.querySelectorAll(selector)];
const type = (node, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
const submit = () => act(() => host.querySelector('button[type="submit"]').click());

describe('AccommodationRequestGuidePage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('labels every control and reports a missing answer', () => {
    render();
    expect(all('select, textarea').every((node) => node.closest('label'))).toBe(true);
    submit();
    expect(host.querySelector('[role="alert"]').textContent).toContain('getting in your way');
  });

  it('writes the request and changes escalation steps with the setting', () => {
    render();
    expect(host.textContent).toContain('District-Level Committee');
    const [barrier, change] = all('textarea');
    type(barrier, 'Forms are only on paper.');
    type(change, 'An accessible online form.');
    submit();
    expect(host.querySelector('pre').textContent).toContain('An accessible online form.');

    type(host.querySelector('select'), 'other');
    expect(host.querySelector('pre')).toBeNull();
    expect(host.textContent).not.toContain('District-Level Committee');
  });
});
