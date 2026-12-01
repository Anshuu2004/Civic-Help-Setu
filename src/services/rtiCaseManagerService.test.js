import { describe, it, expect, beforeEach } from 'vitest';
import {
  createOrUpdateRtiCase,
  generateFirstAppealDraft,
  updateRtiRuleProfile,
  getRtiRuleAuditLog,
  clearRtiCasesForTesting,
} from './rtiCaseManagerService.js';

describe('rtiCaseManagerService', () => {
  beforeEach(() => {
    clearRtiCasesForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('computes PIO, Sec 7(3) fee-pause, Sec 6(3) transfer, and First Appeal deadlines + draft', () => {
    const c = createOrUpdateRtiCase({
      caseId: 'rti-mh-101',
      profileName: 'Maharashtra (State RTI Rules)',
      publicAuthority: 'Tehsildar Office',
      filingDate: '2026-10-01',
      transferDate: '2026-10-04',
      additionalFeeNoticeDate: '2026-10-10',
      additionalFeePaidDate: '2026-10-15', // 5 pause days
      replyOutcome: 'no_reply',
      nowMs: Date.parse('2026-11-15T00:00:00Z'),
    });

    expect(c.officialRuleSection.isOfficial).toBe(true);
    expect(c.citizenSection.isOfficialClaim).toBe(false);
    expect(c.citizenSection.feePauseDays).toBe(5);
    expect(c.deadlines.pioDeadlineDate).toBe('2026-11-05'); // Oct 1 + 35 days
    expect(c.deadlines.pioOverdue).toBe(true);

    const draft = generateFirstAppealDraft({ caseId: 'rti-mh-101' });
    expect(draft.isDraftSuggestion).toBe(true);
    expect(draft.isOfficialClaim).toBe(false);
    expect(draft.draftText).toContain('SECTION 19(1)');
    expect(draft.draftText).toContain('deemed refusal');
  });

  it('marks unknown state rules unverified, rejects PII, and enforces admin auth on rule updates', () => {
    const unk = createOrUpdateRtiCase({
      caseId: 'rti-unk-1',
      profileName: 'Unconfigured State',
      filingDate: '2026-11-01',
      nowMs: Date.parse('2026-11-10T00:00:00Z'),
    });
    expect(unk.officialRuleSection.verified).toBe(false);
    expect(unk.officialRuleSection.uncertaintyNotice).toContain('Unverified jurisdiction');

    expect(() =>
      createOrUpdateRtiCase({
        caseId: 'rti-pii',
        filingDate: '2026-11-01',
        citizenNotes: 'Aadhaar 1234 5678 9012',
      })
    ).toThrow(/Aadhaar/i);

    expect(() =>
      updateRtiRuleProfile({
        profileName: 'Central (RTI Act 2005)',
        pioReplyDays: 30,
        firstAppealDays: 30,
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    const rule = updateRtiRuleProfile({
      profileName: 'Central (RTI Act 2005)',
      pioReplyDays: 30,
      firstAppealDays: 30,
      sourceUrl: 'https://rtionline.gov.in',
      actor: { role: 'admin' },
    });
    expect(rule.verified).toBe(true);
    expect(getRtiRuleAuditLog({ actor: { role: 'admin' } }).length).toBe(1);
  });
});
