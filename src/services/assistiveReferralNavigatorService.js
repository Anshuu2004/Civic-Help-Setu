/**
 * Disability certificate and assistive-service referral navigator (#2812).
 *
 * A pure, dependency-free core with an injectable clock. It maps verified referral
 * pathways, the requirements of each service and the accessibility of facilities, and it
 * tracks a referral case through a configurable workflow with human review.
 *
 * What it is NOT: it does not diagnose, infer or grade a disability, accept images or
 * medical reports, decide eligibility, or deny a service. Needs are self-declared service
 * needs and functional access needs (for example "step-free entrance"); they are used to
 * rank and explain pathways and facilities, never to exclude anyone. Every automated
 * output is advisory and carries its reasons, a confidence value, its sources and a
 * non-digital alternative.
 *
 * What it covers:
 *  - a versioned registry of pathways and facilities, changed only by a proposal from one
 *    person and a publish by a different person; each fact carries an official https
 *    source with a citation, a locator and a last-verified date, and is shown as verified
 *    only while that date is fresh;
 *  - navigate(): deterministic ranking with a rule-match confidence (not a probability),
 *    the steps, requirements, citations, matching accessible facilities and the
 *    counter-assisted route;
 *  - referral cases with a configurable workflow, role checks, timestamps, evidence
 *    provenance (metadata only, never document content), duplicate detection, a
 *    requirement-readiness check that only informs the reviewer, correction requests,
 *    one appeal on a closed case decided by a different person, and withdrawal;
 *  - counter-assisted and offline batch capture with idempotency keys;
 *  - graceful degradation when an external system is down (cases are still accepted);
 *  - multilingual, mobile-friendly status tracking with a caller-supplied label table
 *    (an unreviewed translation is never invented here) and a short plain-text form;
 *  - a notification outbox of intents, retention sweep, erase on request, and a
 *    hash-chained audit that holds only a short hash of the beneficiary.
 *
 * No storage, network or UI. Nothing here is real agency data, a real law or a statistic;
 * pathways and facilities must come from the owning department with a source. Tests use
 * clearly synthetic fixtures.
 */

import { sha256Hex, hashAuditEvent, verifyAuditChain } from './serviceReferralGraphService.js';

export { verifyAuditChain };

export const SCHEMA_VERSION = 1;

export const SERVICE_NEEDS = Object.freeze([
  'disability_certificate', 'assistive_device', 'mobility_aid', 'communication_support',
  'education_support', 'livelihood_support', 'counselling',
]);
export const ACCESS_NEEDS = Object.freeze(['mobility', 'vision', 'hearing', 'communication']);
export const FACILITY_FEATURES = Object.freeze([
  'stepFree', 'accessibleToilet', 'brailleSignage', 'screenReaderKiosk', 'hearingLoop', 'signLanguage',
]);
const FEATURES_FOR_NEED = Object.freeze({
  mobility: ['stepFree', 'accessibleToilet'],
  vision: ['brailleSignage', 'screenReaderKiosk'],
  hearing: ['hearingLoop', 'signLanguage'],
  communication: ['signLanguage'],
});
export const CHANNELS = Object.freeze(['online', 'counter_assisted', 'phone', 'offline_counter']);
export const EVIDENCE_PROVENANCE = Object.freeze(['citizen_presented', 'counter_sighted', 'agency_record']);
export const CORRECTION_REASONS = Object.freeze(['missing_item', 'unclear_item', 'wrong_pathway', 'data_entry_error', 'other']);

export const DEFAULT_WORKFLOW = Object.freeze({
  draft: Object.freeze(['submitted', 'withdrawn']),
  submitted: Object.freeze(['under_review', 'withdrawn']),
  under_review: Object.freeze(['needs_correction', 'routed', 'closed_no_pathway']),
  needs_correction: Object.freeze(['submitted', 'withdrawn']),
  routed: Object.freeze(['completed', 'withdrawn']),
  completed: Object.freeze([]),
  closed_no_pathway: Object.freeze([]),
  withdrawn: Object.freeze([]),
});

export const DEFAULT_CONFIG = Object.freeze({
  sourceMaxAgeDays: 180,
  facilityFactMaxAgeDays: 365,
  retentionDays: 180,
  appealResponseDays: 15,
  duplicateWindowDays: 30,
  maxOfflineBatch: 100,
  maxOfflineAgeDays: 30,
  maxCases: 20000,
  workflow: DEFAULT_WORKFLOW,
});

/** Default English state labels. Other languages must be supplied (and reviewed) by the department. */
export const DEFAULT_LABELS = Object.freeze({
  en: Object.freeze({
    draft: 'Started, not yet sent',
    submitted: 'Received. A staff member will look at it.',
    under_review: 'A staff member is checking your request.',
    needs_correction: 'We need a small correction or one more item from you.',
    routed: 'Sent to the service. Please see the place and time given.',
    completed: 'Completed.',
    closed_no_pathway: 'We could not find a matching service. You can appeal or visit a counter.',
    withdrawn: 'Withdrawn by you.',
    help: 'You can always visit a service counter or call the helpline. No automatic check ever refuses a service.',
  }),
});

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const BEN_RE = /^ben_[a-z0-9]{16,64}$/;
const JURISDICTION_RE = /^[A-Z]{2}(-[A-Z0-9]{1,6})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LANG_RE = /^[a-z]{2,3}$/;
const OWN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** Keys that would carry a diagnosis, an image, a medical record or direct identifiers. */
const FORBIDDEN_KEY_RE = /(image|photo|video|scan|diagnos|medical|report|percent|aadhaar|phone|email|name|address|dob|birth|document_content|file)/i;
const PERSONAL_RE = /(\d[\s-]?){10,}|[^\s@]+@[^\s@]+/;

const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });
const iso = (ms) => new Date(ms).toISOString();
const shortHash = (ref) => sha256Hex(`ben|${ref}`).slice(0, 12);
const clean = (v, max = 200) =>
  typeof v === 'string' ? v.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const ageDays = (dateStr, nowMs) => Math.floor((nowMs - Date.parse(`${dateStr}T00:00:00Z`)) / DAY_MS);

const PERMISSIONS = {
  counter_agent: ['create_assisted', 'resubmit_assisted', 'sync_offline'],
  reviewer: ['review'],
  facility_coordinator: ['complete'],
  registry_editor: ['propose_registry'],
  approver: ['publish_registry', 'decide_appeal'],
  operator: ['external_status', 'sweep'],
  privacy_officer: ['erase'],
  auditor: ['export_audit'],
};

export function can(actor, permission) {
  return Boolean(actor && typeof actor.id === 'string' && ID_RE.test(actor.id) && (PERMISSIONS[actor.role] || []).includes(permission));
}

/** Find a diagnosis, image, record or identifier key anywhere in an input. Returns its path or null. */
export function findForbiddenPayload(value, path = '', depth = 0) {
  if (depth > 6) return path || 'depth';
  if (typeof value === 'string') return value.length > 600 || /^[A-Za-z0-9+/=_-]{120,}$/.test(value) ? path || 'blob' : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenPayload(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) {
      if (OWN_KEYS.has(k) || FORBIDDEN_KEY_RE.test(k)) return `${path}.${k}`.replace(/^\./, '');
      const hit = findForbiddenPayload(value[k], `${path}.${k}`.replace(/^\./, ''), depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

/* ----------------------------------------------------------------- registry */

function validSource(s, nowMs) {
  return Boolean(
    s && typeof s.url === 'string' && /^https:\/\/[^\s/]+\.[^\s/]+/.test(s.url) && s.url.length <= 300
    && clean(s.citation, 200) && clean(s.locator, 100) && DATE_RE.test(s.lastVerified || '')
    && Date.parse(`${s.lastVerified}T00:00:00Z`) <= nowMs,
  );
}

/** Validate a registry. Pure. Returns { ok, errors[], warnings[], value }. */
export function validateRegistry(input, nowMs = Date.now(), config = DEFAULT_CONFIG) {
  const errors = [];
  const warnings = [];
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const k of Object.keys(src)) if (OWN_KEYS.has(k)) return { ok: false, errors: ['forbidden_key'], warnings, value: null };
  const pathways = Array.isArray(src.pathways) ? src.pathways : [];
  const facilities = Array.isArray(src.facilities) ? src.facilities : [];
  if (!pathways.length) errors.push('no_pathways');
  const ids = new Set();
  const out = { pathways: [], facilities: [] };
  for (const p of pathways) {
    const id = p && typeof p.id === 'string' && ID_RE.test(p.id) ? p.id : null;
    if (!id) { errors.push('pathway_id_invalid'); continue; }
    if (ids.has(id)) errors.push(`duplicate_id:${id}`);
    ids.add(id);
    if (!SERVICE_NEEDS.includes(p.serviceNeed)) errors.push(`pathway_need_invalid:${id}`);
    if (typeof p.jurisdiction !== 'string' || !JURISDICTION_RE.test(p.jurisdiction)) errors.push(`pathway_jurisdiction_invalid:${id}`);
    if (!clean(p.title, 120)) errors.push(`pathway_title_missing:${id}`);
    if (!clean(p.agency, 120)) errors.push(`pathway_agency_missing:${id}`);
    const steps = Array.isArray(p.steps) ? p.steps : [];
    if (!steps.length) errors.push(`pathway_steps_missing:${id}`);
    for (const s of steps) if (!clean(s?.label, 200) || !clean(s?.nonDigitalAlternative, 200)) errors.push(`step_incomplete:${id}`);
    const reqs = Array.isArray(p.requirements) ? p.requirements : [];
    const reqIds = new Set();
    for (const r of reqs) {
      if (!r || typeof r.id !== 'string' || !ID_RE.test(r.id) || reqIds.has(r.id) || !clean(r.label, 160)) errors.push(`requirement_invalid:${id}`);
      else reqIds.add(r.id);
    }
    const sources = Array.isArray(p.sources) ? p.sources : [];
    if (!sources.length) warnings.push(`pathway_unsourced:${id}`);
    for (const s of sources) if (!validSource(s, nowMs)) errors.push(`source_invalid:${id}`);
    out.pathways.push({
      id, serviceNeed: p.serviceNeed, jurisdiction: p.jurisdiction, title: clean(p.title, 120), agency: clean(p.agency, 120),
      steps: steps.map((s) => ({ label: clean(s?.label, 200), nonDigitalAlternative: clean(s?.nonDigitalAlternative, 200) })),
      requirements: reqs.map((r) => ({ id: r.id, label: clean(r.label, 160) })),
      sources: sources.map((s) => ({ url: s.url, citation: clean(s.citation, 200), locator: clean(s.locator, 100), lastVerified: s.lastVerified })),
    });
  }
  for (const f of facilities) {
    const id = f && typeof f.id === 'string' && ID_RE.test(f.id) ? f.id : null;
    if (!id) { errors.push('facility_id_invalid'); continue; }
    if (ids.has(id)) errors.push(`duplicate_id:${id}`);
    ids.add(id);
    if (typeof f.jurisdiction !== 'string' || !JURISDICTION_RE.test(f.jurisdiction)) errors.push(`facility_jurisdiction_invalid:${id}`);
    if (!clean(f.name, 120)) errors.push(`facility_name_missing:${id}`);
    const serves = Array.isArray(f.pathways) ? f.pathways : [];
    for (const pid of serves) if (!pathways.some((p) => p && p.id === pid)) errors.push(`facility_unknown_pathway:${id}`);
    const acc = {};
    for (const [feat, fact] of Object.entries(f.accessibility || {})) {
      if (!FACILITY_FEATURES.includes(feat)) { errors.push(`facility_feature_unknown:${id}`); continue; }
      if (typeof fact?.value !== 'boolean' || !DATE_RE.test(fact.verifiedAt || '') || !clean(fact.citation, 200)) errors.push(`facility_fact_invalid:${id}`);
      else acc[feat] = { value: fact.value, verifiedAt: fact.verifiedAt, citation: clean(fact.citation, 200) };
    }
    out.facilities.push({
      id, name: clean(f.name, 120), jurisdiction: f.jurisdiction, pathways: serves.filter((x) => typeof x === 'string'),
      accessibility: acc, counterAssisted: f.counterAssisted === true, homeVisit: f.homeVisit === true,
    });
  }
  if (config.sourceMaxAgeDays < 1) errors.push('config_invalid');
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings, value: errors.length ? null : out };
}

/** Is a pathway currently verified? Needs one official source that is fresh. */
export function pathwayVerification(pathway, nowMs, config = DEFAULT_CONFIG) {
  const fresh = pathway.sources.filter((s) => ageDays(s.lastVerified, nowMs) <= config.sourceMaxAgeDays);
  if (!pathway.sources.length) return { verified: false, reason: 'no_source' };
  if (!fresh.length) return { verified: false, reason: 'source_stale' };
  return { verified: true, reason: 'fresh_source', lastVerified: fresh.map((s) => s.lastVerified).sort().pop() };
}

/* -------------------------------------------------------------------- engine */

export function createAssistiveReferralNavigator(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const workflow = config.workflow;
  const labels = { ...DEFAULT_LABELS, ...(options.labels || {}) };

  let registry = { version: 0, publishedAt: null, pathways: [], facilities: [] };
  let proposal = null;
  const cases = new Map();
  const clientKeys = new Map(); // clientRequestId -> caseRef
  const outbox = [];
  const audit = [];
  const external = new Map();
  let seq = 0;

  const guard = (actor, permission) => (can(actor, permission) ? null : fail('forbidden', permission));

  function log(type, actor, data) {
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const event = { seq: audit.length + 1, at: iso(now()), type, actor: actor ? clean(actor.id, 64) : null, role: actor?.role || null, data, prevHash };
    event.hash = hashAuditEvent(event, prevHash);
    audit.push(event);
  }

  const notify = (kind, c, extra = {}) => outbox.push({ seq: outbox.length + 1, at: iso(now()), kind, caseRef: c.id, to: c.state, ...extra });

  /* --------------------------------------------------------------- registry */
  function proposeRegistry(actor, input) {
    const denied = guard(actor, 'propose_registry');
    if (denied) return denied;
    const v = validateRegistry(input, now(), config);
    if (!v.ok) return fail('invalid_registry', v.errors);
    proposal = { by: actor.id, value: v.value, warnings: v.warnings };
    log('registry_proposed', actor, { pathways: v.value.pathways.length, facilities: v.value.facilities.length });
    return { ok: true, warnings: v.warnings };
  }

  function publishRegistry(actor) {
    const denied = guard(actor, 'publish_registry');
    if (denied) return denied;
    if (!proposal) return fail('no_proposal');
    if (proposal.by === actor.id) return fail('same_person');
    registry = { version: registry.version + 1, publishedAt: iso(now()), ...proposal.value };
    proposal = null;
    log('registry_published', actor, { version: registry.version });
    return { ok: true, version: registry.version };
  }

  /* --------------------------------------------------------------- navigate */
  function checkRequestShape(req) {
    if (!req || typeof req !== 'object' || Array.isArray(req)) return fail('invalid_request');
    const bad = findForbiddenPayload(req);
    if (bad) return fail('forbidden_payload', bad);
    return null;
  }

  function facilityView(f, accessNeeds, nowMs) {
    const wanted = [...new Set(accessNeeds.flatMap((n) => FEATURES_FOR_NEED[n]))];
    const features = wanted.map((feat) => {
      const fact = f.accessibility[feat];
      if (!fact) return { feature: feat, status: 'unknown', note: 'Not verified. Please call ahead or ask at the counter.' };
      const fresh = ageDays(fact.verifiedAt, nowMs) <= config.facilityFactMaxAgeDays;
      return { feature: feat, status: !fact.value ? 'not_available' : fresh ? 'verified' : 'stale', verifiedAt: fact.verifiedAt, citation: fact.citation };
    });
    const score = wanted.length ? features.filter((x) => x.status === 'verified').length / wanted.length : 1;
    return { id: f.id, name: f.name, counterAssisted: f.counterAssisted, homeVisit: f.homeVisit, accessScore: Number(score.toFixed(2)), features };
  }

  /**
   * Rank pathways for a self-declared need. confidence = 0.5 need match + 0.3 jurisdiction match + 0.2 fresh
   * official source. It is a rule-match score, not a probability, and never an eligibility result.
   */
  function navigate(req) {
    const bad = checkRequestShape(req);
    if (bad) return bad;
    if (!SERVICE_NEEDS.includes(req.serviceNeed)) return fail('invalid_service_need');
    if (typeof req.jurisdiction !== 'string' || !JURISDICTION_RE.test(req.jurisdiction)) return fail('invalid_jurisdiction');
    const accessNeeds = Array.isArray(req.accessNeeds) ? req.accessNeeds : [];
    if (accessNeeds.some((n) => !ACCESS_NEEDS.includes(n))) return fail('invalid_access_need');
    const t = now();
    const results = registry.pathways
      .filter((p) => p.serviceNeed === req.serviceNeed)
      .map((p) => {
        const ver = pathwayVerification(p, t, config);
        const exact = p.jurisdiction === req.jurisdiction;
        const country = p.jurisdiction.slice(0, 2) === req.jurisdiction.slice(0, 2) && p.jurisdiction.length === 2;
        const jScore = exact ? 0.3 : country ? 0.15 : 0;
        const confidence = Number((0.5 + jScore + (ver.verified ? 0.2 : 0)).toFixed(2));
        const reasons = ['service_need_matches', exact ? 'jurisdiction_exact' : country ? 'jurisdiction_national' : 'jurisdiction_differs', ver.verified ? 'source_fresh' : `source_${ver.reason}`];
        const facilities = registry.facilities
          .filter((f) => f.pathways.includes(p.id) && (f.jurisdiction === req.jurisdiction || f.jurisdiction.slice(0, 2) === req.jurisdiction.slice(0, 2)))
          .map((f) => facilityView(f, accessNeeds, t))
          .sort((a, b) => b.accessScore - a.accessScore || (a.id < b.id ? -1 : 1));
        return {
          pathwayId: p.id, title: p.title, agency: p.agency, jurisdiction: p.jurisdiction, confidence, reasons,
          verification: ver, sources: p.sources.map((s) => ({ ...s })),
          steps: p.steps.map((s) => ({ ...s })), requirements: p.requirements.map((r) => ({ ...r })), facilities,
          notice: ver.verified ? null : 'Not recently verified. Please confirm at a service counter before travelling.',
        };
      })
      .sort((a, b) => b.confidence - a.confidence || (a.pathwayId < b.pathwayId ? -1 : 1));
    return {
      ok: true, registryVersion: registry.version, advisory: true, decidesEligibility: false, pathways: results,
      nonDigitalRoute: 'Visit a service counter or call the helpline. Staff can complete the request with you.',
      note: results.length ? null : 'No pathway is listed for this need. Please visit a counter; this is not a refusal.',
    };
  }

  /* ------------------------------------------------------------------ cases */
  const getCase = (id) => cases.get(id) || null;
  const view = (c, forStaff = true) => ({
    id: c.id, beneficiary: forStaff ? shortHash(c.beneficiaryRef) : undefined, pathwayId: c.pathwayId, state: c.state, channel: c.channel,
    createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt), facilityId: c.facilityId, possibleDuplicateOf: c.possibleDuplicateOf,
    evidence: c.evidence.map((e) => ({ ...e })), readiness: c.readiness, corrections: c.corrections.map((x) => ({ ...x })),
    appeal: c.appeal ? { state: c.appeal.state, dueBy: iso(c.appeal.dueBy), outcome: c.appeal.outcome } : null,
    history: c.history.map((h) => ({ ...h })),
  });

  function readinessOf(c) {
    const p = registry.pathways.find((x) => x.id === c.pathwayId);
    if (!p) return { checked: false };
    const items = p.requirements.map((r) => {
      const e = c.evidence.find((x) => x.requirementId === r.id);
      return { requirementId: r.id, status: e ? (e.provenance === 'counter_sighted' ? 'sighted_at_counter' : 'present') : 'missing' };
    });
    const have = items.filter((i) => i.status !== 'missing').length;
    return {
      checked: true, items, confidence: items.length ? Number((have / items.length).toFixed(2)) : 1,
      outcome: have === items.length ? 'ready_for_review' : 'missing_items', decidesEligibility: false,
      note: 'Informs the reviewer only. A person decides; nothing is refused by this check.',
    };
  }

  function transition(c, to, actor, extra = {}) {
    if (!(workflow[c.state] || []).includes(to)) return fail('transition_not_allowed', `${c.state}->${to}`);
    c.history.push({ at: iso(now()), from: c.state, to, by: actor ? clean(actor.id, 64) : 'beneficiary', ...extra });
    c.state = to;
    c.updatedAt = now();
    log('case_state', actor, { caseRef: c.id, to, beneficiary: shortHash(c.beneficiaryRef) });
    notify('status_changed', c);
    return null;
  }

  function validateEvidence(list) {
    const out = [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e.requirementId !== 'string' || !ID_RE.test(e.requirementId)) return fail('invalid_evidence');
      if (!EVIDENCE_PROVENANCE.includes(e.provenance)) return fail('invalid_provenance');
      out.push({ requirementId: e.requirementId, provenance: e.provenance, recordedAt: iso(now()) });
    }
    return { ok: true, value: out };
  }

  function createCase(actor, input) {
    const bad = checkRequestShape(input);
    if (bad) return bad;
    if (!CHANNELS.includes(input.channel)) return fail('invalid_channel');
    if (actor) {
      const denied = guard(actor, 'create_assisted');
      if (denied) return denied;
    } else if (input.channel !== 'online' && input.channel !== 'phone') return fail('channel_requires_staff');
    if (typeof input.beneficiaryRef !== 'string' || !BEN_RE.test(input.beneficiaryRef)) return fail('invalid_beneficiary_ref');
    const pathway = registry.pathways.find((p) => p.id === input.pathwayId);
    if (!pathway) return fail('unknown_pathway');
    if (!input.consent || typeof input.consent.version !== 'string' || !/^v\d{1,3}$/.test(input.consent.version) || input.consent.given !== true) {
      return fail('consent_required');
    }
    if (input.clientRequestId !== undefined) {
      if (typeof input.clientRequestId !== 'string' || !ID_RE.test(input.clientRequestId)) return fail('invalid_client_request_id');
      const existing = clientKeys.get(input.clientRequestId);
      if (existing) return { ok: true, caseRef: existing, duplicate: true, case: view(cases.get(existing)) };
    }
    const ev = validateEvidence(input.evidence);
    if (!ev.ok) return ev;
    if (cases.size >= config.maxCases) return fail('capacity');
    const t = now();
    const dupe = [...cases.values()].find((x) => x.beneficiaryRef === input.beneficiaryRef && x.pathwayId === input.pathwayId
      && !['completed', 'closed_no_pathway', 'withdrawn'].includes(x.state));
    const near = [...cases.values()].find((x) => x.beneficiaryRef === input.beneficiaryRef && x.pathwayId !== input.pathwayId
      && registry.pathways.find((p) => p.id === x.pathwayId)?.serviceNeed === pathway.serviceNeed
      && t - x.createdAt < config.duplicateWindowDays * DAY_MS);
    seq += 1;
    const c = {
      id: `case_${String(seq).padStart(5, '0')}`, beneficiaryRef: input.beneficiaryRef, pathwayId: input.pathwayId, state: 'draft',
      channel: input.channel, createdAt: t, updatedAt: t, facilityId: null, evidence: ev.value, corrections: [], appeal: null,
      consent: { version: input.consent.version, at: iso(t) }, possibleDuplicateOf: dupe?.id || near?.id || null,
      duplicateKind: dupe ? 'same_pathway_open' : near ? 'same_need_other_pathway' : null, history: [], readiness: null, reviewer: null,
    };
    cases.set(c.id, c);
    if (input.clientRequestId) clientKeys.set(input.clientRequestId, c.id);
    log('case_created', actor, { caseRef: c.id, beneficiary: shortHash(c.beneficiaryRef), channel: c.channel, duplicate: Boolean(c.possibleDuplicateOf) });
    return { ok: true, caseRef: c.id, duplicate: false, possibleDuplicateOf: c.possibleDuplicateOf, duplicateKind: c.duplicateKind, case: view(c) };
  }

  const ownsCase = (c, who) => Boolean(c && ((typeof who === 'string' && c.beneficiaryRef === who) || can(who, 'resubmit_assisted')));

  function submitCase(caseRef, who) {
    const c = getCase(caseRef);
    if (!c || !ownsCase(c, who)) return fail('case_not_found');
    const e = transition(c, 'submitted', typeof who === 'object' ? who : null);
    if (e) return e;
    c.readiness = readinessOf(c);
    return {
      ok: true, case: view(c), degraded: [...external.values()].includes('down'),
      message: [...external.values()].includes('down')
        ? 'Received. A linked system is down, so staff will process this by hand. You do not need to resend.'
        : labels.en.submitted,
    };
  }

  function addEvidence(caseRef, who, list) {
    const c = getCase(caseRef);
    if (!c || !ownsCase(c, who)) return fail('case_not_found');
    if (!['draft', 'needs_correction'].includes(c.state)) return fail('case_not_editable');
    const ev = validateEvidence(list);
    if (!ev.ok) return ev;
    for (const e of ev.value) if (!c.evidence.some((x) => x.requirementId === e.requirementId)) c.evidence.push(e);
    c.updatedAt = now();
    c.readiness = readinessOf(c);
    return { ok: true, case: view(c) };
  }

  function claimReview(actor, caseRef) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c) return fail('case_not_found');
    const e = transition(c, 'under_review', actor);
    if (e) return e;
    c.reviewer = actor.id;
    c.readiness = readinessOf(c);
    return { ok: true, case: view(c) };
  }

  function requestCorrection(actor, caseRef, reason, note) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c) return fail('case_not_found');
    if (c.reviewer !== actor.id) return fail('not_assigned_reviewer');
    if (!CORRECTION_REASONS.includes(reason)) return fail('invalid_reason');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    const e = transition(c, 'needs_correction', actor, { reason });
    if (e) return e;
    c.corrections.push({ at: iso(now()), reason, note: text, raisedBy: 'staff' });
    return { ok: true, case: view(c) };
  }

  function routeCase(actor, caseRef, facilityId) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c) return fail('case_not_found');
    if (c.reviewer !== actor.id) return fail('not_assigned_reviewer');
    const f = registry.facilities.find((x) => x.id === facilityId);
    if (!f || !f.pathways.includes(c.pathwayId)) return fail('facility_does_not_serve_pathway');
    const e = transition(c, 'routed', actor, { facilityId });
    if (e) return e;
    c.facilityId = facilityId;
    return { ok: true, case: view(c) };
  }

  function completeCase(actor, caseRef) {
    const denied = guard(actor, 'complete');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c) return fail('case_not_found');
    const e = transition(c, 'completed', actor);
    return e || { ok: true, case: view(c) };
  }

  function closeNoPathway(actor, caseRef, note) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c) return fail('case_not_found');
    if (c.reviewer !== actor.id) return fail('not_assigned_reviewer');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    const e = transition(c, 'closed_no_pathway', actor);
    if (e) return e;
    c.closeNote = text;
    return { ok: true, case: view(c), appealAvailable: true, alternatives: ['counter_assisted', 'helpline'] };
  }

  function withdrawCase(caseRef, beneficiaryRef) {
    const c = getCase(caseRef);
    if (!c || c.beneficiaryRef !== beneficiaryRef) return fail('case_not_found');
    const e = transition(c, 'withdrawn', null);
    return e || { ok: true, case: view(c) };
  }

  function resubmitCase(caseRef, who) {
    const c = getCase(caseRef);
    if (!c || !ownsCase(c, who)) return fail('case_not_found');
    if (c.state !== 'needs_correction') return fail('transition_not_allowed', `${c.state}->submitted`);
    return submitCase(caseRef, who);
  }

  /** A beneficiary can ask for a correction of their own case; a reviewer answers it. */
  function requestOwnCorrection(caseRef, beneficiaryRef, note) {
    const c = getCase(caseRef);
    if (!c || c.beneficiaryRef !== beneficiaryRef) return fail('case_not_found');
    if (['withdrawn', 'completed'].includes(c.state)) return fail('case_closed');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    if (PERSONAL_RE.test(text)) return fail('personal_data_in_text');
    c.corrections.push({ at: iso(now()), reason: 'other', note: text, raisedBy: 'beneficiary', answered: false });
    c.updatedAt = now();
    log('correction_requested', null, { caseRef: c.id, beneficiary: shortHash(c.beneficiaryRef) });
    return { ok: true, case: view(c) };
  }

  function answerCorrection(actor, caseRef, index, accepted, note) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = getCase(caseRef);
    const item = c?.corrections[index];
    if (!item || item.raisedBy !== 'beneficiary') return fail('correction_not_found');
    if (item.answered) return fail('correction_already_answered');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    item.answered = true;
    item.accepted = accepted === true;
    item.answerNote = text;
    log('correction_answered', actor, { caseRef: c.id, accepted: item.accepted });
    return { ok: true, case: view(c) };
  }

  function fileAppeal(caseRef, beneficiaryRef, statement) {
    const c = getCase(caseRef);
    if (!c || c.beneficiaryRef !== beneficiaryRef) return fail('case_not_found');
    if (c.state !== 'closed_no_pathway') return fail('appeal_not_applicable');
    if (c.appeal) return fail('appeal_already_filed');
    const text = clean(statement, 500);
    if (!text) return fail('statement_required');
    if (PERSONAL_RE.test(text)) return fail('personal_data_in_text');
    c.appeal = { state: 'open', statement: text, filedAt: now(), dueBy: now() + config.appealResponseDays * DAY_MS, outcome: null, decidedBy: null };
    log('appeal_filed', null, { caseRef: c.id, beneficiary: shortHash(c.beneficiaryRef) });
    return { ok: true, dueBy: iso(c.appeal.dueBy) };
  }

  function decideAppeal(actor, caseRef, outcome, note) {
    const denied = guard(actor, 'decide_appeal');
    if (denied) return denied;
    const c = getCase(caseRef);
    if (!c || !c.appeal) return fail('appeal_not_found');
    if (c.appeal.state !== 'open') return fail('appeal_already_decided');
    if (c.reviewer === actor.id) return fail('same_person');
    if (!['upheld', 'overturned'].includes(outcome)) return fail('invalid_outcome');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    c.appeal = { ...c.appeal, state: 'decided', outcome, decidedBy: actor.id, note: text };
    if (outcome === 'overturned') {
      c.history.push({ at: iso(now()), from: c.state, to: 'under_review', by: clean(actor.id, 64), reason: 'appeal_overturned' });
      c.state = 'under_review';
      c.reviewer = null;
      c.updatedAt = now();
      notify('status_changed', c);
    }
    log('appeal_decided', actor, { caseRef: c.id, outcome });
    return { ok: true, case: view(c) };
  }

  /* ---------------------------------------------------------- offline + sync */
  function syncOfflineBatch(actor, items) {
    const denied = guard(actor, 'sync_offline');
    if (denied) return denied;
    if (!Array.isArray(items) || items.length === 0) return fail('empty_batch');
    if (items.length > config.maxOfflineBatch) return fail('batch_too_large');
    const t = now();
    const results = items.map((item) => {
      if (!item || !Number.isInteger(item.capturedAt)) return fail('invalid_captured_at');
      if (item.capturedAt > t + 60000) return fail('captured_in_future');
      if (typeof item.clientRequestId !== 'string') return fail('client_request_id_required');
      const r = createCase(actor, { ...item.case, channel: 'offline_counter', clientRequestId: item.clientRequestId });
      if (r.ok && !r.duplicate) {
        const c = cases.get(r.caseRef);
        c.createdAt = Math.min(item.capturedAt, t);
        c.offlineCapturedAt = iso(c.createdAt);
        c.stale = t - item.capturedAt > config.maxOfflineAgeDays * DAY_MS;
        const s = submitCase(c.id, actor);
        return { ok: s.ok, caseRef: c.id, stale: c.stale, duplicate: false };
      }
      return r.ok ? { ok: true, caseRef: r.caseRef, duplicate: true } : r;
    });
    log('offline_sync', actor, { items: items.length, accepted: results.filter((r) => r.ok).length });
    return { ok: true, results };
  }

  function setExternalStatus(actor, systemId, status) {
    const denied = guard(actor, 'external_status');
    if (denied) return denied;
    if (typeof systemId !== 'string' || !ID_RE.test(systemId) || !['up', 'down'].includes(status)) return fail('invalid_status');
    external.set(systemId, status);
    log('external_status', actor, { systemId, status });
    return { ok: true };
  }

  /* ------------------------------------------------------------------- status */
  /** Beneficiary-facing status. Needs the beneficiary reference as well as the case reference. */
  function getStatus(caseRef, beneficiaryRef, lang = 'en') {
    const c = getCase(caseRef);
    if (!c || c.beneficiaryRef !== beneficiaryRef) return fail('case_not_found');
    const code = typeof lang === 'string' && LANG_RE.test(lang) ? lang : 'en';
    const table = labels[code] || labels.en;
    const fallbackUsed = !labels[code];
    const p = registry.pathways.find((x) => x.id === c.pathwayId);
    const f = registry.facilities.find((x) => x.id === c.facilityId);
    const text = table[c.state] || labels.en[c.state];
    const help = table.help || labels.en.help;
    return {
      ok: true, caseRef: c.id, state: c.state, label: text, language: fallbackUsed ? 'en' : code, fallbackUsed,
      updatedAt: iso(c.updatedAt), pathway: p ? { title: p.title, agency: p.agency } : null, facility: f ? { name: f.name } : null,
      sources: p ? p.sources.map((s) => ({ citation: s.citation, url: s.url, lastVerified: s.lastVerified })) : [],
      nextStep: c.state === 'needs_correction' ? c.corrections[c.corrections.length - 1]?.note || null : null,
      help, appealAvailable: c.state === 'closed_no_pathway' && !c.appeal,
      shortText: `${c.id}: ${text}`.slice(0, 160),
      degraded: [...external.values()].includes('down'),
    };
  }

  /* ----------------------------------------------------------- staff + admin */
  function listQueue(actor) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const open = [...cases.values()].filter((c) => ['submitted', 'under_review', 'needs_correction'].includes(c.state)
      || (c.appeal && c.appeal.state === 'open') || c.corrections.some((x) => x.raisedBy === 'beneficiary' && !x.answered));
    return { ok: true, cases: open.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)).map((c) => view(c)) };
  }

  function sweep(actor) {
    const denied = guard(actor, 'sweep');
    if (denied) return denied;
    const cut = now() - config.retentionDays * DAY_MS;
    let removed = 0;
    for (const [id, c] of cases) {
      if (['completed', 'closed_no_pathway', 'withdrawn'].includes(c.state) && c.updatedAt < cut && (!c.appeal || c.appeal.state === 'decided')) {
        cases.delete(id);
        for (const [k, v] of clientKeys) if (v === id) clientKeys.delete(k);
        removed += 1;
      }
    }
    log('sweep', actor, { removed });
    return { ok: true, removed };
  }

  function eraseBeneficiary(actor, beneficiaryRef) {
    const denied = guard(actor, 'erase');
    if (denied) return denied;
    if (typeof beneficiaryRef !== 'string' || !BEN_RE.test(beneficiaryRef)) return fail('invalid_beneficiary_ref');
    let removed = 0;
    for (const [id, c] of cases) {
      if (c.beneficiaryRef === beneficiaryRef) {
        cases.delete(id);
        for (const [k, v] of clientKeys) if (v === id) clientKeys.delete(k);
        removed += 1;
      }
    }
    log('beneficiary_erased', actor, { beneficiary: shortHash(beneficiaryRef), removed });
    return { ok: true, removed };
  }

  function exportAudit(actor) {
    const denied = guard(actor, 'export_audit');
    if (denied) return denied;
    return { ok: true, events: audit.map((e) => ({ ...e, data: { ...e.data } })), chain: verifyAuditChain(audit) };
  }

  const snapshot = () => ({
    schemaVersion: SCHEMA_VERSION, registryVersion: registry.version, cases: cases.size,
    external: Object.fromEntries(external), notifications: outbox.map((n) => ({ ...n })),
  });

  return {
    proposeRegistry, publishRegistry, navigate, createCase, submitCase, addEvidence, claimReview, requestCorrection, routeCase,
    completeCase, closeNoPathway, withdrawCase, resubmitCase, requestOwnCorrection, answerCorrection, fileAppeal, decideAppeal,
    syncOfflineBatch, setExternalStatus, getStatus, listQueue, sweep, eraseBeneficiary, exportAudit, snapshot,
  };
}
