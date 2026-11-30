// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ComplaintEvidenceOrganizerPage from './ComplaintEvidenceOrganizerPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<ComplaintEvidenceOrganizerPage />));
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

describe('ComplaintEvidenceOrganizerPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('shows an error for an empty title, then lists a valid item', () => {
    render();
    click(button('Add item'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('title');

    type(field('Title'), 'Fee receipt');
    click(button('Add item'));
    expect(button('Remove Fee receipt')).toBeTruthy();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
