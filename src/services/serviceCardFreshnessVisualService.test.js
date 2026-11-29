import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceCardFreshnessVisualService } from './serviceCardFreshnessVisualService.js';

describe('ServiceCardFreshnessVisualService (#1543)', () => {
  let service;

  beforeEach(() => {
    service = new ServiceCardFreshnessVisualService();
  });

  it('computes fresh visual badge properties for recently audited services', () => {
    const props = service.calculateFreshnessVisualProps(
      'srv-delhi-ration',
      new Date().toISOString(),
      'Delhi Gazette 2026-NFS'
    );

    expect(props.badgeStyle).toBe('FRESH');
    expect(props.badgeColor).toBe('#16a34a');
    expect(props.badgeText).toContain('Verified');
    expect(props.citation).toBe('Delhi Gazette 2026-NFS');
  });

  it('flags unverified or outdated services with appropriate warning styles', () => {
    const unverified = service.calculateFreshnessVisualProps('srv-unknown', null);
    expect(unverified.badgeStyle).toBe('UNVERIFIED');
    expect(unverified.badgeColor).toBe('#dc2626');

    const staleDate = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString();
    const stale = service.calculateFreshnessVisualProps('srv-old', staleDate);
    expect(stale.badgeStyle).toBe('STALE');
  });
});
