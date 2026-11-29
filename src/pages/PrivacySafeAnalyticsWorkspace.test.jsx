import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import PrivacySafeAnalyticsWorkspace from './PrivacySafeAnalyticsWorkspace.jsx';

describe('PrivacySafeAnalyticsWorkspace', () => {
  it('renders accessible consent toggle, allowlisted event form, and k-anonymity summary', () => {
    const html = renderToStaticMarkup(<PrivacySafeAnalyticsWorkspace actorId="analyst-ssr" role="analyst" />);
    expect(html).toContain('Privacy-Safe Feature Usage Analytics');
    expect(html).toContain('Opt in to privacy-safe analytics');
    expect(html).toContain('k-anonymity threshold: 5');
    expect(html).toContain('Retry / Refresh Summary');
  });
});
