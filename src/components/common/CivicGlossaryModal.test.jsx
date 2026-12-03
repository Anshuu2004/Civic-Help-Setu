// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import CivicGlossaryModal from './CivicGlossaryModal.jsx';
import { LanguageProvider } from '../../context/LanguageContext.jsx';
import { ToastProvider } from '../../context/ToastContext.jsx';
import { ThemeProvider } from '../../context/ThemeContext.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;

const mountModal = (props = {}) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <MemoryRouter>
        <ToastProvider>
          <ThemeProvider>
            <LanguageProvider>
              <CivicGlossaryModal isOpen={true} onClose={props.onClose || (() => {})} />
            </LanguageProvider>
          </ThemeProvider>
        </ToastProvider>
      </MemoryRouter>
    );
  });
};

const setInputValue = (el, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

const pressKey = (target, key) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
});

afterEach(() => {
  if (root) {
    act(() => root.unmount());
    host.remove();
    root = null;
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('CivicGlossaryModal (#1939)', () => {
  it('renders category filters, acronym full forms, verification flags, service links, and non-legal-advice notice', () => {
    mountModal();
    const text = host.textContent;
    expect(text).toContain('Not legal advice:');
    expect(text).toContain('All categories');
    expect(text).toContain('EC — Encumbrance Certificate');
    expect(text).toContain('Needs verification');
    expect(host.querySelector('a[href="/services/birth-certificate"]')).not.toBeNull();
  });

  it('handles unmatched search, Escape to clear search first, and Escape to close when empty', () => {
    const onClose = vi.fn();
    mountModal({ onClose });

    const searchInput = host.querySelector('input[aria-label="Search glossary terms"]');
    setInputValue(searchInput, 'unmatched_query_999');
    expect(host.textContent).toContain('No verified definition found for "unmatched_query_999"');
    expect(host.textContent).toContain('does not invent automated or AI legal advice');

    // First Escape clears the non-empty search box without closing the modal
    pressKey(searchInput, 'Escape');
    expect(searchInput.value).toBe('');
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape on empty search closes the modal
    pressKey(window, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
