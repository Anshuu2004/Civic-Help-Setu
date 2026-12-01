import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PropertyTaxObjectionWorkspace from './PropertyTaxObjectionWorkspace';

describe('PropertyTaxObjectionWorkspace', () => {
  it('renders accessible headings, municipality provenance selector, and assessment form', () => {
    const html = renderToStaticMarkup(<PropertyTaxObjectionWorkspace />);
    expect(html).toContain('Property-Tax Assessment Objection &amp; Rebate Calculator');
    expect(html).toContain('Municipality / Urban Local Body');
    expect(html).toContain('Enter Assessment Details (Citizen-Entered Values)');
    expect(html).toContain('Calculate Breakdown &amp; Generate Objection Dossier');
  });
});
