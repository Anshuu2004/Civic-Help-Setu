import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import StaleServiceReviewQueueWorkspace from './StaleServiceReviewQueueWorkspace.jsx';

describe('StaleServiceReviewQueueWorkspace', () => {
  it('renders prioritized stale records and accessible review actions', () => {
    const html = renderToStaticMarkup(
      <StaleServiceReviewQueueWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Voter ID Correction',
            department: 'Election Commission',
            jurisdiction: 'National',
            lastVerified: '2024-01-01',
            officialUrl: 'https://voters.eci.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Admin Review Queue for Stale Service Records');
    expect(html).toContain('Voter ID Correction');
    expect(html).toContain('Mark Reverified');
    expect(html).toContain('Flag Needs Update');
  });

  it('renders empty state when all services are fresh', () => {
    const html = renderToStaticMarkup(
      <StaleServiceReviewQueueWorkspace
        initialServices={[
          {
            id: 'svc-fresh',
            name: 'Fresh Service',
            department: 'Dept',
            jurisdiction: 'National',
            lastVerified: new Date().toISOString().split('T')[0],
            officialUrl: 'https://india.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('No stale service records matched your current filters.');
    expect(html).toContain('Reset Filters');
  });
});
