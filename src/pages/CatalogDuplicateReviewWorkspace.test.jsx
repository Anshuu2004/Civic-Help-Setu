import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CatalogDuplicateReviewWorkspace from './CatalogDuplicateReviewWorkspace.jsx';

describe('CatalogDuplicateReviewWorkspace', () => {
  it('renders candidate pairs and accessible review controls', () => {
    const html = renderToStaticMarkup(
      <CatalogDuplicateReviewWorkspace
        initialServices={[
          {
            id: 's1',
            name: 'Ration Card Renewal',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
          },
          {
            id: 's2',
            name: 'Ration Card Renewal Online',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Service Catalog Duplicate-Candidate Review Tool');
    expect(html).toContain('Confirm Duplicate');
    expect(html).toContain('Mark Distinct');
    expect(html).toContain('Recommended canonical record');
  });

  it('renders empty state when no duplicate candidates match', () => {
    const html = renderToStaticMarkup(
      <CatalogDuplicateReviewWorkspace
        initialServices={[
          {
            id: 's1',
            name: 'Passport Renewal',
            department: 'External Affairs',
            jurisdiction: 'National',
          },
        ]}
      />
    );

    expect(html).toContain('No duplicate candidates matched your current threshold or filters.');
    expect(html).toContain('Reset Filters');
  });
});
