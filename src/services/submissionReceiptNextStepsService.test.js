import { describe, it, expect, beforeEach } from 'vitest';
import {
  issueSubmissionReceipt,
  reissueSubmissionReceipt,
  listSubmissionReceipts,
  getSubmissionReceiptAuditLog,
  clearSubmissionReceiptsForTesting,
} from './submissionReceiptNextStepsService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-income-1',
    name: 'Income Certificate',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
    timeline: '15 working days',
    documents: ['Ration Card', 'Salary Slip'],
    lastVerified: '2026-11-01',
  },
];

describe('submissionReceiptNextStepsService', () => {
  beforeEach(() => {
    clearSubmissionReceiptsForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('issues a SHA-256 sealed receipt with reference and next steps, and supports role-gated reissue', () => {
    const receipt = issueSubmissionReceipt({
      applicationId: 'app-505',
      serviceId: 'svc-income-1',
      citizenNote: 'Submitted at Tahsil office.',
      services: SAMPLE_SERVICES,
    });

    expect(receipt.receiptNumber).toMatch(/^REC-APP-505-/);
    expect(receipt.sha256Digest).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt.nextSteps.length).toBeGreaterThanOrEqual(3);
    expect(receipt.citizenNoteIsOfficial).toBe(false);

    const { voidedOriginal, reissued } = reissueSubmissionReceipt({
      receiptNumber: receipt.receiptNumber,
      reason: 'Updated official verification portal link.',
      actor: { role: 'officer', jurisdiction: 'Maharashtra' },
      services: SAMPLE_SERVICES,
    });

    expect(voidedOriginal.status).toBe('voided');
    expect(reissued.status).toBe('active');
    expect(reissued.reissuedFromReceiptNumber).toBe(receipt.receiptNumber);

    const list = listSubmissionReceipts({ applicationId: 'app-505' });
    expect(list.length).toBe(2);

    const log = getSubmissionReceiptAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects PII, unauthorized reissue, and jurisdiction mismatch', () => {
    expect(() =>
      issueSubmissionReceipt({
        applicationId: 'citizen@example.com',
        serviceId: 'svc-income-1',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not contain PII/i);

    expect(() =>
      issueSubmissionReceipt({
        applicationId: 'app-506',
        serviceId: 'svc-income-1',
        citizenNote: 'Call +91 9876543210',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);

    const receipt = issueSubmissionReceipt({
      applicationId: 'app-506',
      serviceId: 'svc-income-1',
      services: SAMPLE_SERVICES,
    });

    expect(() =>
      reissueSubmissionReceipt({
        receiptNumber: receipt.receiptNumber,
        reason: 'Citizen cannot reissue.',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      reissueSubmissionReceipt({
        receiptNumber: receipt.receiptNumber,
        reason: 'Wrong state officer.',
        actor: { role: 'officer', jurisdiction: 'Delhi' },
      })
    ).toThrow(/Jurisdiction mismatch/i);
  });
});
