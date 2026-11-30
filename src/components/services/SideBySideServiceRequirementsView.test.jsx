import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SideBySideServiceRequirementsView from './SideBySideServiceRequirementsView';

describe('SideBySideServiceRequirementsView (#1520)', () => {
  const mockServices = [
    {
      id: 'srv-1',
      name: 'Ration Card New Issuance',
      department: 'Food & Civil Supplies',
      processingDays: 15,
      fee: 25,
      officialSourceUrl: 'https://fcs.gov.in',
      lastVerifiedDate: '2026-11-20',
      documents: ['Aadhaar Copy', 'Electricity Bill', 'Income Certificate']
    },
    {
      id: 'srv-2',
      name: 'Income Certificate',
      department: 'Revenue Department',
      processingDays: 7,
      fee: 50,
      officialSourceUrl: 'https://edistrict.gov.in',
      lastVerifiedDate: '2026-11-22',
      documents: ['Salary Slip', 'Electricity Bill']
    }
  ];

  it('renders side-by-side comparison matrix with statutory SLA, fees, and sources', () => {
    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={mockServices} />
    );

    expect(html).toContain('Side-by-Side Service Comparison');
    expect(html).toContain('Ration Card New Issuance');
    expect(html).toContain('Income Certificate');
    expect(html).toContain('15 working days');
    expect(html).toContain('7 working days');
    expect(html).toContain('₹25');
    expect(html).toContain('₹50');
    expect(html).toContain('Electricity Bill');
  });

  it('renders empty prompt when fewer than 2 services are provided', () => {
    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={[mockServices[0]]} />
    );

    expect(html).toContain('Select at least 2 services to compare');
  });
});
