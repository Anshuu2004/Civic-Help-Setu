import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceRecordList from './ServiceRecordList';

const good = { type: 'helpdesk', method: 'phone', value: '1800111555', sourceUrl: 'https://example.gov.in', lastVerified: new Date().toISOString().slice(0, 10) };
const bad = { type: 'helpdesk', method: 'phone', value: 'abc', lastVerified: '' };

describe('ServiceRecordList contact review marker', () => {
  it('shows a needs-review marker only for services with contacts to review', () => {
    const html = renderToStaticMarkup(
      <ServiceRecordList onEdit={() => {}} services={[
        { id: 'a', name: 'Alpha', category: 'c', contacts: [bad] },
        { id: 'b', name: 'Beta', category: 'c', contacts: [good] },
        { id: 'c', name: 'Gamma', category: 'c' },
      ]} />
    );
    expect(html).toContain('1 contact needs review');
    expect(html.match(/needs review/g).length).toBe(2); // table row + card for Alpha only
  });

  it('shows link review status and last checked date when linkHealthRecords are provided', () => {
    const html = renderToStaticMarkup(
      <ServiceRecordList
        onEdit={() => {}}
        services={[
          { id: 'a', name: 'Alpha', category: 'c', officialSources: [{ name: 'Portal', url: 'https://alpha.gov.in/' }] },
          { id: 'b', name: 'Beta', category: 'c', officialSources: [{ name: 'Portal', url: 'https://beta.gov.in/' }] },
          { id: 'c', name: 'Gamma', category: 'c' },
        ]}
        linkHealthRecords={{
          'a:https://alpha.gov.in/': { reviewStatus: 'verified', status: 'reachable', lastCheckedAt: '2026-11-10T10:00:00Z' },
          'b:https://beta.gov.in/': { reviewStatus: 'needs-review', status: 'unavailable', lastCheckedAt: '2026-11-11T10:00:00Z' },
        }}
      />
    );
    expect(html).toContain('Links: verified');
    expect(html).toContain('Links: needs-review');
    expect(html).toContain('Checked');
  });
});
