import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import BirthDeathCorrectionWorkspace from './BirthDeathCorrectionWorkspace';

describe('BirthDeathCorrectionWorkspace', () => {
  it('renders accessible headings, legal-review disclaimer, registrar provenance, and chronology builder', () => {
    const html = renderToStaticMarkup(<BirthDeathCorrectionWorkspace />);
    expect(html).toContain('Birth &amp; Death Record Correction Case Builder');
    expect(html).toContain('Legal-Review Disclaimer:');
    expect(html).toContain('Official Registrar Provenance:');
    expect(html).toContain('Event &amp; Filing Chronology');
  });
});
