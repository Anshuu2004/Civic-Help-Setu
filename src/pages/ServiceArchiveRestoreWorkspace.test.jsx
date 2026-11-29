import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceArchiveRestoreWorkspace from './ServiceArchiveRestoreWorkspace.jsx';

describe('ServiceArchiveRestoreWorkspace', () => {
  it('renders active and archived service entries with reversible controls', () => {
    const html = renderToStaticMarkup(
      <ServiceArchiveRestoreWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Birth Certificate',
            department: 'Municipal Health',
            jurisdiction: 'State',
            officialUrl: 'https://services.gov.in',
            archived: false,
          },
          {
            id: 'svc-2',
            name: 'Winter Relief Grant',
            department: 'Social Welfare',
            jurisdiction: 'State',
            archived: true,
            archiveReason: 'Seasonal cycle ended',
          },
        ]}
      />
    );

    expect(html).toContain('Reversible Service Archive &amp; Restore');
    expect(html).toContain('Archive Service');
    expect(html).toContain('Restore Service');
    expect(html).toContain('Archived (Reversible)');
  });

  it('renders empty state when no service entries are provided', () => {
    const html = renderToStaticMarkup(<ServiceArchiveRestoreWorkspace initialServices={[]} />);
    expect(html).toContain('No service entries matched your current filter.');
    expect(html).toContain('Reset Filters');
  });
});
