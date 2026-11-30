import { describe, it, expect, beforeEach } from 'vitest';
import { OfficialSourceDocumentConflictDetectorService } from './officialSourceDocumentConflictDetectorService';

describe('OfficialSourceDocumentConflictDetectorService', () => {
  let service;

  beforeEach(() => {
    service = new OfficialSourceDocumentConflictDetectorService();
  });

  it('detects informal local requirements absent from the official statutory gazette checklist', () => {
    // 1. Statutory portal checklist
    service.registerChecklist('domicile-certificate', {
      sourceAuthority: 'State Revenue Department (Central Portal)',
      sourceType: 'STATUTORY_PORTAL',
      circularRef: 'REV-ACT-2023/110',
      requiredDocuments: ['Ration Card or Electricity Bill', 'Self Declaration (Online Form)', 'School Leaving Certificate']
    });

    // 2. Local field counter demands extra notarized physical stamp paper
    service.registerChecklist('domicile-certificate', {
      sourceAuthority: 'Taluk Tehsildar Counter Notice Board',
      sourceType: 'LOCAL_COUNTER_CHECKLIST',
      circularRef: 'LOCAL-NOTICE-2026',
      requiredDocuments: ['Ration Card or Electricity Bill', 'School Leaving Certificate', 'Physical INR 100 Notarized Stamp Paper']
    });

    const report = service.detectConflicts('domicile-certificate');
    expect(report.hasConflicts).toBe(true);
    expect(report.conflictCount).toBe(1);
    expect(report.conflicts[0].type).toBe('EXTRA_INFORMAL_REQUIREMENT');
    expect(report.conflicts[0].documentName).toBe('Physical INR 100 Notarized Stamp Paper');
  });
});
