import { describe, it, expect, beforeEach } from 'vitest';
import {
  PublicNoticeArchiveService,
  authorizeArchiveEditor,
  hasForbiddenArchivePII
} from './publicNoticeArchiveService';

describe('PublicNoticeArchiveService', () => {
  let service;

  beforeEach(() => {
    service = new PublicNoticeArchiveService({ seed: true });
  });

  it('resolves notices active on historical vs current dates across IST/UTC timezones and distinguishes archived vs current', () => {
    // 2025-06-15 is within v1 (2025-04-01 to 2026-03-31 IST)
    const past = service.searchNotices({
      asOfDate: '2025-06-15',
      jurisdictionCode: 'IN-DL',
      nowMs: new Date('2026-12-02T12:00:00+05:30').getTime()
    });
    expect(past).toHaveLength(1);
    expect(past[0].noticeId).toBe('not_dl_tax_2025_v1');
    expect(past[0].isCurrentGuidance).toBe(false);
    expect(past[0].guidanceBadge).toContain('Archived');

    // Timezone boundary test: 2026-03-31T18:00:00Z == 2026-03-31T23:30:00+05:30 (still v1 in IST)
    const istEvening = service.searchNotices({
      asOfDate: '2026-03-31T18:00:00Z',
      jurisdictionCode: 'IN-DL'
    });
    expect(istEvening.map((n) => n.noticeId)).toContain('not_dl_tax_2025_v1');

    // 2026-03-31T18:35:00Z == 2026-04-01T00:05:00+05:30 (crossed midnight IST -> v2)
    const istAfterMidnight = service.searchNotices({
      asOfDate: '2026-03-31T18:35:00Z',
      jurisdictionCode: 'IN-DL'
    });
    expect(istAfterMidnight.map((n) => n.noticeId)).toEqual(['not_dl_tax_2026_v2']);
    expect(istAfterMidnight[0].isCurrentGuidance).toBe(true);
  });

  it('detects overlapping effective dates without supersession links, rejects PII, and enforces least-privilege permissions', () => {
    expect(hasForbiddenArchivePII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(authorizeArchiveEditor(null, 'IN-DL').allowed).toBe(false);
    expect(authorizeArchiveEditor({ userId: 'u1', role: 'citizen', jurisdiction: 'IN-DL' }, 'IN-DL').allowed).toBe(false);
    expect(authorizeArchiveEditor({ userId: 'a1', role: 'archivist', jurisdiction: 'IN-KA' }, 'IN-DL').allowed).toBe(false);

    const archivist = { userId: 'a2', role: 'archivist', jurisdiction: 'IN-KA' };
    // Publish overlapping water_tariff_revision notice without supersedes link
    const overlapNotice = service.publishNotice({
      topicKey: 'water_tariff_revision',
      title: 'BWSSB Supplementary Tariff Clarification',
      issuingAuthority: 'BWSSB',
      jurisdictionCode: 'IN-KA',
      effectiveFrom: '2026-06-01T00:00:00+05:30',
      sourceFileUrl: 'https://bwssb.karnataka.gov.in/notices/clarification.pdf',
      actor: archivist
    });
    expect(overlapNotice.version).toBe(2);

    const kaResults = service.searchNotices({ jurisdictionCode: 'IN-KA' });
    expect(kaResults.some((r) => r.hasOverlapUncertainty)).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});
