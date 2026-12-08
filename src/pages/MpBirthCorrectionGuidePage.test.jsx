import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import MpBirthCorrectionGuidePage from './MpBirthCorrectionGuidePage.jsx';

describe('MpBirthCorrectionGuidePage (#2107)', () => {
  it('renders official MP sources, conditional documents, disclaimer, and delayed-registration distinction', () => {
    const html = renderToStaticMarkup(<MpBirthCorrectionGuidePage />);
    expect(html).toContain('Madhya Pradesh Birth Registration Correction Guide');
    expect(html).toContain('https://www.mpenagarpalika.gov.in');
    expect(html).toContain('https://crsorgi.gov.in');
    expect(html).toContain('Locality-specific / unverified');
    expect(html).toContain('does not submit applications');
    expect(html).toContain('Delayed Registration, Section 13');

    const delayedHtml = renderToStaticMarkup(<MpBirthCorrectionGuidePage initialHasExisting={false} />);
    expect(delayedHtml).toContain('Delayed Registration Required (Section 13)');

    const blockedHtml = renderToStaticMarkup(
      <MpBirthCorrectionGuidePage initialNote="Aadhaar 1234 5678 9012" />
    );
    expect(blockedHtml).toContain('role="alert"');
    expect(blockedHtml).toContain('Input Blocked for Privacy / Validation');
  });
});

