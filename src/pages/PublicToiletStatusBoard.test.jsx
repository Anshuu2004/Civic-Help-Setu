import { describe, it, expect, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import ToiletMapView from '../components/toilets/ToiletMapView';
import ToiletFilters from '../components/toilets/ToiletFilters';
import ToiletDetailModal from '../components/toilets/ToiletDetailModal';
import ToiletIssueReportModal from '../components/toilets/ToiletIssueReportModal';
import ToiletCleaningLogModal from '../components/toilets/ToiletCleaningLogModal';
import ToiletGovernancePanel from '../components/toilets/ToiletGovernancePanel';
import PublicToiletDirectory from './PublicToiletDirectory';
import { ToastProvider } from '../context/ToastContext';
import { NetworkProvider } from '../context/NetworkContext';
import { SEED_PUBLIC_TOILETS } from '../data/publicToilets';
import { resetToiletStorage } from '../services/publicToiletStorage';

const FILTERS = {
  state: '',
  district: '',
  ward: '',
  status: 'all',
  category: 'all',
  feeType: 'all',
  sourceStatus: 'all',
  wheelchairOnly: false,
  genderNeutralOnly: false,
  babyCareOnly: false,
  sanitaryNapkinOnly: false,
  runningWaterOnly: false,
  handwashingOnly: false,
  lightingOnly: false,
  accessibleStallOnly: false,
  maintenanceOkOnly: false,
  stepFreeOnly: false,
  openNowOnly: false,
  searchQuery: '',
};

describe('Public toilet cleanliness and facility status board UI (#1107)', () => {
  beforeEach(() => {
    resetToiletStorage();
  });

  it('renders a schematic map with an explicit no-location-history notice', () => {
    const html = renderToString(
      <ToiletMapView facilities={SEED_PUBLIC_TOILETS.slice(0, 3)} />
    );
    expect(html).toContain('Schematic Facility Map');
    expect(html).toContain('never requests or stores your location history');
    expect(html).toContain('Koramangala 5th Block Community Sanitation Complex');
    expect(html).toContain('Water:');
    expect(html).toContain('Handwashing:');
  });

  it('renders essential-facility, route and verification-source filters', () => {
    const html = renderToString(
      <ToiletFilters filters={FILTERS} onChange={() => {}} onReset={() => {}} />
    );
    expect(html).toContain('Verification Source');
    expect(html).toContain('Authority confirmed');
    expect(html).toContain('Handwashing Station');
    expect(html).toContain('Working Lighting');
    expect(html).toContain('Accessible Stall');
    expect(html).toContain('Maintenance OK');
    expect(html).toContain('Step-Free Accessible Route');
  });

  it('shows essential status, accessible route, verification and separate community observations', () => {
    const html = renderToString(
      <ToastProvider>
        <ToiletDetailModal facility={SEED_PUBLIC_TOILETS[0]} onClose={() => {}} />
      </ToastProvider>
    );
    expect(html).toContain('Essential Facility Status');
    expect(html).toContain('Handwashing:');
    expect(html).toContain('Lighting:');
    expect(html).toContain('Accessible stall:');
    expect(html).toContain('Maintenance:');
    expect(html).toContain('Accessible Route &amp; Approach');
    expect(html).toContain('Source status:');
    expect(html).toContain('Confidence:');
    expect(html).toContain('Community Observations (Unverified)');
    expect(html).toContain('Reporter identity is never published.');
  });

  it('offers moderated correction and closure reporting modes', () => {
    const html = renderToString(
      <ToastProvider>
        <ToiletIssueReportModal facility={SEED_PUBLIC_TOILETS[0]} onClose={() => {}} />
      </ToastProvider>
    );
    expect(html).toContain('Report Correction');
    expect(html).toContain('Report Closure');
    expect(html).toContain('Zero-PII Notice');
  });

  it('captures water, handwashing, lighting, accessible-stall and maintenance fields in cleaning logs', () => {
    const html = renderToString(
      <ToastProvider>
        <ToiletCleaningLogModal facility={SEED_PUBLIC_TOILETS[0]} onClose={() => {}} />
      </ToastProvider>
    );
    expect(html).toContain('Handwashing station and soap available');
    expect(html).toContain('Interior and entrance lighting working');
    expect(html).toContain('Accessible stall unlocked, clean and usable');
    expect(html).toContain('No outstanding maintenance defects observed');
  });

  it('renders the reviewer governance panel for corrections and duplicate merges', () => {
    const html = renderToString(
      <ToastProvider>
        <ToiletGovernancePanel facilities={SEED_PUBLIC_TOILETS} />
      </ToastProvider>
    );
    expect(html).toContain('Moderation, Duplicate Merge &amp; Closure Queue');
    expect(html).toContain('Correction &amp; Closure Reports');
    expect(html).toContain('Duplicate Facility Merge');
    expect(html).toContain('No pending correction or closure reports.');
  });

  it('renders the status board route content and privacy boundary', () => {
    const html = renderToString(
      <ToastProvider>
        <NetworkProvider>
          <PublicToiletDirectory />
        </NetworkProvider>
      </ToastProvider>
    );
    expect(html).toContain('Public Toilet Cleanliness &amp; Essential Facility Status Board');
    expect(html).toContain('does not request,');
    expect(html).toContain('Map');
    expect(html).toContain('Verified Municipal Service');
  });
});
