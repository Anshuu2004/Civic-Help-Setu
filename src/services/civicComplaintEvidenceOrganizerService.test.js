import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicComplaintEvidenceOrganizerService,
  COMPLAINT_EVIDENCE_CATEGORIES,
  PRIVACY_TIERS
} from './civicComplaintEvidenceOrganizerService';

describe('CivicComplaintEvidenceOrganizerService', () => {
  let service;

  beforeEach(() => {
    service = new CivicComplaintEvidenceOrganizerService({ maxItemsPerCase: 5 });
  });

  it('organizes evidence items into formal categories and counts items', () => {
    const res = service.addEvidenceItem('CASE-ROAD-001', 'citizen_1', {
      title: 'Cracked storm drain picture',
      category: COMPLAINT_EVIDENCE_CATEGORIES.PHOTOGRAPHIC_PROOF,
      fileName: 'drain_leak.jpg',
      checksumSha256: 'a1b2c3d4e5'
    });

    expect(res.success).toBe(true);
    expect(res.itemId).toBeDefined();
    expect(res.totalItems).toBe(1);
  });

  it('keeps sensitive items private by default and redacts notes in public manifests', () => {
    service.addEvidenceItem('CASE-ROAD-002', 'citizen_2', {
      title: 'Private investigator note',
      category: COMPLAINT_EVIDENCE_CATEGORIES.WITNESS_STATEMENT,
      notes: 'Confidential informant identity',
      privacyTier: PRIVACY_TIERS.STRICTLY_PRIVATE
    });

    // Default manifest generation without includePrivateNotes
    const manifestRes = service.generateManifest('CASE-ROAD-002', 'citizen_2', { includePrivateNotes: false });
    expect(manifestRes.success).toBe(true);
    expect(manifestRes.manifest.items[0].notes).toBe('[REDACTED_PRIVATE_NOTE]');
    expect(manifestRes.manifest.privacyAudit.privateCount).toBe(1);
  });

  it('enforces multi-tenant ownership boundaries', () => {
    service.addEvidenceItem('CASE-SECRET-01', 'citizen_legit', {
      title: 'Official receipt',
      category: COMPLAINT_EVIDENCE_CATEGORIES.OFFICIAL_RECEIPT
    });

    const intruderAttempt = service.generateManifest('CASE-SECRET-01', 'citizen_intruder');
    expect(intruderAttempt.success).toBe(false);
    expect(intruderAttempt.code).toBe('FORBIDDEN');
  });

  it('explains data retention policy clearly', () => {
    const inv = service.getOrCreateInventory('CASE-RET-01', 'citizen_3');
    expect(inv.caseData.retentionPolicy.ttlDays).toBe(180);
    expect(inv.caseData.retentionPolicy.description).toContain('purged 180 days');
  });
});
