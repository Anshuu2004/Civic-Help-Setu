import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import UdidJourneyNavigatorWorkspace from './UdidJourneyNavigatorWorkspace';

describe('UdidJourneyNavigatorWorkspace', () => {
  it('renders accessible headings, no-diagnosis disclaimer, checklists, and privacy-safe diary', () => {
    const html = renderToStaticMarkup(<UdidJourneyNavigatorWorkspace />);
    expect(html).toContain('Disability Certificate &amp; UDID Journey Navigator');
    expect(html).toContain('No Diagnosis or Eligibility Inference:');
    expect(html).toContain('Appointment &amp; Document Checklist');
    expect(html).toContain('Privacy-Safe Status Diary');
  });
});
