// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import RetentionVerificationPage from './RetentionVerificationPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<RetentionVerificationPage />));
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

describe('RetentionVerificationPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('lets only an operator import, and shows failures with a retry control', () => {
    render();
    expect(button('Import runs')).toBeUndefined();
    expect(all('tbody tr').filter((row) => row.textContent.includes('never reported'))).toHaveLength(3);
    type(field('Acting as'), 'operator');
    const runs = [{ id: 'run-1', classId: 'drafts', finishedAt: '2026-01-01T00:00:00Z', deleted: 2, failed: 1 }];
    type(host.querySelector('textarea'), JSON.stringify(runs));
    click(button('Import runs'));
    click(button('Request retry of run-1'));
    expect(host.textContent).toContain('retry requested (run-1)');
  });
});
