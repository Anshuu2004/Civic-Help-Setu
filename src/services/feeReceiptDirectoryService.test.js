import { describe, it, expect, beforeEach } from 'vitest';
import {
  listFeeReceiptDirectory,
  reportFeeOrReceiptDiscrepancy,
  moderateFeeDiscrepancyReport,
  getFeeDirectoryAuditLog,
  clearFeeDirectoryForTesting,
} from './feeReceiptDirectoryService.js';

describe('feeReceiptDirectoryService', () => {
  beforeEach(() => {
    clearFeeDirectoryForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('lists official fee & receipt directory entries, detects unofficial payment risks, and moderates reports', () => {
    const entries = listFeeReceiptDirectory({ search: 'Aadhaar' });
    expect(entries.length).toBeGreaterThanOrEqual(1);
    expect(entries[0].isOfficialRecord).toBe(true);
    expect(entries[0].receiptExpectations.length).toBeGreaterThanOrEqual(3);

    const report = reportFeeOrReceiptDiscrepancy({
      serviceId: 'aadhaar-card',
      jurisdiction: 'Maharashtra',
      discrepancyType: 'unofficial_payment_requested',
      reportedAmountInr: 500,
      paymentChannel: 'Personal UPI',
      description: 'Agent asked for personal UPI transfer without receipt.',
    });
    expect(report.unofficialPaymentWarning).toBe(true);
    expect(report.isOfficialClaim).toBe(false);

    const moderated = moderateFeeDiscrepancyReport({
      reportId: report.reportId,
      status: 'verified_issue',
      moderatorNote: 'Escalated to district nodal officer.',
      actor: { role: 'moderator', jurisdiction: 'Maharashtra' },
    });
    expect(moderated.status).toBe('verified_issue');

    const log = getFeeDirectoryAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(1);
  });

  it('rejects PII/Aadhaar/OTP, invalid discrepancy types, and unauthorized or cross-jurisdiction moderation', () => {
    expect(() =>
      reportFeeOrReceiptDiscrepancy({
        serviceId: 'aadhaar-card',
        discrepancyType: 'overcharge_above_statutory',
        description: 'Aadhaar 1234 5678 9012 was charged extra.',
      })
    ).toThrow(/Aadhaar/i);

    expect(() =>
      reportFeeOrReceiptDiscrepancy({
        serviceId: 'aadhaar-card',
        discrepancyType: 'bad_type',
        description: 'Valid description.',
      })
    ).toThrow(/Invalid discrepancyType/i);

    const rep = reportFeeOrReceiptDiscrepancy({
      serviceId: 'aadhaar-card',
      jurisdiction: 'Maharashtra',
      discrepancyType: 'missing_itemized_receipt',
      description: 'Counter did not provide itemized fee split.',
    });

    expect(() =>
      moderateFeeDiscrepancyReport({
        reportId: rep.reportId,
        status: 'resolved',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      moderateFeeDiscrepancyReport({
        reportId: rep.reportId,
        status: 'resolved',
        actor: { role: 'maintainer', jurisdiction: 'Delhi' },
      })
    ).toThrow(/Jurisdiction mismatch/i);
  });
});
