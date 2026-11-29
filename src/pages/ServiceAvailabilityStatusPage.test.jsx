import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ServiceAvailabilityStatusPage from './ServiceAvailabilityStatusPage.jsx';

describe('ServiceAvailabilityStatusPage', () => {
  it('renders accessible status overview, core services, and distinct citizen signals section', () => {
    const html = renderToStaticMarkup(<ServiceAvailabilityStatusPage actorId="citizen-ssr" />);
    expect(html).toContain('Civic Help Setu Service Availability Status');
    expect(html).toContain('Overall Status: All Systems Operational');
    expect(html).toContain('Core Services (Official Record)');
    expect(html).toContain('Citizen-Reported Availability Signals (Unverified)');
    expect(html).toContain('Retry / Refresh Status');
  });
});

