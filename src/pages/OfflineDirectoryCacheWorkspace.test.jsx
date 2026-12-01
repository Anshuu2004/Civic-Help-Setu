import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import OfflineDirectoryCacheWorkspace from './OfflineDirectoryCacheWorkspace.jsx';
import { clearOfflineDirectoryForTesting } from '../services/offlineServiceDirectoryCacheService.js';

describe('OfflineDirectoryCacheWorkspace', () => {
  beforeEach(() => {
    clearOfflineDirectoryForTesting();
  });
  it('renders read-only offline directory entries and controls', () => {
    const html = renderToStaticMarkup(
      <OfflineDirectoryCacheWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Birth Certificate',
            department: 'Municipal Health',
            jurisdiction: 'State',
            officialUrl: 'https://services.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Offline-Friendly Read-Only Service Directory');
    expect(html).toContain('Read-Only Snapshot');
    expect(html).toContain('Birth Certificate');
    expect(html).toContain('Sync Snapshot');
  });

  it('renders empty state when no directory entries are available', () => {
    const html = renderToStaticMarkup(<OfflineDirectoryCacheWorkspace initialServices={[]} />);
    expect(html).toContain('No cached service directory entries matched your search.');
    expect(html).toContain('Reset Filters');
  });
});
