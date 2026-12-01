import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import VoterRollAssistantWorkspace from './VoterRollAssistantWorkspace';

describe('VoterRollAssistantWorkspace', () => {
  it('renders accessible headings, guidance-vs-submission notice, BLO/ERO sources, and tracker form', () => {
    const html = renderToStaticMarkup(<VoterRollAssistantWorkspace />);
    expect(html).toContain('Voter Roll Inclusion &amp; Electoral Detail Correction Assistant');
    expect(html).toContain('Guidance vs. Official Submission:');
    expect(html).toContain('Verified BLO / ERO Contact Lookup Sources');
    expect(html).toContain('Application Reference Tracker (Privacy-Preserving)');
  });
});
