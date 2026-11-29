import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CatalogChangeReasonWorkspace from './CatalogChangeReasonWorkspace.jsx';

describe('CatalogChangeReasonWorkspace', () => {
  it('renders accessible change-reason form and service selector', () => {
    const html = renderToStaticMarkup(
      <CatalogChangeReasonWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Income Certificate',
            department: 'Revenue',
            jurisdiction: 'State',
            officialUrl: 'https://edistrict.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Admin Change-Reason for Catalog Updates');
    expect(html).toContain('Income Certificate');
    expect(html).toContain('Change-reason category');
    expect(html).toContain('Save Catalog Update &amp; Change Reason');
  });

  it('renders empty state when no catalog services exist', () => {
    const html = renderToStaticMarkup(<CatalogChangeReasonWorkspace initialServices={[]} />);
    expect(html).toContain('No catalog services available to update.');
  });
});
