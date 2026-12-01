import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PensionLifeCertificateWorkspace from './PensionLifeCertificateWorkspace';

describe('PensionLifeCertificateWorkspace', () => {
  it('renders large-text toggle, never-submitted boundary, proxy guidance, and completion checklist', () => {
    const html = renderToStaticMarkup(<PensionLifeCertificateWorkspace />);
    expect(html).toContain('Pension Life-Certificate &amp; Annual Verification Navigator');
    expect(html).toContain('Large Text Mode (Accessible)');
    expect(html).toContain('Civic Help Setu never submits your Life Certificate');
    expect(html).toContain('Proxy / Helper Guidance &amp; Completion Checklist');
  });
});
