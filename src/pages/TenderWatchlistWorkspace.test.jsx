import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import TenderWatchlistWorkspace from './TenderWatchlistWorkspace.jsx';

describe('TenderWatchlistWorkspace', () => {
  it('renders monitored tenders, watch button, and corrigendum form', () => {
    const html = renderToStaticMarkup(<TenderWatchlistWorkspace />);

    expect(html).toContain('Public Procurement &amp; Tender Change Watchlist');
    expect(html).toContain('Watch Tender Changes');
    expect(html).toContain('Record Official Corrigendum (Staff Only)');
  });

  it('renders empty state when no tenders match', () => {
    const html = renderToStaticMarkup(<TenderWatchlistWorkspace initialTenders={[]} />);
    expect(html).toContain('No tenders matched your watchlist filters.');
    expect(html).toContain('Reset Filters');
  });
});
