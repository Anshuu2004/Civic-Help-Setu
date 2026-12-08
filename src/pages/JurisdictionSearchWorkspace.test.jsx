import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import JurisdictionSearchWorkspace from './JurisdictionSearchWorkspace.jsx';

describe('JurisdictionSearchWorkspace', () => {
  it('renders jurisdiction filters, results, and match rationale', () => {
    const html = renderToStaticMarkup(
      <JurisdictionSearchWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Birth Certificate',
            department: 'Health',
            jurisdiction: { level: 'state', state: 'Maharashtra' },
            officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
            lastVerified: '2026-10-01',
          },
        ]}
      />
    );

    expect(html).toContain('Jurisdiction-Aware Service Search &amp; Filtering');
    expect(html).toContain('Birth Certificate');
    expect(html).toContain('State / UT: Maharashtra');
    expect(html).toContain('Save State Preference');
  });

  it('renders empty state when no services match', () => {
    const html = renderToStaticMarkup(<JurisdictionSearchWorkspace initialServices={[]} />);
    expect(html).toContain('No civic services matched your jurisdiction filters.');
    expect(html).toContain('Reset Filters');
  });
});
