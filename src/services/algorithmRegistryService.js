export const IMPACT_LEVELS = [
  { id: 'low', label: 'Low impact: gives general help only' },
  { id: 'high', label: 'High impact: can affect access to a service, money, rights or safety' },
];

/** Only a reviewer may publish. Anyone may read or write a draft. Unknown roles may do neither. */
export const PERMISSIONS = {
  read: ['viewer', 'owner', 'reviewer'],
  draft: ['viewer', 'owner', 'reviewer'],
  publish: ['reviewer'],
};

export const can = (role, action) => Boolean(PERMISSIONS[action]?.includes(role));

export const TEXT_FIELDS = [
  { id: 'name', label: 'Tool name' },
  { id: 'owner', label: 'Owning team (no personal contact details)' },
  { id: 'purpose', label: 'Purpose' },
  { id: 'inputs', label: 'Inputs it uses' },
  { id: 'limitations', label: 'Known limitations' },
];

export const OVERSIGHT_FIELDS = [
  { id: 'reviewerRole', label: 'Who checks its results' },
  { id: 'process', label: 'How a person can overrule it' },
  { id: 'appeal', label: 'How a resident can challenge a result' },
];

export const DUE_SOON_DAYS = 30;

// "not guaranteed" and "never error-free" are limitations, so negated wording is allowed.
const ABSOLUTE_CLAIM =
  /(?<!\b(?:not|no|never)\s(?:be\s)?)\b(guarantee[ds]?|error[- ]free|bias[- ]free|unbiased|infallible|never wrong|always (?:correct|right|accurate)|(?:highly|fully|perfectly) accurate)\b/i;
const MEASURED_CLAIM = /\d+(?:\.\d+)?\s*(?:%|percent\b)/i;
const CONTACT_OR_ID = /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\d[ -]?){10,}/;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Days since 1970 for a real YYYY-MM-DD date, otherwise null. */
export function dayNumber(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time / 86400000;
}

const isHttps = (value) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

export function validateEntry(entry = {}, today) {
  const errors = [];
  TEXT_FIELDS.forEach(({ id, label }) => {
    const value = text(entry[id]);
    if (!value) errors.push(`${label} is required.`);
    else if (ABSOLUTE_CLAIM.test(value)) errors.push(`${label} makes an absolute performance claim. Remove it.`);
    else if (MEASURED_CLAIM.test(value)) errors.push(`${label} quotes a figure. Move it to a claim with evidence.`);
    if (CONTACT_OR_ID.test(value)) errors.push(`${label} must not contain email addresses, phone or ID numbers.`);
  });
  if (!(entry.dataCategories || []).some((item) => text(item))) {
    errors.push('List the data categories, or write "No personal data".');
  }
  if (!IMPACT_LEVELS.some((level) => level.id === entry.impact)) errors.push('Choose an impact level.');
  if (entry.impact === 'high') {
    OVERSIGHT_FIELDS.forEach(({ id, label }) => {
      if (!text(entry.oversight?.[id])) errors.push(`High impact tools need human oversight: ${label.toLowerCase()}.`);
    });
  }
  const review = dayNumber(entry.reviewDate);
  if (review === null) errors.push('Give the next review date as YYYY-MM-DD.');
  else if (review < dayNumber(today)) errors.push('The next review date cannot be in the past.');
  (entry.claims || []).forEach((claim, index) => {
    const label = `Claim ${index + 1}`;
    if (!text(claim.text)) errors.push(`${label} has no wording.`);
    if (ABSOLUTE_CLAIM.test(text(claim.text))) errors.push(`${label} is an absolute claim, which cannot be published.`);
    if (!isHttps(claim.evidenceUrl)) errors.push(`${label} needs an https link to its evidence.`);
    const measured = dayNumber(claim.measuredOn);
    if (measured === null || measured > dayNumber(today)) errors.push(`${label} needs the past date it was measured.`);
  });
  return { ok: errors.length === 0, errors };
}

/** A tool is current through its review date and overdue from the next day. */
export function reviewStatus(entry, today) {
  const review = dayNumber(entry?.reviewDate);
  if (review === null) return 'overdue';
  const left = review - dayNumber(today);
  if (left < 0) return 'overdue';
  return left <= DUE_SOON_DAYS ? 'due-soon' : 'current';
}

export const latest = (tool) => tool.versions[tool.versions.length - 1];

const FIELDS = [...TEXT_FIELDS.map((field) => field.id), 'dataCategories', 'impact', 'oversight', 'reviewDate', 'claims'];

export const changedFields = (before = {}, after = {}) =>
  FIELDS.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));

/** Returns a new registry with one more version. Earlier versions are never edited. */
export function publishVersion(registry, id, entry, { role, note, today }) {
  if (!can(role, 'publish')) return { ok: false, errors: ['Only a reviewer can publish a registry entry.'] };
  if (!text(id)) return { ok: false, errors: ['The tool needs an identifier.'] };
  const checked = validateEntry(entry, today);
  if (!checked.ok) return checked;
  if (!text(note)) return { ok: false, errors: ['Say what changed in this version.'] };
  const tool = registry.find((item) => item.id === id);
  const changed = changedFields(tool ? latest(tool).entry : undefined, entry);
  if (!changed.length) return { ok: false, errors: ['Nothing changed since the last version.'] };
  const version = {
    version: tool ? latest(tool).version + 1 : 1,
    date: today,
    note: text(note),
    changed,
    entry: structuredClone(entry),
  };
  const next = tool
    ? registry.map((item) => (item.id === id ? { ...item, versions: [...item.versions, version] } : item))
    : [...registry, { id, versions: [version] }];
  return { ok: true, errors: [], registry: next };
}

/** Plain text a contributor can send to a reviewer. Produced only for a valid draft. */
export function proposalText(entry, today) {
  const checked = validateEntry(entry, today);
  if (!checked.ok) return checked;
  const lines = ['Registry entry for review', ...TEXT_FIELDS.map(({ id, label }) => `${label}: ${text(entry[id])}`)];
  lines.push(`Data categories: ${entry.dataCategories.map(text).filter(Boolean).join(', ')}`);
  lines.push(`Impact: ${entry.impact}`);
  if (entry.impact === 'high') {
    OVERSIGHT_FIELDS.forEach(({ id, label }) => lines.push(`${label}: ${text(entry.oversight[id])}`));
  }
  lines.push(`Next review: ${entry.reviewDate}`);
  return { ok: true, errors: [], text: lines.join('\n') };
}
