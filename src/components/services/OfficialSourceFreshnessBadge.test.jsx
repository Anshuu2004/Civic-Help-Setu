import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import OfficialSourceFreshnessBadge, {
  computeFreshnessStatus,
  FRESHNESS_TIER
} from './OfficialSourceFreshnessBadge';

describe('OfficialSourceFreshnessBadge (#1523)', () => {
  it('identifies fresh, stale, and expired verification dates correctly', () => {
    const today = new Date().toISOString();
    const staleDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const expiredDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();

    expect(computeFreshnessStatus(today).tier).toBe(FRESHNESS_TIER.CURRENT);
    expect(computeFreshnessStatus(staleDate).tier).toBe(FRESHNESS_TIER.STALE);
    expect(computeFreshnessStatus(expiredDate).tier).toBe(FRESHNESS_TIER.EXPIRED);
    expect(computeFreshnessStatus(null).tier).toBe(FRESHNESS_TIER.UNVERIFIED);
  });

  it('renders badge markup with official source link and status', () => {
    const html = renderToStaticMarkup(
      <OfficialSourceFreshnessBadge
        sourceUrl="https://delhi.gov.in/ration"
        sourceName="Delhi eSarthi Portal"
        lastVerifiedDate={new Date().toISOString()}
      />
    );

    expect(html).toContain('Fresh / Recently Verified');
    expect(html).toContain('Delhi eSarthi Portal');
    expect(html).toContain('href="https://delhi.gov.in/ration"');
  });
});
