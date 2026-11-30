// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ApplicationDeadlineRulesPage from './ApplicationDeadlineRulesPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<ApplicationDeadlineRulesPage />));
};
const all = (selector) => [...host.querySelectorAll(selector)];
const field = (label) =>
  all('label')
    .find((node) => node.textContent.startsWith(label))
    .querySelector('input, select, textarea');
const type = (node, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

describe('ApplicationDeadlineRulesPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('shows the date, its source and the assumptions', () => {
    render();
    type(field('Start date'), '2026-01-01');
    expect(host.querySelector('h2').textContent).toContain('2026-01-31');
    expect(host.querySelector('a').textContent).toContain('Section 7(1)');
    expect(host.textContent).toContain('No local holidays entered');
  });
});
