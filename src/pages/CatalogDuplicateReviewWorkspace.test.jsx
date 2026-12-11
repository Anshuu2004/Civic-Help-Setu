import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CatalogDuplicateReviewWorkspace from './CatalogDuplicateReviewWorkspace.jsx';

// The workspace reads the reviewer from the signed-in account (#1973).
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user_admin', role: 'admin', username: 'Test Admin' } }),
}));

describe('CatalogDuplicateReviewWorkspace', () => {
  it('renders candidate pairs, side-by-side field comparison, and merge/dismiss controls', () => {
    const html = renderToStaticMarkup(
      <CatalogDuplicateReviewWorkspace
        initialServices={[
          {
            id: 's1',
            serviceCode: 'RC-01',
            name: 'Ration Card Renewal',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
            attribution: 'NFSA Portal',
          },
          {
            id: 's2',
            serviceCode: 'RC-01',
            name: 'Ration Card Renewal Online',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
            attribution: 'State Civil Supplies',
          },
        ]}
      />
    );

    expect(html).toContain('Service Catalog Duplicate-Candidate Review Tool');
    expect(html).toContain('Identifier match: serviceCode');
    expect(html).toContain('Preview Merge &amp; Attribution');
    expect(html).toContain('Confirm Duplicate');
    expect(html).toContain('Mark Distinct');
    expect(html).toContain('Recommended canonical record');
    expect(html).toContain('Source Attribution');
  });

  it('renders missing stable ID warning for duplicate candidates without IDs', () => {
    const html = renderToStaticMarkup(
      <CatalogDuplicateReviewWorkspace
        initialServices={[
          {
            name: 'Ration Card Renewal',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
          },
          {
            name: 'Ration Card Renewal Online',
            department: 'Food & Civil Supplies',
            jurisdiction: 'State',
            officialUrl: 'https://nfsa.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Missing stable ID warning');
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
