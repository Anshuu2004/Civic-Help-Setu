// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import AccessibilityConformanceTrackerPage from './AccessibilityConformanceTrackerPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<AccessibilityConformanceTrackerPage />));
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
const button = (name) =>
  all('button').find((node) => (node.getAttribute('aria-label') || node.textContent) === name);
const click = (node) => act(() => node.click());

describe('AccessibilityConformanceTrackerPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('hides editing from viewers and records a finding for a tester', () => {
    render();
    expect(button('Add finding')).toBeUndefined();
    type(field('Acting as'), 'tester');
    type(field('Defect'), 'Focus lost');
    type(field('Evidence'), 'Tab skips the dialog');
    click(button('Add finding'));
    expect(all('h2').map((node) => node.textContent)).toContain('Focus lost');
    expect(button('Mark fixed')).toBeTruthy();
  });
});
