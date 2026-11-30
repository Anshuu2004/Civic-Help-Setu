import { describe, it, expect, beforeEach } from 'vitest';
import { OpenDataLicenseProvenanceRegistryService, RECOGNIZED_LICENSES } from './openDataLicenseProvenanceRegistryService';

describe('OpenDataLicenseProvenanceRegistryService', () => {
  let service;

  beforeEach(() => {
    service = new OpenDataLicenseProvenanceRegistryService();
  });

  it('registers open government dataset and produces compliant GODL-India attribution', () => {
    service.registerDataset({
      datasetId: 'bbmp-ward-boundaries',
      title: 'Bruhat Bengaluru Mahanagara Palike Ward Boundaries 2026',
      publisherAgency: 'BBMP GIS Cell',
      sourcePortalUrl: 'https://bbmpgov.in/gis',
      licenseType: 'GODL-India'
    });

    const attribution = service.generateAttribution('bbmp-ward-boundaries');
    expect(attribution.attributionText).toContain('Data source: "Bruhat Bengaluru Mahanagara Palike Ward Boundaries 2026"');
    expect(attribution.attributionText).toContain('BBMP GIS Cell');
    expect(attribution.attributionText).toContain('GODL-India');
    expect(attribution.licenseUrl).toBe(RECOGNIZED_LICENSES.GODL_INDIA.officialUrl);
  });
});
