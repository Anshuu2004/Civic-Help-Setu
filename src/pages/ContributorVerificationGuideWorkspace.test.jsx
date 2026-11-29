import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ContributorVerificationGuideWorkspace from './ContributorVerificationGuideWorkspace.jsx';

describe('ContributorVerificationGuideWorkspace', () => {
  it('renders verification standards checklist and pre-flight submission validator', () => {
    const html = renderToStaticMarkup(<ContributorVerificationGuideWorkspace />);
    expect(html).toContain('Contributor Guide: Service Data Verification');
    expect(html).toContain('Verification Standards');
    expect(html).toContain('Use an Official HTTPS Government Source');
    expect(html).toContain('Validate Citation Readiness');
  });
});
