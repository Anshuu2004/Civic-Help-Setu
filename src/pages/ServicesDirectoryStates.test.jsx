// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import * as serviceCatalog from '../services/serviceCatalog';
import * as diagnostics from '../utils/diagnostics';
import Services from './Services';

// Same isolation as ServicesUrlParams.test.jsx. The comparison tray reads the catalogue on its own;
// it is stubbed so that a simulated failure hits only the directory load.
vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(() => ({ isClerkConfigured: false })),
}));
vi.mock('../components/services/RtiBuilderModal', () => ({ default: () => null }));
vi.mock('../components/grievance/GrievanceClassificationRouterModal', () => ({ default: () => null }));
vi.mock('../components/services/ServiceComparisonModal', () => ({ default: () => null }));
vi.mock('../services/comparisonService', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, comparisonService: { ...actual.comparisonService, getComparedServices: () => [] } };
});

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;

const RAW_ERROR = 'Unexpected token < in JSON at position 0 (citizen@example.com, 1234 5678 9012)';

const mount = (url = '/services') => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <LanguageProvider>
          <Services />
        </LanguageProvider>
      </MemoryRouter>
    )
  );
};

const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const errorPanel = () => host.querySelector('[role="alert"]');
const results = () => host.querySelector('[role="region"][aria-label="Service directory results"]');
const cardCount = () => results().querySelectorAll('a[href^="/services/"]').length;
const announcement = () =>
  [...host.querySelectorAll('p.sr-only[role="status"]')].map((p) => p.textContent).join(' | ');
const failingLoad = () => {
  throw new Error(RAW_ERROR);
};

let catalogSpy;
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(diagnostics, 'logDiagnostic').mockImplementation(() => {});
  catalogSpy = vi.spyOn(serviceCatalog, 'getAllServices');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('Services directory error state and retry (#1965)', () => {
  it('shows a plain error without the exception text, then recovers on Retry', () => {
    catalogSpy.mockImplementationOnce(failingLoad);
    mount();

    expect(errorPanel()).not.toBeNull();
    expect(errorPanel().textContent).toContain('does not mean no government services exist');
    expect(host.textContent).not.toContain('Unexpected token');
    expect(host.textContent).not.toContain('citizen@example.com');
    expect(diagnostics.logDiagnostic).toHaveBeenCalledWith('Service directory failed to load', expect.any(Error));

    const retry = button('Retry Loading Directory');
    retry.focus();
    act(() => retry.click());

    expect(errorPanel()).toBeNull();
    expect(cardCount()).toBeGreaterThan(0);
    expect(announcement()).toMatch(/Loaded \d+ civic services\./);
    // The Retry button is gone, so focus moves to the results rather than the top of the page.
    expect(document.activeElement).toBe(results());
  });

  it('announces every failed retry and keeps focus on the Retry button', () => {
    catalogSpy.mockImplementation(failingLoad);
    mount();

    const retry = button('Retry Loading Directory');
    retry.focus();
    act(() => retry.click());
    const first = announcement();
    expect(first).toContain('retry 1');
    expect(document.activeElement).toBe(button('Retry Loading Directory'));

    act(() => button('Retry Loading Directory').click());
    expect(announcement()).toContain('retry 2');
    expect(announcement()).not.toBe(first);
    expect(errorPanel()).not.toBeNull();
    expect(host.textContent).not.toContain('Unexpected token');

    catalogSpy.mockRestore();
    act(() => button('Retry Loading Directory').click());
    expect(errorPanel()).toBeNull();
    expect(cardCount()).toBeGreaterThan(0);
  });

  it('offers Reset Filters in the error state only when filters are active', () => {
    catalogSpy.mockImplementationOnce(failingLoad);
    mount('/services?mode=Online');
    expect(button('Reset Filters')).toBeTruthy();
    act(() => root.unmount());
    host.remove();

    catalogSpy.mockImplementationOnce(failingLoad);
    mount('/services');
    expect(button('Reset Filters')).toBeUndefined();
  });
});

describe('Services directory empty state (#1965)', () => {
  it('says no results is not proof that no service exists, and Clear search brings the list back', () => {
    mount('/services?q=zzqxv');
    expect(cardCount()).toBe(0);
    expect(results().textContent).toContain('does not mean an official government service does not exist');
    act(() => button('Clear search').click());
    expect(cardCount()).toBeGreaterThan(0);
  });

  it('resets filters from the empty state and announces it', () => {
    mount('/services?q=zzqxv&mode=Online');
    expect(cardCount()).toBe(0);
    act(() => button('Reset all filters').click());
    expect(cardCount()).toBeGreaterThan(0);
    expect(announcement()).toContain('All directory filters reset.');
  });
});
