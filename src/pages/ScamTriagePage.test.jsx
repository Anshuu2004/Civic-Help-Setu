// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ScamTriagePage from './ScamTriagePage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <ScamTriagePage advisories={[]} today="2026-12-02" />
      </MemoryRouter>
    )
  );
};
// React tracks the value, so set it through the native setter before dispatching.
const enter = (name, value) =>
  act(() => {
    const element = host.querySelector(`[name="${name}"]`);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set;
    setter.call(element, value);
    const type = element.tagName === 'SELECT' ? 'change' : 'input';
    element.dispatchEvent(new Event(type, { bubbles: true }));
  });
const submit = () => act(() => host.querySelector('button[type="submit"]').click());

describe('ScamTriagePage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('lists errors and says no advisory is published', () => {
    render();
    submit();
    expect(host.querySelectorAll('[role="alert"] li')).toHaveLength(3);
    expect(host.textContent).toContain('No reviewed advisory is published');
  });

  it('flags urgency while typing and groups a repeated report', () => {
    render();
    const add = () => {
      enter('type', 'payment');
      enter('date', '2026-12-02');
      enter('details', 'I paid a fee to a fake agent');
      expect(host.querySelector('[role="status"]').textContent).toContain('Call 1930');
      submit();
    };
    add();
    add();
    expect(host.textContent).toContain('2 drafts look like the same incident');
  });
});
