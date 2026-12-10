// Adventure map engine (#2973). It decides which chapters are unlocked and keeps progress. The only thing
// ever stored is the list of finished chapter ids, in this browser. Nothing is sent anywhere.

export const STORAGE_KEY = 'civicbridge_adventure_v1';
const OFFICIAL_HOST = /(^|\.)(gov\.in|nic\.in)$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const plain = (v) => text(v).length > 0 && !/[<>]/.test(text(v));

function official(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

export function validateAdventure(a) {
  const problems = [];
  if (!a || typeof a !== 'object') return ['adventure is missing'];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text(a.slug))) problems.push('slug must be lowercase words joined by hyphens');
  if (!Number.isInteger(a.issue) || a.issue <= 0) problems.push('issue must be the GitHub issue number');
  ['title', 'summary', 'jurisdiction', 'fictional'].forEach((k) => {
    if (!plain(a[k])) problems.push(`needs ${k}`);
  });
  const sources = Array.isArray(a.sources) ? a.sources : [];
  if (sources.length === 0) problems.push('needs at least one official source');
  sources.forEach((s, i) => {
    if (!plain(s?.label)) problems.push(`source ${i + 1} needs a label`);
    if (!official(s?.url)) problems.push(`source ${i + 1} must be an https link on a gov.in or nic.in site`);
    if (!ISO_DAY.test(text(s?.checkedOn)) || Number.isNaN(Date.parse(s.checkedOn))) problems.push(`source ${i + 1} needs a last-verified date as YYYY-MM-DD`);
  });
  const chapters = Array.isArray(a.chapters) ? a.chapters : [];
  if (chapters.length < 3) problems.push('needs at least 3 chapters');
  const ids = new Set(chapters.map((c) => c?.id));
  if (ids.size !== chapters.length) problems.push('chapter ids must be unique');
  if (!chapters.some((c) => Array.isArray(c?.requires) && c.requires.length === 0)) problems.push('needs a chapter with no prerequisite to start from');
  chapters.forEach((c) => {
    const where = `chapter "${c?.id}"`;
    ['title', 'lifeEvent', 'story'].forEach((k) => {
      if (!plain(c?.[k])) problems.push(`${where} needs ${k}`);
    });
    (Array.isArray(c?.requires) ? c.requires : []).forEach((r) => {
      if (!ids.has(r)) problems.push(`${where} requires "${r}", which does not exist`);
      if (r === c.id) problems.push(`${where} requires itself`);
    });
    const cards = Array.isArray(c?.cards) ? c.cards : [];
    if (cards.length === 0) problems.push(`${where} needs service cards`);
    cards.forEach((card, i) => {
      ['service', 'what', 'where'].forEach((k) => {
        if (!plain(card?.[k])) problems.push(`${where} card ${i + 1} needs ${k}`);
      });
      if (!sources[card?.source]) problems.push(`${where} card ${i + 1} needs a source (every service fact has a source and a verified date)`);
    });
    ['takeaways', 'checklist'].forEach((k) => {
      const list = Array.isArray(c?.[k]) ? c[k] : [];
      if (list.length === 0 || !list.every(plain)) problems.push(`${where} needs ${k}`);
    });
  });
  // No cycles: each chapter must be reachable by finishing others in some order.
  const done = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    chapters.forEach((c) => {
      if (!done.has(c.id) && (c.requires || []).every((r) => done.has(r))) {
        done.add(c.id);
        grew = true;
      }
    });
  }
  chapters.filter((c) => !done.has(c.id)).forEach((c) => problems.push(`chapter "${c.id}" can never be unlocked (a prerequisite loop)`));
  const everything = JSON.stringify(a);
  if (/\b(coin|reward|prize|lucky|random|paid|buy|purchase)\b/i.test(everything)) problems.push('no paid or random reward mechanics');
  return problems;
}

export function isUnlocked(chapter, finished) {
  return chapter.requires.every((r) => finished.includes(r));
}

export function lockedReason(adventure, chapter, finished) {
  const missing = chapter.requires.filter((r) => !finished.includes(r)).map((r) => adventure.chapters.find((c) => c.id === r)?.title || r);
  return missing.length ? `Finish ${missing.join(' and ')} first.` : '';
}

export function finish(adventure, finished, id) {
  const chapter = adventure.chapters.find((c) => c.id === id);
  if (!chapter || !isUnlocked(chapter, finished) || finished.includes(id)) return finished;
  return [...finished, id];
}

// Loads only known chapter ids from storage, and ignores anything else.
export function loadProgress(adventure, storage) {
  try {
    const raw = JSON.parse(storage.getItem(`${STORAGE_KEY}:${adventure.slug}`) || '[]');
    if (!Array.isArray(raw)) return [];
    const known = new Set(adventure.chapters.map((c) => c.id));
    const ok = [];
    adventure.chapters.forEach((c) => {
      if (raw.includes(c.id) && known.has(c.id) && c.requires.every((r) => ok.includes(r))) ok.push(c.id);
    });
    return ok;
  } catch {
    return [];
  }
}

export function saveProgress(adventure, storage, finished) {
  try {
    storage.setItem(`${STORAGE_KEY}:${adventure.slug}`, JSON.stringify(finished));
    return true;
  } catch {
    return false;
  }
}

export function clearProgress(adventure, storage) {
  try {
    storage.removeItem(`${STORAGE_KEY}:${adventure.slug}`);
  } catch {
    // Storage may be blocked; there is nothing to clear then.
  }
}

export function latestVerified(adventure) {
  return adventure.sources.map((s) => s.checkedOn).sort().pop() || null;
}

export function loadAdventures() {
  const modules = import.meta.glob('../data/civicAdventure/*.js', { eager: true });
  return Object.values(modules).map((m) => m.default).filter(Boolean).sort((a, b) => a.issue - b.issue);
}

export function findAdventure(slug, adventures = loadAdventures()) {
  return adventures.find((a) => a.slug === slug) || null;
}
