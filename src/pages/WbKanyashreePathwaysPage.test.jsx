import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WbKanyashreePathwaysPage from './WbKanyashreePathwaysPage.jsx';

describe('WbKanyashreePathwaysPage (#2225)', () => {
  it('renders accessible English and Bengali K1/K2/K3 guidance, scheme separation, and printable checklist', () => {
    const enHtml = renderToStaticMarkup(<WbKanyashreePathwaysPage initialLanguage="en" />);
    expect(enHtml).toContain('Kanyashree K1 / K2 / K3 Pathways');
    expect(enHtml).toContain('https://www.wbkanyashree.gov.in');
    expect(enHtml).toContain('https://svmcm.wbhed.gov.in');
    expect(enHtml).toContain('does not guarantee automatic qualification');
    expect(enHtml).toContain('Scholarships');
    expect(enHtml).toContain('Fee Concessions');
    expect(enHtml).toContain('Print Checklist');

    const bnHtml = renderToStaticMarkup(<WbKanyashreePathwaysPage initialLanguage="bn" />);
    expect(bnHtml).toContain('অবিবাহিত ছাত্রীদের');
    expect(bnHtml).toContain('aria-pressed="true"');
  });
});
