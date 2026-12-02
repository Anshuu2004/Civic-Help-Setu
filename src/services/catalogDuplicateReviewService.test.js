import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  mergeDuplicateRecords,
  previewDuplicateMerge,
  getDuplicateReviewAuditLog,
  hasForbiddenPII,
  ERROR_REPORTS_KEY,
} from './catalogDuplicateReviewService.js';
import { CUSTOM_SERVICES_KEY, getAllServices, getServiceById } from './serviceCatalog.js';
import { clearReviewStates, REVIEW_STATUS } from './duplicateServiceDetector.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-birth-1',
    serviceCode: 'MH-BIRTH-01',
    name: 'Birth Certificate Issuance',
    department: 'Municipal Health',
    jurisdiction: { level: 'state', states: ['Maharashtra'], districts: [], localBody: '' },
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in/birth-certificate',
    officialSources: [
      {
        name: 'Aaple Sarkar Birth Portal',
        url: 'https://aaplesarkar.mahaonline.gov.in/birth-certificate',
        verified: true,
        lastVerified: '2026-10-01',
      },
    ],
    lastVerified: '2026-10-01',
    sourceUrl: 'https://aaplesarkar.mahaonline.gov.in',
    attribution: 'Government of Maharashtra Public Health Dept',
    license: 'CC-BY-4.0',
    description: 'Apply online for municipal birth certificate issuance and download.',
  },
  {
    id: 'svc-birth-2',
    serviceCode: 'MH-BIRTH-01',
    name: 'Birth Certificate Application',
    department: 'Municipal Health',
    jurisdiction: { level: 'state', states: ['Maharashtra'], districts: [], localBody: '' },
    officialUrl: 'https://mcgm.gov.in/birth-certificate',
    officialSources: [
      {
        name: 'MCGM Civil Registry',
        url: 'https://mcgm.gov.in/birth-certificate',
        verified: true,
        lastVerified: '2026-10-15',
      },
    ],
    sourceUrl: 'https://mcgm.gov.in/portal',
    attribution: 'Brihanmumbai Municipal Corporation',
    description: 'Apply online for municipal birth certificate issuance.',
  },
  {
    id: 'svc-water-1',
    name: 'New Water Connection',
    department: 'Water Supply',
    jurisdiction: 'Delhi',
    officialUrl: 'https://delhijalboard.delhi.gov.in',
    description: 'Domestic water meter installation request.',
  },
];

const SAMPLE_REPORTS = [
  {
    id: 'rep-1',
    serviceId: 'svc-birth-2',
    serviceName: 'Birth Certificate Application',
    issueType: 'Outdated Fees',
    description: 'Fee updated to INR 50.',
    status: 'pending',
  },
  {
    id: 'rep-2',
    serviceId: 'svc-water-1',
    serviceName: 'New Water Connection',
    issueType: 'Broken URL',
    description: 'Portal returned 503.',
    status: 'pending',
  },
];

describe('catalogDuplicateReviewService (#1580, #1953)', () => {
  beforeEach(() => {
    clearReviewStates();
    if (typeof localStorage !== 'undefined' && typeof localStorage.clear === 'function') {
      localStorage.clear();
    }
  });

  it('detects duplicate candidates with canonical recommendation and records auditable dismissal decisions', () => {
    const candidates = listDuplicateReviewCandidates({
      services: SAMPLE_SERVICES,
      reports: SAMPLE_REPORTS,
      threshold: 0.6,
    });
    expect(candidates.length).toBe(1);
    expect(candidates[0].canonicalRecommendation.recommendedCanonicalId).toBe('svc-birth-1');
    expect(candidates[0].canonicalRecommendation.autoMergeDisabled).toBe(true);
    expect(candidates[0].similarity.matchedIdentifiers).toContain('serviceCode');
    expect(candidates[0].feedbackCounts.serviceB).toBe(1);

    const res = submitDuplicateReviewDecision({
      pairId: candidates[0].pairId,
      decision: REVIEW_STATUS.CONFIRMED_DUPLICATE,
      notes: 'Same official portal and municipal health department.',
      jurisdiction: 'Maharashtra',
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
    });
    expect(res.status).toBe(REVIEW_STATUS.CONFIRMED_DUPLICATE);
    expect(res.catalogMutated).toBe(false);
    expect(res.deletedCount).toBe(0);

    const log = getDuplicateReviewAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(log[0].pairId).toBe(candidates[0].pairId);
  });

  it('requires explicit human confirmation before merging and preserves attribution, secondary archive, and feedback references', () => {
    const preview = previewDuplicateMerge({
      primaryId: 'svc-birth-1',
      secondaryId: 'svc-birth-2',
      services: SAMPLE_SERVICES,
      reports: SAMPLE_REPORTS,
    });
    expect(preview.deletedCount).toBe(0);
    expect(preview.relinkableFeedbackCount).toBe(1);
    expect(preview.preservedSources.length).toBeGreaterThanOrEqual(3);

    expect(() =>
      mergeDuplicateRecords({
        primaryId: 'svc-birth-1',
        secondaryId: 'svc-birth-2',
        services: SAMPLE_SERVICES,
        reports: SAMPLE_REPORTS,
        jurisdiction: 'Maharashtra',
        actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
        confirmed: false,
      })
    ).toThrow(/confirmed: true/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MERGED,
        jurisdiction: 'Maharashtra',
        actor: { role: 'admin' },
      })
    ).toThrow(/confirmed: true/i);

    const merged = mergeDuplicateRecords({
      primaryId: 'svc-birth-1',
      secondaryId: 'svc-birth-2',
      services: SAMPLE_SERVICES,
      reports: SAMPLE_REPORTS,
      notes: 'Consolidated duplicate Mumbai municipal entry into Maharashtra guide.',
      jurisdiction: 'Maharashtra',
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      confirmed: true,
      persistToCatalog: false,
    });

    expect(merged.ok).toBe(true);
    expect(merged.status).toBe(REVIEW_STATUS.MERGED);
    expect(merged.deletedCount).toBe(0);
    expect(merged.secondaryArchivedRecord.archived).toBe(true);
    expect(merged.secondaryArchivedRecord.mergedIntoId).toBe('svc-birth-1');
    expect(merged.mergedRecord.mergedFromIds).toContain('svc-birth-2');
    expect(merged.mergedRecord.aliases).toContain('MH-BIRTH-01');
    expect(merged.preservedSources.map((s) => s.url)).toEqual(
      expect.arrayContaining([
        'https://aaplesarkar.mahaonline.gov.in/birth-certificate',
        'https://mcgm.gov.in/birth-certificate',
      ])
    );
    expect(merged.mergedRecord.attribution).toContain('Government of Maharashtra Public Health Dept');
    expect(merged.mergedRecord.attribution).toContain('Brihanmumbai Municipal Corporation');
    expect(merged.relinkedReportCount).toBe(1);
    expect(merged.relinkedReports[0].serviceId).toBe('svc-birth-1');
    expect(merged.relinkedReports[0].originalServiceId).toBe('svc-birth-2');
  });

  it('persists merged canonical and archived records to catalog storage without deleting and consolidates feedback reports', () => {
    const store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    });

    store.set(CUSTOM_SERVICES_KEY, JSON.stringify(SAMPLE_SERVICES));
    store.set(ERROR_REPORTS_KEY, JSON.stringify(SAMPLE_REPORTS));

    const result = mergeDuplicateRecords({
      primaryId: 'svc-birth-1',
      secondaryId: 'svc-birth-2',
      jurisdiction: 'Maharashtra',
      actor: { role: 'admin' },
      confirmed: true,
      persistToCatalog: true,
    });

    expect(result.deletedCount).toBe(0);
    const activePublic = getAllServices({ includeArchived: false });
    expect(activePublic.some((s) => s.id === 'svc-birth-1')).toBe(true);
    expect(activePublic.some((s) => s.id === 'svc-birth-2')).toBe(false);

    const archivedSecondary = getServiceById('svc-birth-2');
    expect(archivedSecondary).not.toBeNull();
    expect(archivedSecondary.archived).toBe(true);
    expect(archivedSecondary.mergedIntoId).toBe('svc-birth-1');

    const persistedReports = JSON.parse(store.get(ERROR_REPORTS_KEY));
    const relinked = persistedReports.find((r) => r.id === 'rep-1');
    expect(relinked.serviceId).toBe('svc-birth-1');
    expect(relinked.originalServiceId).toBe('svc-birth-2');

    vi.unstubAllGlobals();
  });

  it('prevents false positives and handles missing identifiers cleanly across catalog listing', () => {
    const edgeServices = [
      {
        name: 'Income Certificate',
        department: 'Revenue Department',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
        officialUrl: 'https://tnedistrict.tn.gov.in/income',
      },
      {
        name: 'Caste Certificate',
        department: 'Revenue Department',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
        officialUrl: 'https://tnedistrict.tn.gov.in/caste',
      },
      {
        name: 'Income Certificate',
        department: 'Revenue Department',
        jurisdiction: { level: 'state', states: ['Karnataka'], districts: [], localBody: '' },
        officialUrl: 'https://nadakacheri.karnataka.gov.in/income',
      },
    ];

    const candidates = listDuplicateReviewCandidates({ services: edgeServices, threshold: 0.6 });
    expect(candidates).toHaveLength(0);
  });

  it('enforces role/jurisdiction authorization and rejects PII or invalid inputs', () => {
    expect(hasForbiddenPII('Contact citizen@example.com')).toBe(true);
    expect(hasForbiddenPII('Reviewed against official portal')).toBe(false);

    expect(() =>
      listDuplicateReviewCandidates({ services: SAMPLE_SERVICES, threshold: 1.5 })
    ).toThrow(/between 0 and 1/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        jurisdiction: 'Delhi',
        actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        notes: 'Call +91 9876543210 for clarification',
        actor: { role: 'admin' },
      })
    ).toThrow(/personal data/i);
  });
});
