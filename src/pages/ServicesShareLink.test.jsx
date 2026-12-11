// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import { getAllServices } from '../services/serviceCatalog';
import { PERSONAL_DETAILS_NOTICE } from '../services/directoryShareLinkService';
import Services from './Services';

// Same isolation as ServicesUrlParams.test.jsx: no auth provider, and the heavy modals are not
// part of what these tests look at.
vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(() => ({ isClerkConfigured: false })),
}));
vi.mock('../components/services/RtiBuilderModal', () => ({ default: () => null }));
vi.mock('../components/grievance/GrievanceClassificationRouterModal', () => ({ default: () => null }));
vi.mock('../components/services/ServiceComparisonModal', () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
const probe = { location: null };

// Records the router location after each render, so a test can read the address bar.
const LocationProbe = () => {
  const current = useLocation();
  useEffect(() => {
    probe.location = current;
  }, [current]);
  return null;
};

const mount = (url) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <LanguageProvider>
          <Services />
          <LocationProbe />
        </LanguageProvider>
      </MemoryRouter>
    )
  );
};
const unmount = () => {
  act(() => root.unmount());
  host.remove();
  root = null;
};

const searchBox = () => host.querySelector('input[aria-label="Search public services"]');
const eligibilityBox = () => host.querySelector('#service-eligibility-filter');
const sortSelect = () => host.querySelector('#directory-sort-select');
const shareButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Copy Shareable Link'));
const shareStatus = () => host.querySelector('.dir-share [role="status"]');
const noticeShown = () => [...host.querySelectorAll('[role="status"]')].some((el) => el.textContent === PERSONAL_DETAILS_NOTICE);

// Types into a React-controlled input the way a browser does.
const type = (input, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const params = () => new URLSearchParams(probe.location.search);

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

afterEach(() => {
  if (root) unmount();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  vi.restoreAllMocks();
});

describe('Services directory share link (#1964)', () => {
  it('copies a link that restores the same search, category and sort', async () => {
    const category = getAllServices()[0].category;
    mount(`/services?q=Aadhaar&cat=${encodeURIComponent(category)}&sort=name-asc`);

    await act(async () => shareButton().click());
    const copied = navigator.clipboard.writeText.mock.calls[0][0];
    const link = new URL(copied);
    expect(link.origin).toBe(window.location.origin);
    expect(link.pathname).toBe('/services');
    expect(link.searchParams.get('q')).toBe('Aadhaar');
    expect(link.searchParams.get('cat')).toBe(category);
    expect(link.searchParams.get('sort')).toBe('name-asc');
    expect(shareStatus().textContent).toContain('Link copied');

    unmount();
    mount(`${link.pathname}${link.search}`);
    expect(searchBox().value).toBe('Aadhaar');
    expect(sortSelect().value).toBe('name-asc');
    expect(params().get('cat')).toBe(category);
  });

  it('leaves the eligibility text out of the link and says so', async () => {
    mount('/services?elig=widow&sort=name-asc');
    await act(async () => shareButton().click());
    const link = new URL(navigator.clipboard.writeText.mock.calls[0][0]);
    expect(link.searchParams.has('elig')).toBe(false);
    expect(link.searchParams.get('sort')).toBe('name-asc');
    expect(shareStatus().textContent).toContain('the eligibility text');
  });

  it('shows the link in a field when the clipboard is blocked', async () => {
    navigator.clipboard.writeText.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    mount('/services?sort=name-asc');
    await act(async () => shareButton().click());
    const field = host.querySelector('.dir-share input[readonly]');
    expect(new URL(field.value).searchParams.get('sort')).toBe('name-asc');
    expect(document.activeElement).toBe(field);
  });
});

describe('Services directory keeps personal details out of the address bar (#1964)', () => {
  it('refuses an ID number typed into the search box and explains why', () => {
    mount('/services');
    type(searchBox(), '1234 5678 9012');
    expect(params().has('q')).toBe(false);
    expect(searchBox().value).toBe('');
    expect(noticeShown()).toBe(true);

    type(searchBox(), 'Aadhaar');
    expect(params().get('q')).toBe('Aadhaar');
    expect(noticeShown()).toBe(false);
  });

  it('keeps the earlier search when personal details are pasted after it', () => {
    mount('/services?q=pension');
    type(searchBox(), 'pension case no 4455');
    expect(params().get('q')).toBe('pension');
    expect(searchBox().value).toBe('pension');
    expect(noticeShown()).toBe(true);
  });

  it('refuses personal details in the eligibility box too', () => {
    mount('/services');
    type(eligibilityBox(), 'call me 9876543210');
    expect(params().has('elig')).toBe(false);
    expect(noticeShown()).toBe(true);

    type(eligibilityBox(), 'widow');
    expect(params().get('elig')).toBe('widow');
    expect(noticeShown()).toBe(false);
  });

  it('clears the notice when the filters are reset', () => {
    mount('/services?cat=All&sort=name-asc');
    type(searchBox(), 'otp 482913');
    expect(noticeShown()).toBe(true);
    const reset = [...host.querySelectorAll('button')].find((b) => /reset/i.test(b.textContent));
    act(() => reset.click());
    expect(noticeShown()).toBe(false);
  });
});
