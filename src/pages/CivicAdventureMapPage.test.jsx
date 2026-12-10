// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { CivicAdventureIndex, CivicAdventureMap } from './CivicAdventureMapPage.jsx';
import { STORAGE_KEY, findAdventure, loadAdventures } from '../services/civicAdventureService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const adv = findAdventure('life-events');
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };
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
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(label));

describe('first screen', () => {
  const html = renderToStaticMarkup(<MemoryRouter><CivicAdventureMap adventure={adv} storage={null} /></MemoryRouter>);
  it('says it is practice only, with no rewards, and shows sources with a verified date', () => {
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('Practice only.');
    expect(html).toContain('no prizes, points or random rewards');
    expect(html).toContain('Last verified: 2026-12-10.');
  });
  it('renders every chapter as a real button with its state in text, and locked ones are aria-disabled', () => {
    expect(html).toContain('Birth: A new baby');
    expect(html).toContain('Ready to explore');
    expect(html).toContain('Locked. Finish First day of school and Moving to a new home first.');
    expect((html.match(/aria-disabled="true"/g) || []).length).toBe(4);
  });
  it('lists maps on the index', () => {
    expect(renderToStaticMarkup(<MemoryRouter><CivicAdventureIndex adventures={loadAdventures()} /></MemoryRouter>)).toContain('href="/learn/adventure-map/life-events"');
  });
});

describe('playing', () => {
  it('opens a chapter, shows sourced cards and a checklist, and finishing unlocks the next chapters', () => {
    const s = mem();
    mount(<CivicAdventureMap adventure={adv} storage={s} />);
    click(button('School admission'));
    expect(host.querySelector('#ch-title')).toBeNull();
    click(button('Birth'));
    expect(host.querySelector('#ch-title').textContent).toBe('A new baby');
    expect(host.textContent).toContain('Your real-world checklist');
    expect(host.textContent).toContain('Source: Civil Registration System');
    expect(host.textContent).toContain('checked 2026-12-10');
    click(button('Mark this chapter finished'));
    expect(s.m.get(`${STORAGE_KEY}:life-events`)).toBe('["birth"]');
    click(button('Back to the map'));
    expect(host.textContent).toContain('Progress: 1 of 5 chapters finished.');
    click(button('School admission'));
    expect(host.querySelector('#ch-title').textContent).toBe('First day of school');
  });

  it('restores saved progress and resets it on request', () => {
    const s = mem();
    s.setItem(`${STORAGE_KEY}:life-events`, '["birth","school"]');
    mount(<CivicAdventureMap adventure={adv} storage={s} />);
    expect(host.textContent).toContain('Progress: 2 of 5 chapters finished.');
    click(button('Reset my progress'));
    expect(host.textContent).toContain('Progress: 0 of 5 chapters finished.');
    expect(s.m.has(`${STORAGE_KEY}:life-events`)).toBe(false);
  });

  it('stores nothing but chapter ids', () => {
    const s = mem();
    mount(<CivicAdventureMap adventure={adv} storage={s} />);
    click(button('Birth'));
    click(button('Mark this chapter finished'));
    expect([...s.m.values()].join('')).toBe('["birth"]');
  });
});
