import { describe, it, expect, afterEach } from 'vitest';
import {
  BANNER_KEY,
  activeBanners,
  isOfficialSource,
  loadBanners,
  publish,
  saveBanners,
  saveDraft,
  validateDraft,
  withdraw,
} from './correctionBannerService.js';
import { setCurrentActor } from './accessControl';

const draft = {
  claim: 'The office is closed all month.',
  correction: 'The office is open on weekdays.',
  sourceUrl: 'https://example.gov.in/notice',
  startsOn: '2026-12-01',
  expiresOn: '2026-12-10',
};
const now = '2026-11-30T10:00:00.000Z';
const citizen = { id: 'asha', role: 'citizen' };
const admin = { id: 'ravi', role: 'admin' };
const start = () => {
  setCurrentActor(citizen);
  return saveDraft({ banners: [], audit: [] }, draft, { now }).state;
};

describe('correctionBannerService', () => {
  afterEach(() => setCurrentActor(null));

  it('requires an official source and sensible dates', () => {
    expect(isOfficialSource('https://pib.gov.in/x')).toBe(true);
    expect(isOfficialSource('http://pib.gov.in')).toBe(false);
    expect(isOfficialSource('https://gov.in.example.com')).toBe(false);
    expect(isOfficialSource('https://notgov.in')).toBe(false);
    expect(validateDraft({ ...draft, expiresOn: '2026-11-01' })).toContain('before');
    expect(validateDraft({ ...draft, startsOn: '' })).toContain('date');
    expect(validateDraft({ ...draft, claim: ' ' })).toContain('claim');
  });

  it('lets only a reviewer publish or withdraw', () => {
    const state = start();
    expect(publish(state, 'banner-1', 1, now).ok).toBe(false);
    setCurrentActor(null);
    expect(saveDraft(state, draft).ok).toBe(false);
    expect(publish(state, 'banner-1', 1, now).ok).toBe(false);
    setCurrentActor(admin);
    const published = publish(state, 'banner-1', 1, now).state;
    expect(published.banners[0].versions[0]).toMatchObject({ status: 'published', reviewer: 'ravi' });
    setCurrentActor(citizen);
    expect(withdraw(published, 'banner-1').ok).toBe(false);
  });

  it('shows a banner only from its start date to its expiry date', () => {
    const state = start();
    expect(activeBanners(state, '2026-12-05')).toEqual([]);
    setCurrentActor(admin);
    const live = publish(state, 'banner-1', 1, now).state;
    expect(activeBanners(live, '2026-11-30')).toEqual([]);
    expect(activeBanners(live, '2026-12-01')).toHaveLength(1);
    expect(activeBanners(live, '2026-12-10')).toHaveLength(1);
    expect(activeBanners(live, '2026-12-11')).toEqual([]);
    expect(activeBanners(withdraw(live, 'banner-1', now).state, '2026-12-05')).toEqual([]);
  });

  it('keeps earlier versions and audits every change', () => {
    const state = start();
    setCurrentActor(admin);
    const first = publish(state, 'banner-1', 1, now).state;
    const edit = saveDraft(first, { ...draft, correction: 'Open Monday to Friday.' }, { bannerId: 'banner-1', now }).state;
    expect(activeBanners(edit, '2026-12-05')[0].correction).toBe(draft.correction);
    expect(publish(edit, 'banner-1', 1, now).ok).toBe(false);
    const second = publish(edit, 'banner-1', 2, now).state;
    expect(second.banners[0].versions.map((v) => v.status)).toEqual(['replaced', 'published']);
    expect(second.banners[0].versions[0].correction).toBe(draft.correction);
    expect(second.audit.map((e) => e.action)).toEqual(['drafted', 'published', 'edited', 'published']);
  });

  it('refuses expired and unknown banners', () => {
    const state = start();
    setCurrentActor(admin);
    expect(publish(state, 'banner-1', 1, '2027-01-01T00:00:00Z').error).toContain('expired');
    expect(publish(state, 'banner-9', 1, now).ok).toBe(false);
    expect(saveDraft(state, draft, { bannerId: 'banner-9' }).ok).toBe(false);
  });

  it('does not overwrite saved data it cannot read', () => {
    const store = new Map([[BANNER_KEY, '{broken']]);
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect(loadBanners(storage).ok).toBe(false);
    expect(saveBanners(start(), storage).ok).toBe(false);
    expect(store.get(BANNER_KEY)).toBe('{broken');
  });
});
