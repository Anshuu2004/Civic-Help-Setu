import { describe, it, expect } from 'vitest';
import { ALGORITHM_REGISTRY } from '../data/algorithmRegistry.js';
import { can, latest, proposalText, publishVersion, reviewStatus, validateEntry } from './algorithmRegistryService.js';

const today = '2026-12-01';
const entry = {
  name: 'Queue sorter',
  owner: 'Service desk team',
  purpose: 'Orders requests by age.',
  inputs: 'Request date.',
  limitations: 'Results are not guaranteed and may be wrong for undated requests.',
  dataCategories: ['Request date'],
  impact: 'low',
  reviewDate: '2027-01-31',
};
const publish = (registry, value, extra = {}) =>
  publishVersion(registry, 'queue', value, { role: 'reviewer', note: 'Update.', today, ...extra });

describe('validateEntry', () => {
  it('accepts a complete entry and every seeded entry', () => {
    expect(validateEntry(entry, today)).toEqual({ ok: true, errors: [] });
    ALGORITHM_REGISTRY.forEach((tool) => expect(validateEntry(latest(tool).entry, today).errors).toEqual([]));
  });

  it('reports every missing field', () => {
    expect(validateEntry({}, today).errors).toHaveLength(8);
  });

  it('requires all oversight details for high impact tools', () => {
    const high = { ...entry, impact: 'high', oversight: { reviewerRole: 'Desk lead' } };
    expect(validateEntry(high, today).errors).toHaveLength(2);
    const full = { ...high, oversight: { reviewerRole: 'Desk lead', process: 'Reorder by hand', appeal: 'Ask the desk' } };
    expect(validateEntry(full, today).ok).toBe(true);
  });

  it.each(['It is error-free.', 'Results are guaranteed.', 'It is 98% accurate.'])('rejects the claim "%s"', (purpose) => {
    expect(validateEntry({ ...entry, purpose }, today).ok).toBe(false);
  });

  it('accepts a figure only as a claim with dated https evidence', () => {
    const claim = { text: 'Sorted 98% of test requests correctly.', evidenceUrl: 'https://example.org/report', measuredOn: today };
    expect(validateEntry({ ...entry, claims: [claim] }, today).ok).toBe(true);
    for (const bad of [{ evidenceUrl: 'http://example.org' }, { measuredOn: '2026-12-02' }, { text: 'Never wrong.' }]) {
      expect(validateEntry({ ...entry, claims: [{ ...claim, ...bad }] }, today).ok).toBe(false);
    }
  });

  it('rejects contact details, ID numbers and impossible or past review dates', () => {
    const bad = [{ owner: 'a.person@example.org' }, { inputs: '1234 5678 9012' }, { reviewDate: '2027-02-30' }, { reviewDate: '2026-11-30' }];
    bad.forEach((change) => expect(validateEntry({ ...entry, ...change }, today).ok).toBe(false));
  });
});

describe('reviewStatus', () => {
  it('handles the boundaries', () => {
    const at = (reviewDate) => reviewStatus({ reviewDate }, today);
    expect(at('2026-11-30')).toBe('overdue');
    expect(at('2026-12-01')).toBe('due-soon');
    expect(at('2026-12-31')).toBe('due-soon');
    expect(at('2027-01-01')).toBe('current');
    expect(at(undefined)).toBe('overdue');
  });
});

describe('permissions and versions', () => {
  it('lets only a reviewer publish', () => {
    for (const role of ['viewer', 'owner', undefined, 'admin']) {
      expect(publish([], entry, { role }).ok).toBe(false);
    }
    expect(can('stranger', 'read')).toBe(false);
  });

  it('adds versions without touching earlier ones', () => {
    const first = publish([], entry).registry;
    const second = publish(first, { ...entry, purpose: 'Orders open requests by age.' }).registry;
    expect(first[0].versions).toHaveLength(1);
    expect(latest(second[0])).toMatchObject({ version: 2, changed: ['purpose'] });
    expect(second[0].versions[0].entry.purpose).toBe(entry.purpose);
  });

  it('refuses a version with no change or no note', () => {
    const first = publish([], entry).registry;
    expect(publish(first, entry).ok).toBe(false);
    expect(publish(first, { ...entry, name: 'Sorter' }, { note: ' ' }).ok).toBe(false);
  });

  it('gives proposal text only for a valid draft', () => {
    expect(proposalText(entry, today).text).toContain('Impact: low');
    expect(proposalText({ ...entry, owner: '' }, today).text).toBeUndefined();
  });
});
