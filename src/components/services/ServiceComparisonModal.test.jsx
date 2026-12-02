import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import ServiceComparisonModal from './ServiceComparisonModal';
import ComparisonFloatingTray from './ComparisonFloatingTray';
import { services } from '../../data/services';

const renderModal = (comparedServices, isOpen = true) =>
  renderToStaticMarkup(
    <StaticRouter location="/services">
      <ServiceComparisonModal
        isOpen={isOpen}
        onClose={() => {}}
        comparedServices={comparedServices}
        onRemove={() => {}}
        onClear={() => {}}
      />
    </StaticRouter>
  );

describe('ServiceComparisonModal', () => {
  it('renders nothing when closed', () => {
    expect(renderModal([services[0]], false)).toBe('');
  });

  it('shows an empty state with no selection', () => {
    expect(renderModal([])).toContain('No services selected for comparison.');
  });

  it('prompts for at least 2 records when only 1 service is selected', () => {
    const html = renderModal([services[0]]);
    expect(html).toContain('Select at least 2 service records to compare requirements across jurisdictions.');
    expect(html).toContain(services[0].name);
  });

  it('labels each column with jurisdiction and offers per-item removal', () => {
    const html = renderModal([services[0], services[1]]);
    expect(html).toContain(`Remove ${services[0].name} from comparison`);
    expect(html).toContain(`Remove ${services[1].name} from comparison`);
    expect(html).toContain('Tamil Nadu');
    expect(html).toContain('National');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Clear all');
  });

  it('marks missing fields as Not available and adds mobile stacked-layout labels', () => {
    const html = renderModal([services[0], { id: 'bare', name: 'Bare Service' }]);
    expect(html).toContain('Not available');
    expect(html).toContain('do not assume requirements are identical');
    expect(html).toContain('Source unavailable');
    expect(html).toContain('Last-verified date unavailable');
    expect(html).toContain('data-label="Bare Service"');
    expect(html).not.toContain('Identity &amp; Address Proof');
  });

  it('displays difference summary, per-field source dates, and non-eligibility notice by default', () => {
    const html = renderModal([services[0], services[1]]);
    expect(html).toContain('fields differ');
    expect(html).toContain('Show only differences');
    expect(html).toContain('Differs');
    expect(html).toContain('compare-diff');
    expect(html).toContain('Verified: 2026-11-05');
    expect(html).toContain('does not declare or determine eligibility');
  });

  it('flags inconsistent units across jurisdictions for fees and processing timelines', () => {
    const stateA = {
      id: 'trade-mh',
      name: 'Trade Licence (Maharashtra)',
      jurisdiction: { level: 'state', states: ['Maharashtra'], districts: [], localBody: '' },
      fees: '₹500 / year',
      processingTime: '14 working days',
      documents: ['Rent agreement'],
      officialSources: [{ name: 'MahaOnline', url: 'https://aaplesarkar.mahaonline.gov.in', verified: true, lastVerified: '2026-10-10' }],
      lastVerified: '2026-10-10',
    };
    const stateB = {
      id: 'trade-ka',
      name: 'Trade Licence (Karnataka)',
      jurisdiction: { level: 'district', states: ['Karnataka'], districts: ['Bengaluru Urban'], localBody: '' },
      fees: 'INR 500 one-time',
      processingTime: '14 days',
      documents: ['Rent agreement', 'Property tax receipt'],
      officialSources: [{ name: 'Seva Sindhu', url: 'https://sevasindhu.karnataka.gov.in', verified: true, lastVerified: '2026-10-18' }],
      lastVerified: '2026-10-18',
    };

    const html = renderModal([stateA, stateB]);
    expect(html).toContain('Inconsistent units');
    expect(html).toContain('per year vs one-time');
    expect(html).toContain('working days vs days');
    expect(html).toContain('Verified: 2026-10-10');
    expect(html).toContain('Verified: 2026-10-18');
  });
});

describe('ComparisonFloatingTray', () => {
  it('renders nothing without a selection', () => {
    const html = renderToStaticMarkup(
      <ComparisonFloatingTray comparedServices={[]} onOpenModal={() => {}} onClear={() => {}} onRemove={() => {}} />
    );
    expect(html).toBe('');
  });

  it('lists selected services by name with remove and clear controls', () => {
    const html = renderToStaticMarkup(
      <ComparisonFloatingTray
        comparedServices={[services[0]]}
        onOpenModal={() => {}}
        onClear={() => {}}
        onRemove={() => {}}
      />
    );
    expect(html).toContain(services[0].name);
    expect(html).toContain(`Remove ${services[0].name} from comparison`);
    expect(html).toContain('Clear all');
    expect(html).toContain('Compare (1/3)');
  });
});
