import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WasteCollectionReliabilityWorkspace from './WasteCollectionReliabilityWorkspace';

describe('WasteCollectionReliabilityWorkspace', () => {
  it('renders accessible headings, schedule vs cluster sections, and missed-pickup form', () => {
    const html = renderToStaticMarkup(<WasteCollectionReliabilityWorkspace />);
    expect(html).toContain('Household Waste Collection Missed-Pickup Reliability Tracker');
    expect(html).toContain('Filter by Ward');
    expect(html).toContain('Loading ward collection schedules and reliability metrics...');
    expect(html).toContain('Report a Missed Household Waste Pickup');
  });
});
