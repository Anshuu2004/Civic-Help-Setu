// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FloodPreparednessChecklistPage from './FloodPreparednessChecklistPage.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const render = () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<FloodPreparednessChecklistPage />));
};
const all = (selector) => [...host.querySelectorAll(selector)];
const click = (node) => act(() => node.click());

describe('FloodPreparednessChecklistPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('keeps emergency actions apart from the tickable list', () => {
    render();
    expect(all('h2').map((node) => node.textContent)).toContain('If flooding is happening now');
    expect(all('input[type="checkbox"]')).toHaveLength(6);
    click(all('input[type="checkbox"]')[0]);
    expect(host.textContent).toContain('1 of 6 done');
  });
});
