import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import UtilityOutageAssistanceWorkspace from './UtilityOutageAssistanceWorkspace';

describe('UtilityOutageAssistanceWorkspace', () => {
  it('renders accessible headings, emergency vs routine separation, and outage observation form', () => {
    const html = renderToStaticMarkup(<UtilityOutageAssistanceWorkspace />);
    expect(html).toContain('Civic Utility Outage Assistance Pathway');
    expect(html).toContain('Safety Notice (For Hazards)');
    expect(html).toContain('Official Reporting &amp; Support Channels');
    expect(html).toContain('Report Locality Outage Observation (Human-Reviewed)');
  });
});
