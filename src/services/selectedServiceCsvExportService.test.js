import { describe, it, expect, vi } from 'vitest';
import {
  MAX_SELECTED_CSV_EXPORT,
  buildSelectedPublicServicesCsv,
  escapeCsvCell,
  triggerCsvDownload
} from './selectedServiceCsvExportService.js';

describe('selectedServiceCsvExportService (#1975)', () => {
  const sampleCatalog = [
    {
      id: 'birth-certificate',
      name: 'Birth "Official" Certificate',
      category: 'Certificates',
      department: 'Civil Registration, Dept',
      jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: ['Chennai'] },
      fees: '=25+5',
      processingTime: '30 days',
      officialSources: [
        { name: 'CRSTN', url: 'https://www.crstn.org/birth_death_tn/crs', lastVerified: '2026-11-05' }
      ],
      privateNotes: 'INTERNAL_SECRET_NOTE',
      profile: { email: 'staff@example.com' },
      hiddenField: 'DO_NOT_EXPORT'
    },
    {
      id: 'archived-guide',
      name: 'Old Guide',
      category: 'Certificates',
      archived: true
    }
  ];

  it('exports selected public records with source URLs and review dates, escaping formulas and excluding private fields', () => {
    expect(escapeCsvCell('=CMD()')).toBe('"\'=CMD()"');
    expect(escapeCsvCell('a"b')).toBe('"a""b"');

    const res = buildSelectedPublicServicesCsv(sampleCatalog, ['birth-certificate', 'archived-guide']);
    expect(res.ok).toBe(true);
    expect(res.rowCount).toBe(1);
    expect(res.csv).toContain('"https://www.crstn.org/birth_death_tn/crs"');
    expect(res.csv).toContain('"2026-11-05"');
    expect(res.csv).toContain('"\'=25+5"');
    expect(res.csv).toContain('"Birth ""Official"" Certificate"');
    expect(res.csv).not.toContain('INTERNAL_SECRET_NOTE');
    expect(res.csv).not.toContain('staff@example.com');
    expect(res.csv).not.toContain('DO_NOT_EXPORT');
    expect(res.csv).not.toContain('archived-guide');
  });

  it('caps export size, validates invalid input, and recovers gracefully when download fails', () => {
    expect(buildSelectedPublicServicesCsv(null).ok).toBe(false);
    expect(buildSelectedPublicServicesCsv([]).ok).toBe(false);

    const many = Array.from({ length: MAX_SELECTED_CSV_EXPORT + 5 }, (_, i) => ({
      id: `svc-${i}`,
      name: `Service ${i}`
    }));
    const capped = buildSelectedPublicServicesCsv(many);
    expect(capped.ok).toBe(true);
    expect(capped.rowCount).toBe(MAX_SELECTED_CSV_EXPORT);
    expect(capped.truncated).toBe(true);

    // Download failure recovery when DOM/URL unavailable or throws
    const noDom = triggerCsvDownload('a,b\n1,2', 'test.csv', null, null);
    expect(noDom.ok).toBe(false);
    expect(noDom.fallbackRequired).toBe(true);
    expect(noDom.csv).toBe('a,b\n1,2');

    const throwingUrl = {
      createObjectURL: vi.fn(() => {
        throw new Error('Blocked');
      })
    };
    const blocked = triggerCsvDownload('a,b', 'test.csv', { createElement: () => ({}) }, throwingUrl);
    expect(blocked.ok).toBe(false);
    expect(blocked.fallbackRequired).toBe(true);
  });
});
