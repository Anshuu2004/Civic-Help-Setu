import { getCurrentActor } from './accessControl';

export const BANNER_KEY = 'civic_correction_banners_v1';

const FIELDS = ['claim', 'correction', 'sourceUrl', 'startsOn', 'expiresOn'];
const empty = () => ({ banners: [], audit: [] });
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export const isReviewer = (actor = getCurrentActor()) => actor?.role === 'admin';

export function isOfficialSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)(gov|nic)\.in$/.test(url.hostname);
  } catch {
    return false;
  }
}

export function validateDraft(draft) {
  if (!draft?.claim?.trim()) return 'Say which claim is being corrected.';
  if (!draft.correction?.trim()) return 'Write the correction.';
  if (!isOfficialSource(draft.sourceUrl)) return 'Give an https link to a .gov.in or .nic.in source.';
  if (!isDate(draft.startsOn) || !isDate(draft.expiresOn)) return 'Give a start and an expiry date.';
  if (draft.expiresOn < draft.startsOn) return 'The expiry date is before the start date.';
  return null;
}

const pick = (draft) => Object.fromEntries(FIELDS.map((key) => [key, draft[key].trim()]));

const record = (state, actor, action, bannerId, version, now) => ({
  ...state,
  audit: [...state.audit, { at: now, by: actor.id, action, bannerId, version }],
});

const fail = (state, error) => ({ ok: false, error, state });

/** Creates a banner, or adds a new version of one. Earlier versions are never changed. */
export function saveDraft(state, draft, { bannerId, now = new Date().toISOString() } = {}) {
  const actor = getCurrentActor();
  if (!actor?.id) return fail(state, 'Sign in to draft a correction.');
  const problem = validateDraft(draft);
  if (problem) return fail(state, problem);
  const existing = bannerId ? state.banners.find((banner) => banner.id === bannerId) : null;
  if (bannerId && !existing) return fail(state, 'That banner does not exist.');

  const id = existing?.id ?? `banner-${state.banners.length + 1}`;
  const number = (existing?.versions.length ?? 0) + 1;
  const version = { ...pick(draft), number, author: actor.id, createdAt: now, status: 'draft' };
  const banners = existing
    ? state.banners.map((banner) =>
        banner.id === id ? { ...banner, versions: [...banner.versions, version] } : banner
      )
    : [...state.banners, { id, versions: [version] }];
  const next = { ...state, banners };
  return { ok: true, state: record(next, actor, existing ? 'edited' : 'drafted', id, number, now) };
}

const setStatus = (state, bannerId, change) => ({
  ...state,
  banners: state.banners.map((banner) =>
    banner.id === bannerId ? { ...banner, versions: banner.versions.map(change) } : banner
  ),
});

/** Only a reviewer can publish, and only the latest version. The version it replaces is kept. */
export function publish(state, bannerId, number, now = new Date().toISOString()) {
  const actor = getCurrentActor();
  if (!isReviewer(actor)) return fail(state, 'Only an authorised reviewer can publish.');
  const banner = state.banners.find((item) => item.id === bannerId);
  const latest = banner?.versions.at(-1);
  if (!latest || latest.number !== number) return fail(state, 'Review the latest version before publishing.');
  if (latest.status !== 'draft') return fail(state, 'This version is not a draft.');
  if (latest.expiresOn < now.slice(0, 10)) return fail(state, 'This correction has already expired.');
  const next = setStatus(state, bannerId, (version) => {
    if (version.number === number) return { ...version, status: 'published', reviewer: actor.id };
    return version.status === 'published' ? { ...version, status: 'replaced' } : version;
  });
  return { ok: true, state: record(next, actor, 'published', bannerId, number, now) };
}

export function withdraw(state, bannerId, now = new Date().toISOString()) {
  const actor = getCurrentActor();
  if (!isReviewer(actor)) return fail(state, 'Only an authorised reviewer can withdraw.');
  const live = state.banners.find((item) => item.id === bannerId)?.versions.find((v) => v.status === 'published');
  if (!live) return fail(state, 'Nothing is published for this banner.');
  const next = setStatus(state, bannerId, (version) =>
    version.number === live.number ? { ...version, status: 'withdrawn' } : version
  );
  return { ok: true, state: record(next, actor, 'withdrawn', bannerId, live.number, now) };
}

/** Published versions inside their dates. Both dates are inclusive. */
export function activeBanners(state, today = new Date().toISOString().slice(0, 10)) {
  return state.banners.flatMap((banner) =>
    banner.versions
      .filter((v) => v.status === 'published' && v.startsOn <= today && today <= v.expiresOn)
      .map((v) => ({ ...v, id: banner.id }))
  );
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadBanners(storage = defaultStorage()) {
  if (!storage) return { ok: false, state: empty(), error: 'This browser does not allow saving.' };
  try {
    const raw = storage.getItem(BANNER_KEY);
    if (!raw) return { ok: true, state: empty() };
    const state = JSON.parse(raw);
    const valid =
      Array.isArray(state?.audit) &&
      Array.isArray(state.banners) &&
      state.banners.every((banner) => Array.isArray(banner?.versions) && banner.versions.length);
    if (!valid) throw new Error('bad data');
    return { ok: true, state };
  } catch {
    return { ok: false, state: empty(), error: 'Saved banners could not be read. They have not been overwritten.' };
  }
}

export function saveBanners(state, storage = defaultStorage()) {
  const current = loadBanners(storage);
  if (!current.ok) return { ok: false, error: current.error };
  try {
    storage.setItem(BANNER_KEY, JSON.stringify(state));
    return { ok: true };
  } catch {
    return { ok: false, error: 'The change could not be saved.' };
  }
}
