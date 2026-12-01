import { describe, it, expect, beforeEach } from 'vitest';
import {
  listWardPublicWorks,
  submitCommunityWorkVerification,
  recordOfficialWorkCorrection,
  generateDownloadableWardSummary,
  getWardWorksAuditLog,
  clearWardWorksForTesting,
} from './wardWorksBudgetOutcomeService.js';

describe('wardWorksBudgetOutcomeService', () => {
  beforeEach(() => {
    clearWardWorksForTesting();
  });

  it('shows comparable spend only when comparable, stores SHA-256 hash, and maintains correction history', () => {
    const works = listWardPublicWorks();
    const comparable = works.find((w) => w.workId === 'WW-BLR-W150-001');
    const nonComparable = works.find((w) => w.workId === 'WW-MUM-W64-002');

    expect(comparable.documentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(comparable.spendSummary.comparable).toBe(true);
    expect(nonComparable.spendSummary.comparable).toBe(false);
    expect(nonComparable.spendSummary.reportedSpendInr).toBeNull();

    const ver = submitCommunityWorkVerification({
      workId: 'WW-BLR-W150-001',
      status: 'in_progress',
      observation: 'Tactile pavers laid along 800m stretch.',
    });
    expect(ver.isOfficialClaim).toBe(false);

    const corrected = recordOfficialWorkCorrection({
      workId: 'WW-BLR-W150-001',
      reportedSpendInr: 3400000,
      correctionReason: 'Updated Q3 running bill certification.',
      sourceUrl: 'https://bbmp.gov.in/works/WW-BLR-W150-001/rev2',
      actor: { role: 'maintainer', jurisdiction: 'Karnataka' },
    });
    expect(corrected.correctionHistory.length).toBe(1);
    expect(corrected.documentHash).not.toBe(comparable.documentHash);

    const dl = generateDownloadableWardSummary({ ward: 'Ward 150 - Bellandur' });
    expect(dl.summary.worksCount).toBe(1);
    expect(dl.textSummary).toContain('WARD PUBLIC WORKS SUMMARY');
    expect(getWardWorksAuditLog({ actor: { role: 'admin' } }).length).toBe(1);
  });

  it('rejects PII, unsafe URLs, unauthorized corrections, and jurisdiction mismatches', () => {
    expect(() =>
      submitCommunityWorkVerification({
        workId: 'WW-BLR-W150-001',
        status: 'in_progress',
        observation: 'Call +91 9876543210 for site photos.',
      })
    ).toThrow(/Aadhaar|phone/i);

    expect(() =>
      recordOfficialWorkCorrection({
        workId: 'WW-BLR-W150-001',
        reportedSpendInr: 100,
        correctionReason: 'Citizen cannot correct',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      recordOfficialWorkCorrection({
        workId: 'WW-BLR-W150-001',
        reportedSpendInr: 100,
        correctionReason: 'Wrong state maintainer',
        actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      recordOfficialWorkCorrection({
        workId: 'WW-BLR-W150-001',
        reportedSpendInr: 100,
        correctionReason: 'Unsafe URL test',
        sourceUrl: 'javascript:alert(1)',
        actor: { role: 'admin' },
      })
    ).toThrow(/HTTP\/HTTPS/i);
  });
});
