import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import EmergencyHelplineModal from './EmergencyHelplineModal';
import { EMERGENCY_HELPLINES } from '../../data/emergencyHelplines';

describe('EmergencyHelplineModal Component', () => {
  it('marks every contact for review until an official source and verification date are recorded', () => {
    expect(EMERGENCY_HELPLINES.length).toBeGreaterThan(0);
    expect(EMERGENCY_HELPLINES.every((item) => (
      item.verificationStatus === 'needs-review' &&
      item.sourceUrl === null &&
      item.lastVerifiedAt === null
    ))).toBe(true);
  });

  it('renders nothing when closed', () => {
    const html = renderToStaticMarkup(
      <EmergencyHelplineModal isOpen={false} />
    );
    expect(html).toBe('');
  });

  it('renders key emergency numbers when open', () => {
    const html = renderToStaticMarkup(
      <EmergencyHelplineModal isOpen={true} />
    );

    expect(html).toContain('Civic Emergency &amp; SOS Helplines');
    expect(html).toContain('112');
    expect(html).toContain('1930');
    expect(html).toContain('National Emergency Response Support System');
    expect(html).toContain('National Cybercrime Financial Fraud Helpline');
    expect(html).toContain('Call Now');
    expect(html).toContain('tel:112');
    expect(html).toContain('tel:1930');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Needs review — details are not verified.');
    expect(html).toContain('Source: No official source recorded');
    expect(html).toContain('Last verified: Not verified');
  });
});
