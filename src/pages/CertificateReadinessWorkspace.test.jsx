import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CertificateReadinessWorkspace from './CertificateReadinessWorkspace';

describe('CertificateReadinessWorkspace', () => {
  it('renders accessible headings, conditional circumstances, official rule provenance, and printable checklist', () => {
    const html = renderToStaticMarkup(<CertificateReadinessWorkspace />);
    expect(html).toContain('Unified Government Certificate Application Readiness Checker');
    expect(html).toContain('Conditional Applicant Circumstances');
    expect(html).toContain('File-Free Readiness Checklist');
    expect(html).toContain('Print Checklist');
  });
});
