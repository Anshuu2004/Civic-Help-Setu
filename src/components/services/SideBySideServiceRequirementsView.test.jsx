import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SideBySideServiceRequirementsView from './SideBySideServiceRequirementsView';

describe('SideBySideServiceRequirementsView (#1520, #1940)', () => {
  const mockServices = [
    {
      id: 'srv-1',
      name: 'Ration Card New Issuance',
      department: 'Food & Civil Supplies',
      jurisdiction: { level: 'state', states: ['Uttar Pradesh'], districts: [], localBody: '' },
      processingDays: 15,
      fee: 25,
      officialSourceUrl: 'https://fcs.gov.in',
      officialSourceTitle: 'UP FCS Portal',
      lastVerifiedDate: '2026-11-20',
      documents: ['Aadhaar Copy', 'Electricity Bill', 'Income Certificate'],
    },
    {
      id: 'srv-2',
      name: 'Income Certificate',
      department: 'Revenue Department',
      jurisdiction: { level: 'district', states: ['Tamil Nadu'], districts: ['Chennai'], localBody: '' },
      processingDays: 7,
      fee: 50,
      officialSourceUrl: 'https://edistrict.gov.in',
      officialSourceTitle: 'TN e-District',
      lastVerifiedDate: '2026-11-22',
      documents: ['Salary Slip', 'Electricity Bill'],
    },
  ];

  it('renders side-by-side comparison matrix with jurisdiction, SLA, fees, and per-field sources', () => {
    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={mockServices} />
    );

    expect(html).toContain('Side-by-Side Service Comparison');
    expect(html).toContain('Ration Card New Issuance');
    expect(html).toContain('Income Certificate');
    expect(html).toContain('Uttar Pradesh');
    expect(html).toContain('Chennai, Tamil Nadu');
    expect(html).toContain('15 working days');
    expect(html).toContain('7 working days');
    expect(html).toContain('₹25');
    expect(html).toContain('₹50');
    expect(html).toContain('Electricity Bill');
    expect(html).toContain('UP FCS Portal');
    expect(html).toContain('Verified: 2026-11-20');
    expect(html).toContain('does not declare or determine eligibility');
    expect(html).toContain('data-label="Ration Card New Issuance"');
  });

  it('marks missing fees, dates, sources, and jurisdictions as unavailable instead of guessing defaults', () => {
    const incompleteServices = [
      mockServices[0],
      {
        id: 'srv-incomplete',
        name: 'Domicile Certificate (Unverified)',
        documents: [],
      },
    ];

    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={incompleteServices} />
    );

    expect(html).toContain('Not available — do not assume identical');
    expect(html).toContain('Jurisdiction unavailable');
    expect(html).toContain('Source unavailable');
    expect(html).toContain('Last-verified date unavailable');
    expect(html).not.toContain('Free / Nil');
    expect(html).not.toContain('Verified: Recent');
    expect(html).not.toContain('State Government');
  });

  it('highlights unit inconsistencies between jurisdictions', () => {
    const unitMismatchServices = [
      {
        id: 'srv-a',
        name: 'Trade Licence (District A)',
        jurisdiction: { level: 'district', states: ['Karnataka'], districts: ['Mysuru'], localBody: '' },
        fees: '₹200 / year',
        processingTime: '2 weeks',
        officialSourceUrl: 'https://mysuru.gov.in',
        lastVerified: '2026-11-10',
        documents: ['ID Proof'],
      },
      {
        id: 'srv-b',
        name: 'Trade Licence (District B)',
        jurisdiction: { level: 'district', states: ['Maharashtra'], districts: ['Nagpur'], localBody: '' },
        fees: 'INR 200 one-time',
        processingTime: '14 working days',
        officialSourceUrl: 'https://nagpur.gov.in',
        lastVerified: '2026-11-11',
        documents: ['ID Proof', 'Lease Deed'],
      },
    ];

    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={unitMismatchServices} />
    );

    expect(html).toContain('Inconsistent units');
    expect(html).toContain('per year vs one-time');
    expect(html).toContain('weeks vs working days');
  });

  it('renders empty prompt when fewer than 2 services are provided', () => {
    const html = renderToStaticMarkup(
      <SideBySideServiceRequirementsView services={[mockServices[0]]} />
    );

    expect(html).toContain('Select at least 2 services to compare');
  });
});
