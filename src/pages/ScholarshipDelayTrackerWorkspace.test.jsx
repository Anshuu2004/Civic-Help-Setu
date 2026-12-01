import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ScholarshipDelayTrackerWorkspace from './ScholarshipDelayTrackerWorkspace';

describe('ScholarshipDelayTrackerWorkspace', () => {
  it('renders accessible headings, scheme provenance, unverified user-entry form, and timeline', () => {
    const html = renderToStaticMarkup(<ScholarshipDelayTrackerWorkspace />);
    expect(html).toContain('Scholarship Disbursement Delay &amp; Appeal Tracker');
    expect(html).toContain('Official Scheme Provenance:');
    expect(html).toContain('Record Application Stage &amp; Evidence (User-Entered / Unverified)');
    expect(html).toContain('Recorded Stage Timeline &amp; Delay Calculation');
  });
});
