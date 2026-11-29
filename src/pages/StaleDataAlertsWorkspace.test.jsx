import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import StaleDataAlertsWorkspace from './StaleDataAlertsWorkspace.jsx';

describe('StaleDataAlertsWorkspace', () => {
  it('renders accessible verification window controls, stale alerts, and citizen tips section', () => {
    const html = renderToStaticMarkup(<StaleDataAlertsWorkspace actorId="maint-ssr" role="maintainer" />);
    expect(html).toContain('Stale-Data Alerts');
    expect(html).toContain('Verification Window Configuration (Official Record)');
    expect(html).toContain('Citizen-Reported Staleness Tips (Unverified)');
    expect(html).toContain('Retry / Refresh Scan');
  });
});
