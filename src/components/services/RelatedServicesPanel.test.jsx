import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import * as serviceCatalog from '../../services/serviceCatalog';
import RelatedServicesPanel from './RelatedServicesPanel.jsx';

describe('RelatedServicesPanel (#1972)', () => {
  it('renders accessible related-services cards with working links and non-inference disclaimer', () => {
    const current = {
      id: 'birth-certificate',
      name: 'Birth Certificate',
      category: 'Certificates',
      relatedServiceIds: ['income-certificate']
    };
    const allServices = [
      current,
      {
        id: 'income-certificate',
        name: 'Income Certificate',
        category: 'Certificates',
        shortDescription: 'Apply for an official income certificate.'
      }
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RelatedServicesPanel currentService={current} allServices={allServices} />
      </MemoryRouter>
    );

    expect(html).toContain('Related Civic Services');
    expect(html).toContain('Maintainer-curated related guide');
    expect(html).toContain('Income Certificate');
    expect(html).toContain('href="/services/income-certificate"');
    expect(html).toContain('They do not imply eligibility or that one service is required for another.');
  });

  it('degrades gracefully when no related services exist or catalog loading fails', () => {
    const emptyHtml = renderToStaticMarkup(
      <MemoryRouter>
        <RelatedServicesPanel currentService={{ id: 'only', name: 'Only' }} allServices={[{ id: 'only', name: 'Only' }]} />
      </MemoryRouter>
    );
    expect(emptyHtml).toBe('');

    const spy = vi.spyOn(serviceCatalog, 'getAllServices').mockImplementation(() => {
      throw new Error('Catalog unavailable');
    });
    const failedHtml = renderToStaticMarkup(
      <MemoryRouter>
        <RelatedServicesPanel currentService={{ id: 'birth-certificate', name: 'Birth Certificate' }} />
      </MemoryRouter>
    );
    expect(failedHtml).toBe('');
    spy.mockRestore();
  });
});
