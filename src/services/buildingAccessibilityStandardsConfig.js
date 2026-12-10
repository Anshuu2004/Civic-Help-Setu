/**
 * Standards-pack configuration for the public-building accessibility audit (#2751).
 *
 * The core service (buildingAccessibilityWalkthroughService.js, #2731) keeps versioned,
 * immutable packs of min / max / yes-no checks. This module adds what a deployment needs
 * to load a real, jurisdiction-specific pack safely:
 *
 *   - a review status per pack: `synthetic` (invented test data), `pending_review`
 *     (values copied from an official source, not yet checked by a qualified person) or
 *     `reviewed` (checked, with a review reference);
 *   - the jurisdictions a pack applies to;
 *   - the official sources, and a citation (source, clause, page) for every check of a
 *     non-synthetic pack;
 *   - idempotent registration in the core registry, refusing a changed pack that reuses
 *     an id and version;
 *   - a content hash stored with every audit, so an audit is never re-read against a
 *     different pack.
 *
 * The synthetic pack can never be presented as a real standard: its id must contain
 * "SYNTHETIC", it is only offered where synthetic packs are allowed (browser demo, local
 * development, tests), and every export of an audit made with it says so.
 */
import {
  ELEMENTS,
  TEST_STANDARD_PACK,
  listStandards,
  registerStandard,
  resolveStandard,
  stableHash,
} from './buildingAccessibilityWalkthroughService.js';

export const PACK_STATUSES = Object.freeze(['synthetic', 'pending_review', 'reviewed']);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const JURISDICTION_RE = /^[A-Za-z0-9 _.-]{1,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CORE_CHECK_FIELDS = Object.freeze(['id', 'element', 'type', 'unit', 'value', 'expected', 'impact', 'remediation']);

/** The core's synthetic pack, labelled as such. Never offered in production. */
export const SYNTHETIC_PACK_CONFIG = Object.freeze({
  pack: TEST_STANDARD_PACK,
  status: 'synthetic',
  appliesTo: Object.freeze(['*']),
  jurisdictionLabel: 'None (synthetic test data)',
  sources: Object.freeze([]),
  review: null,
});

export const packKey = (pack) => `${pack.id}@${pack.version}`;

/** Only the fields the core evaluates. Labels and citations are metadata kept here. */
export function corePack(pack) {
  return {
    id: pack.id,
    version: pack.version,
    title: pack.title,
    effectiveFrom: pack.effectiveFrom,
    checks: (pack.checks || []).map((c) => {
      const out = {};
      for (const f of CORE_CHECK_FIELDS) if (c[f] !== undefined) out[f] = c[f];
      return out;
    }),
  };
}

/** Hash of the evaluated content of a pack (core stableHash). Stored with each audit. */
export function packContentHash(pack) {
  return stableHash(JSON.stringify(corePack(pack)));
}

const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/**
 * Check the metadata of one pack configuration. The checks themselves are validated by
 * the core registerStandard(). Returns { ok, errors }.
 */
export function validatePackConfig(config) {
  const errors = [];
  if (!config || typeof config !== 'object') return { ok: false, errors: ['config must be an object'] };
  const pack = config.pack;
  if (!pack || typeof pack !== 'object' || !ID_RE.test(pack.id || '')) return { ok: false, errors: ['pack.id is invalid'] };
  if (!Array.isArray(pack.checks) || pack.checks.length === 0) errors.push('pack.checks must be a non-empty array');
  if (!PACK_STATUSES.includes(config.status)) errors.push(`status must be one of ${PACK_STATUSES.join(', ')}`);
  const synthetic = config.status === 'synthetic';
  const namedSynthetic = /SYNTHETIC/i.test(pack.id);
  if (synthetic && !namedSynthetic) errors.push('a synthetic pack id must contain "SYNTHETIC"');
  if (!synthetic && namedSynthetic) errors.push('a pack whose id says SYNTHETIC cannot be marked as a real standard');
  if (!Array.isArray(config.appliesTo) || config.appliesTo.length === 0) errors.push('appliesTo must list "*" or jurisdiction keys');
  else for (const j of config.appliesTo) if (j !== '*' && !(typeof j === 'string' && JURISDICTION_RE.test(j))) errors.push(`appliesTo: invalid jurisdiction ${String(j).slice(0, 40)}`);

  if (!synthetic) {
    if (!isText(config.jurisdictionLabel, 120)) errors.push('jurisdictionLabel is required');
    const sources = Array.isArray(config.sources) ? config.sources : [];
    if (!sources.length) errors.push('at least one official source is required');
    const sourceIds = new Set();
    for (const s of sources) {
      if (!s || !ID_RE.test(s.id || '')) { errors.push('source id is invalid'); continue; }
      sourceIds.add(s.id);
      if (!isText(s.title, 300)) errors.push(`source ${s.id}: title is required`);
      if (!isText(s.publisher, 200)) errors.push(`source ${s.id}: publisher is required`);
      if (typeof s.url !== 'string' || !/^https:\/\/[^\s]+$/.test(s.url)) errors.push(`source ${s.id}: url must be https`);
      if (!isText(s.edition, 80)) errors.push(`source ${s.id}: edition is required`);
    }
    for (const c of Array.isArray(pack.checks) ? pack.checks : []) {
      const cite = c && c.citation;
      if (!cite || !sourceIds.has(cite.sourceId) || !isText(cite.clause, 80)) errors.push(`check ${c && c.id}: citation with a known sourceId and a clause is required`);
      if (!isText(c && c.label, 160)) errors.push(`check ${c && c.id}: label is required`);
    }
  }
  if (config.status === 'reviewed') {
    const r = config.review;
    if (!r || !DATE_RE.test(r.reviewedOn || '') || !ID_RE.test(r.reviewerRef || '') || !isText(r.reference, 200)) {
      errors.push('a reviewed pack needs review { reviewedOn, reviewerRef, reference }');
    }
  } else if (config.review !== null && config.review !== undefined) {
    errors.push('only a reviewed pack can carry a review record');
  }
  for (const c of Array.isArray(pack.checks) ? pack.checks : []) {
    if (c && !ELEMENTS.includes(c.element)) errors.push(`check ${c.id}: unknown element`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

/**
 * Validate and register pack configurations in the core registry. A pack already
 * registered with the same content is accepted (idempotent); the same id and version
 * with different content is refused, as the core does. Returns { ok, configs, errors }.
 */
export function registerPackConfigs(configs) {
  const errors = [];
  const accepted = [];
  const seen = new Set();
  for (const config of Array.isArray(configs) ? configs : []) {
    const v = validatePackConfig(config);
    if (!v.ok) { errors.push(...v.errors.map((e) => `${config && config.pack && config.pack.id}: ${e}`)); continue; }
    const key = packKey(config.pack);
    if (seen.has(key)) { errors.push(`${key}: listed twice`); continue; }
    seen.add(key);
    const hash = packContentHash(config.pack);
    if (listStandards().includes(key)) {
      if (packContentHash(resolveStandard(config.pack.id, config.pack.version)) !== hash) {
        errors.push(`${key}: a different pack with this id and version is already registered`);
        continue;
      }
    } else {
      try {
        registerStandard(corePack(config.pack));
      } catch (err) {
        errors.push(`${key}: ${err && err.message ? err.message : 'rejected'}`);
        continue;
      }
    }
    accepted.push(Object.freeze({ ...config, key, contentHash: hash }));
  }
  return { ok: errors.length === 0, configs: accepted, errors };
}

const matchesJurisdiction = (config, jurisdiction) => {
  const key = String(jurisdiction || '').trim().toLowerCase();
  return config.appliesTo.some((j) => j === '*' || String(j).toLowerCase() === key);
};

/** Packs usable for a building in this jurisdiction. Synthetic packs only when allowed. */
export function packsForJurisdiction(configs, jurisdiction, { allowSynthetic = false } = {}) {
  return configs.filter((c) => (allowSynthetic || c.status !== 'synthetic') && matchesJurisdiction(c, jurisdiction));
}

/** Data for the form and the standards view: no functions, citations included. */
export function packSummary(config) {
  const pack = config.pack;
  return {
    key: packKey(pack),
    id: pack.id,
    version: pack.version,
    title: pack.title,
    effectiveFrom: pack.effectiveFrom,
    status: config.status,
    appliesTo: [...config.appliesTo],
    jurisdictionLabel: config.jurisdictionLabel || '',
    contentHash: config.contentHash || packContentHash(pack),
    sources: (config.sources || []).map((s) => ({ id: s.id, title: s.title, publisher: s.publisher, url: s.url, edition: s.edition })),
    review: config.review ? { ...config.review } : null,
    checks: pack.checks.map((c) => ({
      id: c.id,
      element: c.element,
      type: c.type,
      unit: c.unit || null,
      value: c.value === undefined ? null : c.value,
      expected: c.expected === undefined ? null : c.expected,
      impact: c.impact,
      remediation: c.remediation,
      label: c.label || null,
      citation: c.citation ? { ...c.citation } : null,
    })),
  };
}

/** English notice about the pack, added to every report and export. */
export function packNotice(summary) {
  const name = `${summary.id} version ${summary.version}`;
  if (summary.status === 'synthetic') {
    return `Standards pack ${name} is a SYNTHETIC TEST PACK. Its values are invented and are not a real accessibility standard. Do not use this report for a real building.`;
  }
  if (summary.status === 'pending_review') {
    return `Standards pack ${name} is PENDING REVIEW. Its values cite the official source listed, but a qualified person has not yet checked them.`;
  }
  const r = summary.review || {};
  return `Standards pack ${name} was reviewed on ${r.reviewedOn} (reference ${r.reference}).`;
}

/**
 * Parse ACCESSIBILITY_AUDIT_STANDARDS_JSON (a JSON array of pack configurations).
 * Empty or unset means no extra packs. Invalid JSON is an error, never ignored.
 */
export function parsePackConfigsJson(text) {
  if (text === undefined || text === null || String(text).trim() === '') return { ok: true, configs: [] };
  try {
    const parsed = JSON.parse(String(text));
    if (!Array.isArray(parsed)) return { ok: false, configs: [], errors: ['must be a JSON array of pack configurations'] };
    return { ok: true, configs: parsed };
  } catch {
    return { ok: false, configs: [], errors: ['is not valid JSON'] };
  }
}
