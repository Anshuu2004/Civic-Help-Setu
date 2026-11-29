import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import CatalogCompletenessWorkspace from './CatalogCompletenessWorkspace.jsx';

describe('CatalogCompletenessWorkspace', () => {
  it('renders accessible completeness summary, tier filter, and retry button', () => {
    const html = renderToStaticMarkup(<CatalogCompletenessWorkspace />);
    expect(html).toContain('Explainable Catalog Completeness Score');
    expect(html).toContain('Average Score:');
    expect(html).toContain('Tier Filter:');
    expect(html).toContain('Retry / Refresh Score');
  });
});
