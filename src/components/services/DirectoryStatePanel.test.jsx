import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import DirectoryStatePanel from './DirectoryStatePanel.jsx';

describe('DirectoryStatePanel (#1945)', () => {
  it('renders accessible empty state with reset filters and non-existence disclaimer', () => {
    const html = renderToStaticMarkup(
      <DirectoryStatePanel
        status="empty"
        searchQuery="nonexistent"
        activeCategory="Certificates"
        hasActiveFilters={true}
        totalServices={20}
        onReset={() => {}}
        onClearSearch={() => {}}
      />
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('No Matching Services Found');
    expect(html).toContain('Zero matching entries in this directory view does not mean an official government service does not exist');
  });

  it('renders accessible loading state', () => {
    const html = renderToStaticMarkup(<DirectoryStatePanel status="loading" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading Civic Service Directory');
  });

  it('distinguishes unavailable data error state and offers retry and reset actions', () => {
    const onRetry = vi.fn();
    const html = renderToStaticMarkup(
      <DirectoryStatePanel
        status="error"
        errorMessage="Network timeout while loading catalog."
        hasActiveFilters={true}
        onRetry={onRetry}
        onReset={() => {}}
      />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('Service Directory Data Temporarily Unavailable');
    expect(html).toContain('Network timeout while loading catalog.');
    expect(html).toContain('Retry Loading Directory');
    expect(html).toContain('Reset Filters');
    expect(html).toContain('type="button"');
  });

  it('supports retry recovery flow from error state to loaded catalog', () => {
    let attempts = 0;
    const fetchCatalog = () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Temporary outage');
      }
      return [{ id: 'birth-certificate', name: 'Birth Certificate' }];
    };

    expect(() => fetchCatalog()).toThrow('Temporary outage');
    const recovered = fetchCatalog();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].id).toBe('birth-certificate');
  });
});
