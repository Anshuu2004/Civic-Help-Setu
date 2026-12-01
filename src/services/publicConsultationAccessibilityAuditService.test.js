import { describe, it, expect } from 'vitest';
import { auditConsultationAccessibility } from './publicConsultationAccessibilityAuditService';

describe('Public Consultation Participation Accessibility Audit (#1880)', () => {
  it('passes when screen-reader, multilingual, and offline channels are supported', () => {
    const res = auditConsultationAccessibility({
      id: 'cons-1',
      screenReaderTested: true,
      languages: ['en', 'hi'],
      helplineNumber: '1800-11-2233',
    });
    expect(res.accessible).toBe(true);
    expect(res.missingCriteria).toEqual([]);
  });

  it('flags missing accessibility criteria', () => {
    const res = auditConsultationAccessibility({
      id: 'cons-2',
      screenReaderTested: false,
      languages: ['en'],
    });
    expect(res.accessible).toBe(false);
    expect(res.missingCriteria.length).toBe(3);
  });
});
