import { describe, it, expect, beforeEach } from 'vitest';
import {
  listTenderWatchlist,
  subscribeToTenderWatchlist,
  recordTenderCorrigendum,
  reportTenderChangeObservation,
  listWatchlistAlerts,
  getTenderWatchlistAuditLog,
  clearTenderWatchlistForTesting,
} from './tenderChangeWatchlistService.js';

describe('tenderChangeWatchlistService', () => {
  beforeEach(() => {
    clearTenderWatchlistForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('tracks tender versions, diffs corrigenda factually, and notifies opaque-handle subscribers', () => {
    const list = listTenderWatchlist();
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].factualDiffOnly).toBe(true);
    expect(list[0].automatedBidderScoringDisabled).toBe(true);

    const targetId = list[0].tenderId;
    subscribeToTenderWatchlist({ tenderId: targetId, subscriberHandle: 'vendor-watch-09' });

    const res = recordTenderCorrigendum({
      tenderId: targetId,
      revisedClosingDate: '2026-12-15',
      clauseChangeSummary: 'Extended submission deadline via Corrigendum I.',
      corrigendumSourceUrl: 'https://gem.gov.in/corrigendum-1',
      actor: { role: 'admin' },
    });

    expect(res.version.version).toBe(2);
    expect(res.notifiedSubscribers).toBe(1);
    expect(res.version.diffs.some((d) => d.field === 'closingDate')).toBe(true);

    const alerts = listWatchlistAlerts({ subscriberHandle: 'vendor-watch-09' });
    expect(alerts.length).toBe(1);

    const log = getTenderWatchlistAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(1);
  });

  it('rejects PII, unsafe URLs, unauthorized corrigenda, and keeps observations unofficial', () => {
    const targetId = listTenderWatchlist()[0].tenderId;

    expect(() =>
      subscribeToTenderWatchlist({ tenderId: targetId, subscriberHandle: 'vendor@example.com' })
    ).toThrow(/opaque handle/i);

    expect(() =>
      recordTenderCorrigendum({
        tenderId: targetId,
        clauseChangeSummary: 'Citizen cannot publish',
        corrigendumSourceUrl: 'https://gem.gov.in/c1',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      recordTenderCorrigendum({
        tenderId: targetId,
        clauseChangeSummary: 'Unsafe URL test',
        corrigendumSourceUrl: 'javascript:alert(1)',
        actor: { role: 'admin' },
      })
    ).toThrow(/HTTP\/HTTPS/i);

    const obs = reportTenderChangeObservation({
      tenderId: targetId,
      observation: 'Corrigendum PDF uploaded on portal.',
      sourceUrl: 'https://gem.gov.in/pdf',
    });
    expect(obs.isOfficialClaim).toBe(false);
  });
});
