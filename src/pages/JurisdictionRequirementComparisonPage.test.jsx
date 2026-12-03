import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import * as serviceCatalog from '../services/serviceCatalog';
import JurisdictionRequirementComparisonPage from './JurisdictionRequirementComparisonPage.jsx';

describe('JurisdictionRequirementComparisonPage (#1960)', () => {
  it('renders accessible side-by-side table with unknown-field markers and non-eligibility disclaimer', () => {
    const services = [
      {
        id: 'svc-a',
        name: 'Income Certificate (State A)',
        jurisdiction: { level: 'state', states: ['State A'] },
        fees: '₹50',
        documents: ['Salary slip'],
        officialSources: [{ name: 'State A Portal', url: 'https://state-a.gov.in', lastVerified: '2026-11-10' }]
      },
      {
        id: 'svc-b',
        name: 'Income Certificate (State B)',
        jurisdiction: { level: 'state', states: ['State B'] }
      }
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <JurisdictionRequirementComparisonPage
          initialServices={services}
          initialSelectedIds={['svc-a', 'svc-b']}
        />
      </MemoryRouter>
    );

    expect(html).toContain('Compare Service Requirements Across Jurisdictions');
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain('Unknown / not recorded in verified sources');
    expect(html).toContain('does not determine individual eligibility');
    expect(html).toContain('No verified document list recorded for: Income Certificate (State B)');
  });

  it('renders error recovery state when catalog loading fails', () => {
    const spy = vi.spyOn(serviceCatalog, 'getAllServices').mockImplementation(() => {
      throw new Error('Catalog load failed');
    });
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <JurisdictionRequirementComparisonPage />
      </MemoryRouter>
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Retry Loading Records');
    spy.mockRestore();
  });
});
