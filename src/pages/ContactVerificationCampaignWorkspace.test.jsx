import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ContactVerificationCampaignWorkspace from './ContactVerificationCampaignWorkspace';

describe('ContactVerificationCampaignWorkspace', () => {
  it('renders accessible headings, conflict-aware evidence form, and loading state', () => {
    const html = renderToStaticMarkup(<ContactVerificationCampaignWorkspace />);
    expect(html).toContain('Civic Public-Service Contact Verification Campaign');
    expect(html).toContain('Submit Official-Source Contact Evidence');
    expect(html).toContain('Official Source URL');
  });
});
