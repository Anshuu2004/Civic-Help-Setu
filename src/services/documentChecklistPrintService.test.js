import { describe, it, expect } from 'vitest';
import {
  buildSanitizedPrintChecklist,
  extractLatestReviewDate,
  formatJurisdictionLabel
} from './documentChecklistPrintService.js';

describe('documentChecklistPrintService (#1943)', () => {
  const sampleService = {
    id: 'birth-certificate',
    name: 'Birth Certificate',
    category: 'Certificates',
    department: 'Chief Registrar of Births and Deaths',
    jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: ['Chennai'], localBody: '' },
    documents: ['Hospital birth record', 'Address proof', 'Form 14 affidavit'],
    documentRequirements: {
      'Form 14 affidavit': { type: 'conditional', condition: 'Delayed over 30 days' }
    },
    officialSources: [
      { name: 'CRSTN Portal', url: 'https://www.crstn.org/birth_death_tn/crs', lastVerified: '2026-11-05' }
    ],
    // Simulate sensitive user/account fields that must never leak into print output
    accountEmail: 'resident@example.com',
    userNotes: 'My Aadhaar is 1234-5678-9012',
    actorId: 'user_123'
  };

  it('includes only selected public guidance and excludes account/sensitive user data', () => {
    const result = buildSanitizedPrintChecklist(sampleService, ['Hospital birth record', 'Form 14 affidavit']);
    expect(result.serviceName).toBe('Birth Certificate');
    expect(result.jurisdictionLabel).toBe('Tamil Nadu · Chennai (state)');
    expect(result.reviewDate).toBe('2026-11-05');
    expect(result.items).toHaveLength(2);
    expect(result.items[1].condition).toBe('Delayed over 30 days');
    expect(result.officialSources[0].url).toBe('https://www.crstn.org/birth_death_tn/crs');
    expect(result.verificationReminder).toContain('Verify current requirements');
    expect(result.excludesPersonalData).toBe(true);
    expect(JSON.stringify(result)).not.toContain('resident@example.com');
    expect(JSON.stringify(result)).not.toContain('1234-5678-9012');
    expect(JSON.stringify(result)).not.toContain('user_123');
  });

  it('handles missing jurisdiction, invalid inputs, and empty document lists safely', () => {
    expect(formatJurisdictionLabel(null)).toContain('Jurisdiction not specified');
    expect(extractLatestReviewDate({ id: 'x', name: 'X' })).toBeNull();
    expect(buildSanitizedPrintChecklist(null)).toBeNull();
    expect(buildSanitizedPrintChecklist('invalid')).toBeNull();

    const emptyDocs = buildSanitizedPrintChecklist({
      id: 'empty-svc',
      name: 'Empty Docs Service',
      documents: ['', '   ', null],
      officialSources: [{ name: 'No URL' }]
    });
    expect(emptyDocs.items).toEqual([]);
    expect(emptyDocs.officialSources).toEqual([]);
  });
});
