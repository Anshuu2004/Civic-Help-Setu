import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ContentFreshnessBadge from './ContentFreshnessBadge.jsx';

describe('ContentFreshnessBadge (#1946)', () => {
  it('renders clear status label and recorded review date for overdue and missing-date states', () => {
    const overdueHtml = renderToStaticMarkup(
      <ContentFreshnessBadge
        service={{ id: 'svc-1', lastReviewedAt: '2026-01-01' }}
        now="2026-12-01"
      />
    );
    expect(overdueHtml).toContain('Review overdue');
    expect(overdueHtml).toContain('2026-01-01');

    const missingHtml = renderToStaticMarkup(
      <ContentFreshnessBadge service={{ id: 'svc-2' }} now="2026-12-01" />
    );
    expect(missingHtml).toContain('Review date not recorded');
    expect(missingHtml).toContain('Not recorded');
  });
});
