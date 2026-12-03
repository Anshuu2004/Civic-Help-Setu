// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import MultilingualGlossaryPage from './MultilingualGlossaryPage.jsx';
import { CIVIC_GLOSSARY } from '../data/civicGlossary.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;

const mount = () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/glossary']}>
        <MultilingualGlossaryPage />
      </MemoryRouter>
    );
  });
};

const unmount = () => {
  act(() => root.unmount());
  host.remove();
  root = null;
};

const setInputValue = (el, value) =>
  act(() => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

const pressKey = (target, key, extra = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
  });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  if (root) unmount();
  document.body.innerHTML = '';
});

describe('MultilingualGlossaryPage (#1939)', () => {
  it('renders empty search state with all entries, acronym full forms, verification flags, sources, service links, and non-legal-advice notice', () => {
    mount();
    const text = host.textContent;

    expect(text).toContain('Not legal advice:');
    expect(text).toContain('not legal advice');
    expect(text).toContain(`${CIVIC_GLOSSARY.length} words shown.`);
    expect(text).toContain('Full forms:');
    expect(text).toContain('EC — Encumbrance Certificate');
    expect(text).toContain('Needs verification');
    expect(text).toContain('Verified definition');
    expect(text).toContain('Example:');
    expect(text).toContain('Last verified:');
    expect(text).toContain('Reviewed by:');
    expect(text).toContain('Service guidance:');
    expect(host.querySelector('a[href="/services/birth-certificate"]')).not.toBeNull();
  });

  it('supports category filtering and verification status filtering', () => {
    mount();
    const propertyBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Property & Land')
    );
    expect(propertyBtn).toBeDefined();
    act(() => propertyBtn.click());

    expect(propertyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(host.textContent).toContain('Encumbrance Certificate (EC)');
    expect(host.textContent).not.toContain('Right to Information (RTI)');

    const resetBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reset filters');
    act(() => resetBtn.click());

    const verificationSelect = host.querySelector('select[aria-label="Verification status filter"]');
    setInputValue(verificationSelect, 'needs-verification');
    expect(host.textContent).toContain('Parivar / Family Register Extract');
    expect(host.textContent).not.toContain('Affidavit');
  });

  it('handles unmatched search state without inventing legal advice and resets cleanly', () => {
    mount();
    const searchInput = host.querySelector('input[type="search"]');
    setInputValue(searchInput, 'zzzzznonexistentterm');

    expect(host.textContent).toContain('No verified glossary entry matched your search.');
    expect(host.textContent).toContain('does not invent unverified definitions or legal advice');
    expect(host.querySelectorAll('article')).toHaveLength(0);

    const showAllBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Show all words');
    expect(showAllBtn).toBeDefined();
    act(() => showAllBtn.click());

    expect(searchInput.value).toBe('');
    expect(host.querySelectorAll('article')).toHaveLength(CIVIC_GLOSSARY.length);
    expect(document.activeElement).toBe(searchInput);
  });

  it('supports keyboard-only search, Escape clearing, and arrow-key category navigation', () => {
    mount();
    const searchInput = host.querySelector('input[type="search"]');

    // Pressing "/" outside inputs focuses the search input
    pressKey(document.body, '/');
    expect(document.activeElement).toBe(searchInput);

    // Searching by acronym shows full forms and linked service guidance
    setInputValue(searchInput, 'RTI');
    expect(host.textContent).toContain('RTI — Right to Information');
    expect(host.textContent).toContain('PIO — Public Information Officer');
    expect(host.querySelector('a[href="/services/public-grievance"]')).not.toBeNull();

    // Pressing Escape inside search input clears query and keeps focus in input
    pressKey(searchInput, 'Escape');
    expect(searchInput.value).toBe('');
    expect(document.activeElement).toBe(searchInput);
    expect(host.querySelectorAll('article')).toHaveLength(CIVIC_GLOSSARY.length);

    // Arrow keys move focus across category filter buttons
    const categoryButtons = [...host.querySelectorAll('[role="group"][aria-label="Filter glossary by category"] button')];
    act(() => categoryButtons[0].focus());
    expect(document.activeElement).toBe(categoryButtons[0]);
    pressKey(categoryButtons[0], 'ArrowRight');
    expect(document.activeElement).toBe(categoryButtons[1]);
    pressKey(categoryButtons[1], 'End');
    expect(document.activeElement).toBe(categoryButtons[categoryButtons.length - 1]);
    pressKey(categoryButtons[categoryButtons.length - 1], 'Home');
    expect(document.activeElement).toBe(categoryButtons[0]);
  });
});
