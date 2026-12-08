// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ReliefDocumentReadinessPage from './ReliefDocumentReadinessPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = (today) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<ReliefDocumentReadinessPage today={today} />));
};
const status = () => host.querySelector('[role="status"]').textContent;
const select = (node, value) =>
  act(() => {
    node.value = value;
    node.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('ReliefDocumentReadinessPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('ticks a listed condition, offers no upload, and flags unknown places', () => {
    render('2025-06-01');
    act(() => host.querySelector('input[type="checkbox"]').click());
    expect(host.querySelector('legend').textContent).toContain('1 of 1 ready');
    expect(host.querySelector('input[type="file"]')).toBeNull();

    select(host.querySelectorAll('select')[0], 'OTHER');
    expect(status()).toContain('Unknown');
    expect(host.querySelector('fieldset')).toBeNull();
  });

  it('warns when the rule period has ended', () => {
    render('2026-11-30');
    expect(status()).toContain('Out of date');
    expect(host.querySelector('a').getAttribute('href')).toContain('styandptg.py.gov.in');
  });
});
