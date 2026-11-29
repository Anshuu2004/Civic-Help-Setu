import { describe, it, expect, beforeEach } from 'vitest';
import {
  recordCatalogUpdateWithReason,
  getCatalogChangeReasonHistory,
  validateChangeReason,
  clearChangeReasonStateForTesting,
} from './catalogChangeReasonService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-passport-1',
    name: 'Passport Renewal',
    department: 'External Affairs',
    jurisdiction: 'National',
    officialUrl: 'https://portal2.passportindia.gov.in',
    fees: 'INR 1500',
  },
];

describe('catalogChangeReasonService', () => {
  beforeEach(() => {
    clearChangeReasonStateForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('records a validated change reason with preserved official source and audit history', () => {
    const res = recordCatalogUpdateWithReason({
      serviceId: 'svc-passport-1',
      updates: { fees: 'INR 1500 (verified)' },
      category: 'fee_or_sla_change',
      reason: 'Confirmed standard renewal fee against official Ministry circular.',
      sourceUrl: 'https://portal2.passportindia.gov.in/fee-schedule',
      actor: { role: 'maintainer', jurisdiction: 'National' },
      services: SAMPLE_SERVICES,
    });

    expect(res.service.lastChangeCategory).toBe('fee_or_sla_change');
    expect(res.service.sourceUrl).toBe('https://portal2.passportindia.gov.in/fee-schedule');

    const history = getCatalogChangeReasonHistory({ serviceId: 'svc-passport-1' });
    expect(history.length).toBe(1);
    expect(history[0].reason).toContain('Ministry circular');
  });

  it('rejects short reasons, invalid categories, PII, unsafe URLs, and unauthorized roles', () => {
    expect(validateChangeReason({ category: 'bad_cat', reason: 'Valid length reason' }).valid).toBe(false);
    expect(validateChangeReason({ category: 'other', reason: 'short' }).valid).toBe(false);
    expect(validateChangeReason({ category: 'other', reason: 'Email citizen@example.com for details' }).code).toBe('pii_rejected');

    expect(() =>
      recordCatalogUpdateWithReason({
        serviceId: 'svc-passport-1',
        category: 'policy_update',
        reason: 'Updated per new notification.',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      recordCatalogUpdateWithReason({
        serviceId: 'svc-passport-1',
        category: 'url_or_source_update',
        reason: 'Attempted unsafe URL override.',
        sourceUrl: 'javascript:alert(1)',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/HTTP\/HTTPS/i);
  });
});
