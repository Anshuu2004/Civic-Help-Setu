import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import NearbyOffices from './NearbyOffices';
import { ToastProvider } from '../context/ToastContext';

// Polyfill window.matchMedia & geolocation for test environment
if (typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis;
}
if (!globalThis.window.matchMedia) {
  globalThis.window.matchMedia = () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}
if (!globalThis.navigator.permissions) {
  globalThis.navigator.permissions = {
    query: vi.fn().mockResolvedValue({ state: 'prompt', addEventListener: vi.fn() }),
  };
}

describe('NearbyOffices page integration (#581)', () => {
  it('renders page header, discovery filters, and permission panel with manual options', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/nearby']}>
        <ToastProvider>
          <NearbyOffices />
        </ToastProvider>
      </MemoryRouter>
    );

    expect(html).toContain('Find Nearby Public Offices &amp; Seva Kendras');
    expect(html).toContain('Find offices near you');
    expect(html).toContain('Choose State / District manually');
    expect(html).toContain('Search by locality instead');
    expect(html).toContain('Accessibility Needs Planner');
    expect(html).toContain('Visit Dossier Checklist');
    expect(html).toContain('Compare offices side by side');
    expect(html).toContain('href="/comparison"');
  });

  it('renders structured empty state when search filters return no results', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/nearby?service=xyz-unmatched-service-404']}>
        <ToastProvider>
          <NearbyOffices />
        </ToastProvider>
      </MemoryRouter>
    );

    expect(html).toContain('No Matching Civic Facilitation Centers');
    expect(html).toContain('Reset all filters');
    expect(html).toContain('Active filters narrowing these results');
  });

  it('renders the accessible view switcher with aria-pressed and role semantics (#579)', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/nearby']}>
        <ToastProvider>
          <NearbyOffices />
        </ToastProvider>
      </MemoryRouter>
    );

    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Office display view switcher"');
    expect(html).toContain('id="view-mode-split"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('id="view-mode-map"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('id="view-mode-list"');
    expect(html).toContain('aria-label="Split view showing both map and directory list"');
    expect(html).toContain('aria-label="Map only view"');
    expect(html).toContain('aria-label="Directory list only view"');
    expect(html).toContain('nearby-offices-view-switcher');
    expect(html).toContain('nearby-offices-split-view');
  });
});
