/**
 * Eligibility policy workflow (#2754).
 *
 * Connects the versioned eligibility rules engine merged in #2878
 * (src/services/versionedEligibilityPolicyService.js) to stored policies, citizen
 * cases and human decisions. The engine is reused, not copied:
 *
 *  - validateRuleSet, evaluate, simulate, detectConflicts and requiredFields do all rule
 *    work, with three-valued logic, so missing information stays `needs_information`;
 *  - createPolicyRegistry (rebuilt from storage with its `restore` option on every
 *    request) applies the lifecycle rules: author drafts, a different approver
 *    approves, conflicts block approval, history is immutable, withdraw, rollback as a
 *    new version, the version in effect on a date, officer decisions, the applicant's
 *    appeal and its resolution by a different officer;
 *  - the registry's audit events are kept in one persisted SHA-256 chain that
 *    verifyAuditLog can check.
 *
 * This module adds what the engine leaves to the integrator: policy provenance
 * (official sources for every condition, jurisdiction, documents, notes, questions and
 * translations), a review step with a source check, a separate publish step, citizen
 * cases with corrections, notifications, retention and the access rules by role and
 * area. The engine's advice never becomes a decision: only an officer records one.
 *
 * Pure apart from the injected store and clock. No network, no ML, no free-text
 * parsing of applicant data.
 */
import {
  ENGINE_VERSION,
  EligibilityPolicyError,
  LIMITS as ENGINE_LIMITS,
  createPolicyRegistry,
  detectConflicts,
  evaluate,
  requiredFields,
  sha256Hex,
  simulate,
  validateRuleSet,
  verifyAuditLog,
} from './versionedEligibilityPolicyService.js';
import { getApplicabilityLabel, matchesJurisdiction, normalizeJurisdiction, validateJurisdiction } from './jurisdictionService.js';
import { INDIAN_STATES_AND_UTS } from '../data/jurisdictions.js';
import { OFFICIAL_POLICY_PACKAGES } from '../data/eligibilityPolicyOfficialRuleSets.js';

export const WORKFLOW_VERSION = 'elig-policy-workflow-1';
export const STAFF_ROLES = Object.freeze(['author', 'approver', 'officer']);
export const POLICY_LANGUAGES = Object.freeze(['en', 'hi', 'bn', 'ta']);
export const VERSION_STATUSES = Object.freeze(['draft', 'in_review', 'changes_requested', 'approved', 'withdrawn']);
export const CASE_STATUSES = Object.freeze(['awaiting_decision', 'more_information', 'decided', 'appealed', 'appeal_resolved']);
export const OUTCOMES = Object.freeze(['meets_criteria', 'does_not_meet_criteria', 'needs_information', 'not_in_effect']);
export const OFFICIAL_HOST_SUFFIXES = Object.freeze(['gov.in', 'nic.in', 'sansad.in']);

/** Placeholders until the municipality sets its own record schedule. */
export const DEFAULT_RETENTION = Object.freeze({ openCaseDays: 90, closedCaseDays: 365, notificationDays: 90 });

export const LIMITS = Object.freeze({
  maxPackageChars: 60000,
  maxVersionsPerService: 100,
  maxServices: 200,
  maxEvaluationsPerCase: 10,
  maxOpenCasesPerCitizen: 20,
  maxListLimit: 100,
  maxQuoteWords: 40,
  maxNoteChars: 400,
  maxFixtures: 50,
  maxDocuments: 20,
  maxNotes: 20,
  maxOptions: 60,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const OPTION_RE = /^[a-z0-9_]{1,60}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HOST_RE = /^[a-z0-9.-]{3,100}$/;
const DATASET_RE = /^#\d{1,6}$/;

export class PolicyWorkflowError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'PolicyWorkflowError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  wrong_jurisdiction: 403,
  no_jurisdiction: 403,
  not_owner: 403,
  self_decision: 403,
  self_review: 403,
  not_found: 404,
  no_policy: 404,
  bad_state: 409,
  conflict: 409,
  stale: 409,
  duplicate_version: 409,
  too_many: 409,
  fixtures_fail: 409,
  sources_not_checked: 409,
  synthetic_not_publishable: 409,
  policy_not_for_area: 409,
  storage_unavailable: 503,
  stored_data_invalid: 500,
});

/** HTTP status for a workflow error code. Unknown codes are input errors (400). */
export function statusForErrorCode(code) {
  return STATUS_BY_CODE[code] || 400;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const present = (v) => v !== undefined && v !== null;
const isoDay = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null);

function safeText(v, max) {
  if (typeof v !== 'string' || v.trim() === '' || v.length > max) return false;
  for (const ch of v) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return true;
}

function validIsoDate(v) {
  return typeof v === 'string' && ISO_DATE_RE.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
}

const PERSONAL_PATTERNS = Object.freeze([
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['phone', /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/],
  ['aadhaar_like', /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/],
  ['pan_like', /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i],
]);

/** Kinds of personal data that a free-text reason or note seems to contain. */
export function findPersonalText(text) {
  const s = typeof text === 'string' ? text : '';
  return PERSONAL_PATTERNS.filter(([, re]) => re.test(s)).map(([kind]) => kind);
}

const PERSONAL_KEY_RE = /(name|phone|mobile|email|aadhaar|aadhar|pan|address|dob|birth|bank|account|ifsc|photo|voter|passport|biometric|fingerprint)/i;

function cleanReason(reason, { required = true } = {}) {
  if (reason === undefined || reason === null || reason === '') {
    if (required) throw new PolicyWorkflowError('reason_required', 'Give a reason of 5 to 500 characters.');
    return null;
  }
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (r.length < 5 || r.length > 500 || !safeText(r, 500)) throw new PolicyWorkflowError('bad_reason', 'A reason must be 5 to 500 characters of plain text.');
  if (findPersonalText(r).length) throw new PolicyWorkflowError('personal_data_rejected', 'Remove phone numbers, e-mail addresses and identity numbers from the text.');
  return r;
}

function fromEngineError(err) {
  if (err instanceof PolicyWorkflowError) return err;
  if (err instanceof EligibilityPolicyError) {
    const map = { bad_restore: 'stored_data_invalid', invalid_rule_set: 'invalid_rule_set' };
    const out = new PolicyWorkflowError(map[err.code] || err.code, err.message, err.errors || err.conflicts);
    return out;
  }
  return err;
}

// ---------------------------------------------------------------------------
// Areas (scope) and the app's jurisdiction metadata (#260)
// ---------------------------------------------------------------------------

/** Staff scope from account metadata: '*' (all of India), a State/UT name, or '' (none). */
export function normaliseScope(value) {
  if (value === '*') return '*';
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!text) return '';
  return INDIAN_STATES_AND_UTS.find((s) => s.toLowerCase() === text) || '';
}

/** One key per policy jurisdiction: 'national', a State/UT name, or 'multi'. */
export function jurisdictionKeyOf(jurisdiction) {
  const j = normalizeJurisdiction(jurisdiction);
  if (!j) return '';
  if (j.level === 'national') return 'national';
  return j.states.length === 1 ? j.states[0] : 'multi';
}

/** National and multi-State policies need scope '*'; a one-State policy also its own State. */
export function scopeCoversPolicy(scope, jurisdictionKey) {
  if (scope === '*') return true;
  if (!scope || jurisdictionKey === 'national' || jurisdictionKey === 'multi' || !jurisdictionKey) return false;
  return scope === jurisdictionKey;
}

export function scopeCoversState(scope, state) {
  return scope === '*' || (Boolean(scope) && scope === state);
}

function requireStaff(actor, roles) {
  if (!actor || !STAFF_ROLES.includes(actor.role) || !roles.includes(actor.role)) throw new PolicyWorkflowError('forbidden', 'Your role does not allow this.');
  if (!actor.scope) throw new PolicyWorkflowError('no_jurisdiction', 'Your account has no area set.');
}

function requireSignedIn(actor) {
  if (!actor || typeof actor.ref !== 'string' || !ID_RE.test(actor.ref)) throw new PolicyWorkflowError('unauthenticated', 'Sign in first.');
}

// ---------------------------------------------------------------------------
// Policy package validation: the engine's rule set plus provenance
// ---------------------------------------------------------------------------

function officialUrl(url, extraHosts) {
  if (typeof url !== 'string' || url.length > 500) return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return OFFICIAL_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)) || has(extraHosts, host);
}

function checkCitation(c, path, fail, extraHosts) {
  if (!isPlainObject(c)) return fail(path, 'citation_required');
  if (!officialUrl(c.sourceUrl, extraHosts)) fail(`${path}.sourceUrl`, 'not_official_https_source');
  if (!safeText(c.locator, 200)) fail(`${path}.locator`, 'locator_required');
  if (!safeText(c.quote, 300) || c.quote.trim().split(/\s+/).length > LIMITS.maxQuoteWords) fail(`${path}.quote`, 'quote_required');
  if (!validIsoDate(c.lastVerifiedOn)) fail(`${path}.lastVerifiedOn`, 'bad_date');
  if (c.publishedOn !== undefined && c.publishedOn !== null && !validIsoDate(c.publishedOn)) fail(`${path}.publishedOn`, 'bad_date');
  if (c.dateBasis !== undefined && c.dateBasis !== null && !safeText(c.dateBasis, 400)) fail(`${path}.dateBasis`, 'bad_text');
  if (c.factRef !== undefined && c.factRef !== null && !safeText(c.factRef, 120)) fail(`${path}.factRef`, 'bad_text');
  return undefined;
}

function cleanCitation(c) {
  if (!isPlainObject(c)) return null;
  return {
    sourceUrl: c.sourceUrl,
    locator: c.locator,
    quote: c.quote,
    publishedOn: c.publishedOn || null,
    dateBasis: c.dateBasis || null,
    lastVerifiedOn: c.lastVerifiedOn,
    factRef: c.factRef || null,
  };
}

function leavesOf(node, out = []) {
  if (node.all) node.all.forEach((n) => leavesOf(n, out));
  else if (node.any) node.any.forEach((n) => leavesOf(n, out));
  else if (node.not) leavesOf(node.not, out);
  else out.push(node);
  return out;
}

function checkQuestion(q, field, leaves, path, fail) {
  if (!isPlainObject(q)) return fail(path, 'question_required');
  if (!['number', 'boolean', 'choice'].includes(q.kind)) fail(`${path}.kind`, 'bad_kind');
  if (!safeText(q.label, 300)) fail(`${path}.label`, 'bad_text');
  if (present(q.help) && !safeText(q.help, 400)) fail(`${path}.help`, 'bad_text');
  const onField = leaves.filter((l) => l.field === field);
  if (q.kind === 'number') {
    if (!Number.isFinite(q.min) || !Number.isFinite(q.max) || q.min >= q.max) fail(`${path}.min`, 'bad_range');
    if (onField.some((l) => !['lt', 'lte', 'gt', 'gte', 'between', 'eq', 'neq', 'exists', 'notExists'].includes(l.op) || (l.value !== undefined && typeof l.value !== 'number' && !Array.isArray(l.value)))) fail(path, 'rule_does_not_match_question');
  } else if (q.kind === 'boolean') {
    if (onField.some((l) => !['eq', 'neq', 'exists', 'notExists'].includes(l.op) || (l.value !== undefined && typeof l.value !== 'boolean'))) fail(path, 'rule_does_not_match_question');
  } else if (q.kind === 'choice') {
    const options = Array.isArray(q.options) ? q.options : [];
    if (options.length < 2 || options.length > LIMITS.maxOptions) fail(`${path}.options`, 'bad_options');
    const values = new Set();
    options.forEach((o, i) => {
      if (!isPlainObject(o) || typeof o.value !== 'string' || !OPTION_RE.test(o.value) || !safeText(o.label, 200) || values.has(o.value)) fail(`${path}.options[${i}]`, 'bad_option');
      else values.add(o.value);
    });
    for (const l of onField) {
      const used = l.value === undefined ? [] : Array.isArray(l.value) ? l.value : [l.value];
      if (used.some((v) => !values.has(v))) fail(path, 'value_not_in_options');
    }
  }
  return undefined;
}

function cleanQuestion(q) {
  const out = { kind: q.kind, label: q.label };
  if (q.help !== undefined) out.help = q.help;
  if (q.kind === 'number') {
    out.min = q.min;
    out.max = q.max;
  }
  if (q.kind === 'choice') out.options = q.options.map((o) => ({ value: o.value, label: o.label }));
  return out;
}

function checkTranslations(t, ctx, fail) {
  const out = {};
  if (t === undefined) return out;
  if (!isPlainObject(t)) {
    fail('provenance.translations', 'bad_shape');
    return out;
  }
  for (const [lang, entry] of Object.entries(t)) {
    const p = `provenance.translations.${lang}`;
    if (!POLICY_LANGUAGES.includes(lang) || lang === 'en' || !isPlainObject(entry)) {
      fail(p, 'bad_language');
      continue;
    }
    const clean = {};
    const textMap = (obj, keys, path, max = 400) => {
      if (obj === undefined) return undefined;
      if (!isPlainObject(obj)) return fail(path, 'bad_shape');
      const res = {};
      for (const [k, v] of Object.entries(obj)) {
        if (!keys.includes(k) || !safeText(v, max)) fail(`${path}.${k}`, 'bad_translation');
        else res[k] = v;
      }
      return res;
    };
    for (const key of Object.keys(entry)) {
      if (!['title', 'criteria', 'questions', 'documents', 'documentsNote', 'notes'].includes(key)) fail(`${p}.${key}`, 'unknown_key');
    }
    if (entry.title !== undefined) {
      if (!safeText(entry.title, 300)) fail(`${p}.title`, 'bad_translation');
      else clean.title = entry.title;
    }
    if (entry.documentsNote !== undefined) {
      if (!safeText(entry.documentsNote, 400)) fail(`${p}.documentsNote`, 'bad_translation');
      else clean.documentsNote = entry.documentsNote;
    }
    const criteria = textMap(entry.criteria, ctx.leafIds, `${p}.criteria`, 300);
    if (criteria) clean.criteria = criteria;
    const documents = textMap(entry.documents, ctx.documentIds, `${p}.documents`);
    if (documents) clean.documents = documents;
    const notes = textMap(entry.notes, ctx.noteIds, `${p}.notes`);
    if (notes) clean.notes = notes;
    if (entry.questions !== undefined) {
      if (!isPlainObject(entry.questions)) fail(`${p}.questions`, 'bad_shape');
      else {
        clean.questions = {};
        for (const [field, qt] of Object.entries(entry.questions)) {
          const q = ctx.questions[field];
          if (!q || !isPlainObject(qt)) {
            fail(`${p}.questions.${field}`, 'unknown_question');
            continue;
          }
          const cq = {};
          if (qt.label !== undefined) {
            if (!safeText(qt.label, 300)) fail(`${p}.questions.${field}.label`, 'bad_translation');
            else cq.label = qt.label;
          }
          if (qt.help !== undefined) {
            if (!safeText(qt.help, 400)) fail(`${p}.questions.${field}.help`, 'bad_translation');
            else cq.help = qt.help;
          }
          if (qt.options !== undefined) {
            const optionValues = q.kind === 'choice' && Array.isArray(q.options) ? q.options.map((o) => o && o.value) : [];
            const opts = textMap(qt.options, optionValues, `${p}.questions.${field}.options`, 200);
            if (opts) cq.options = opts;
          }
          clean.questions[field] = cq;
        }
      }
    }
    out[lang] = clean;
  }
  return out;
}

/**
 * Validate a policy package { ruleSet, provenance }. The rule set goes through the
 * engine's validateRuleSet unchanged. An official package must cite an official https
 * source (locator, verbatim quote, last-verified date) for every condition and every
 * document, give a jurisdiction in the app's #260 format and an effective-date basis,
 * and define a question for every field the rules read. Returns
 * { ok, errors: [{ path, code }], value, requiredFields }.
 */
export function validatePolicyPackage(input) {
  const errors = [];
  const fail = (path, code) => {
    if (errors.length < 100) errors.push({ path, code });
  };
  if (!isPlainObject(input)) return { ok: false, errors: [{ path: '$', code: 'not_object' }], value: null, requiredFields: [] };
  let size;
  try {
    size = JSON.stringify(input).length;
  } catch {
    return { ok: false, errors: [{ path: '$', code: 'not_json' }], value: null, requiredFields: [] };
  }
  if (size > LIMITS.maxPackageChars) return { ok: false, errors: [{ path: '$', code: 'too_large' }], value: null, requiredFields: [] };

  const core = validateRuleSet(input.ruleSet);
  if (!core.ok) core.errors.forEach((e) => fail(`ruleSet.${e.path}`, e.code));
  const p = input.provenance;
  if (!isPlainObject(p)) {
    fail('provenance', 'bad_shape');
    return { ok: false, errors, value: null, requiredFields: [] };
  }
  const official = p.kind === 'official';
  if (!['official', 'synthetic'].includes(p.kind)) fail('provenance.kind', 'bad_kind');
  if (!safeText(p.scheme, 200)) fail('provenance.scheme', 'bad_text');
  if (present(p.administeringBody) && !safeText(p.administeringBody, 300)) fail('provenance.administeringBody', 'bad_text');
  if (validateJurisdiction(p.jurisdiction).length) fail('provenance.jurisdiction', 'bad_jurisdiction');
  if (present(p.jurisdictionNote) && !safeText(p.jurisdictionNote, 400)) fail('provenance.jurisdictionNote', 'bad_text');
  if (!safeText(p.effectiveFromBasis, 400)) fail('provenance.effectiveFromBasis', 'basis_required');
  if (present(p.effectiveToBasis) && !safeText(p.effectiveToBasis, 400)) fail('provenance.effectiveToBasis', 'bad_text');
  if (official && !validIsoDate(p.lastVerifiedOn)) fail('provenance.lastVerifiedOn', 'bad_date');
  if (!official && present(p.lastVerifiedOn) && !validIsoDate(p.lastVerifiedOn)) fail('provenance.lastVerifiedOn', 'bad_date');

  const extraHosts = {};
  if (present(p.extraOfficialHosts)) {
    if (!isPlainObject(p.extraOfficialHosts) || Object.keys(p.extraOfficialHosts).length > 5) fail('provenance.extraOfficialHosts', 'bad_shape');
    else {
      for (const [host, reason] of Object.entries(p.extraOfficialHosts)) {
        if (!HOST_RE.test(host) || !safeText(reason, 400)) fail(`provenance.extraOfficialHosts.${host}`, 'bad_host');
        else extraHosts[host] = reason;
      }
    }
  }
  if (present(p.effectiveToCitation)) checkCitation(p.effectiveToCitation, 'provenance.effectiveToCitation', fail, extraHosts);

  const linkedRecords = [];
  if (present(p.linkedRecords)) {
    if (!Array.isArray(p.linkedRecords) || p.linkedRecords.length > 10) fail('provenance.linkedRecords', 'bad_shape');
    else {
      p.linkedRecords.forEach((r, i) => {
        if (!isPlainObject(r) || !DATASET_RE.test(String(r.dataset)) || !ID_RE.test(String(r.recordId))) fail(`provenance.linkedRecords[${i}]`, 'bad_record');
        else linkedRecords.push({ dataset: r.dataset, recordId: r.recordId });
      });
    }
  }
  if (present(p.catalogueServiceId) && !ID_RE.test(String(p.catalogueServiceId))) fail('provenance.catalogueServiceId', 'bad_id');

  const leaves = core.ok ? leavesOf(core.value.rule) : [];
  const leafIds = leaves.map((l) => l.id);
  const fields = core.ok ? core.requiredFields : [];

  const criteria = {};
  if (p.criteria !== undefined && !isPlainObject(p.criteria)) fail('provenance.criteria', 'bad_shape');
  const crit = isPlainObject(p.criteria) ? p.criteria : {};
  for (const key of Object.keys(crit)) if (!leafIds.includes(key)) fail(`provenance.criteria.${key}`, 'unknown_criterion');
  for (const id of leafIds) {
    if (has(crit, id) && crit[id] !== null) {
      checkCitation(crit[id], `provenance.criteria.${id}`, fail, extraHosts);
      criteria[id] = cleanCitation(crit[id]);
    } else if (official) fail(`provenance.criteria.${id}`, 'citation_required');
  }

  const questions = {};
  const qs = isPlainObject(p.questions) ? p.questions : {};
  if (!isPlainObject(p.questions)) fail('provenance.questions', 'bad_shape');
  for (const key of Object.keys(qs)) if (!fields.includes(key)) fail(`provenance.questions.${key}`, 'unused_question');
  for (const field of fields) {
    checkQuestion(qs[field], field, leaves, `provenance.questions.${field}`, fail);
    if (isPlainObject(qs[field]) && ['number', 'boolean', 'choice'].includes(qs[field].kind)) questions[field] = cleanQuestion(qs[field]);
  }

  const documents = [];
  if (p.documents !== undefined && (!Array.isArray(p.documents) || p.documents.length > LIMITS.maxDocuments)) fail('provenance.documents', 'bad_shape');
  (Array.isArray(p.documents) ? p.documents : []).forEach((d, i) => {
    const path = `provenance.documents[${i}]`;
    if (!isPlainObject(d) || typeof d.id !== 'string' || !ID_RE.test(d.id) || documents.some((x) => x.id === d.id)) return fail(path, 'bad_document');
    if (!safeText(d.label, 300)) fail(`${path}.label`, 'bad_text');
    if (official || (d.citation !== undefined && d.citation !== null)) checkCitation(d.citation, `${path}.citation`, fail, extraHosts);
    documents.push({ id: d.id, label: d.label, citation: cleanCitation(d.citation) });
    return undefined;
  });
  for (const leaf of leaves) {
    if (leaf.evidence && !documents.some((d) => d.id === leaf.evidence)) fail(`provenance.documents`, 'evidence_not_listed');
  }
  if (present(p.documentsNote) && !safeText(p.documentsNote, 400)) fail('provenance.documentsNote', 'bad_text');

  const notes = [];
  if (p.notes !== undefined && (!Array.isArray(p.notes) || p.notes.length > LIMITS.maxNotes)) fail('provenance.notes', 'bad_shape');
  (Array.isArray(p.notes) ? p.notes : []).forEach((n, i) => {
    const path = `provenance.notes[${i}]`;
    if (!isPlainObject(n) || typeof n.id !== 'string' || !ID_RE.test(n.id) || notes.some((x) => x.id === n.id)) return fail(path, 'bad_note');
    if (!safeText(n.text, LIMITS.maxNoteChars)) fail(`${path}.text`, 'bad_text');
    if (n.citation !== undefined && n.citation !== null) checkCitation(n.citation, `${path}.citation`, fail, extraHosts);
    notes.push({ id: n.id, text: n.text, citation: cleanCitation(n.citation) });
    return undefined;
  });

  const draftPkg = { ruleSet: core.ok ? core.value : null, provenance: { questions, documents } };
  const fixtures = [];
  if (p.fixtures !== undefined && (!Array.isArray(p.fixtures) || p.fixtures.length > LIMITS.maxFixtures)) fail('provenance.fixtures', 'bad_shape');
  (Array.isArray(p.fixtures) ? p.fixtures : []).forEach((fx, i) => {
    const path = `provenance.fixtures[${i}]`;
    if (!isPlainObject(fx) || typeof fx.name !== 'string' || !ID_RE.test(fx.name)) return fail(path, 'bad_fixture');
    if (fx.expected !== undefined && !OUTCOMES.includes(fx.expected)) fail(`${path}.expected`, 'bad_outcome');
    if (!core.ok) return undefined;
    const answers = isPlainObject(fx.applicant) ? { ...fx.applicant } : null;
    const evidence = answers && Array.isArray(answers.evidence) ? answers.evidence : [];
    if (answers) delete answers.evidence;
    const cleaned = answers ? cleanAnswers(draftPkg, answers, evidence) : { ok: false };
    if (!cleaned.ok) fail(`${path}.applicant`, 'bad_fixture_applicant');
    else fixtures.push({ name: fx.name, applicant: cleaned.applicant, ...(fx.expected ? { expected: fx.expected } : {}) });
    return undefined;
  });

  const translations = checkTranslations(p.translations, { leafIds, documentIds: documents.map((d) => d.id), noteIds: notes.map((n) => n.id), questions: qs }, fail);

  if (errors.length) return { ok: false, errors, value: null, requiredFields: fields };
  const provenance = {
    kind: p.kind,
    scheme: p.scheme,
    administeringBody: p.administeringBody || null,
    jurisdiction: normalizeJurisdiction(p.jurisdiction),
    jurisdictionNote: p.jurisdictionNote || null,
    effectiveFromBasis: p.effectiveFromBasis,
    effectiveToBasis: p.effectiveToBasis || null,
    effectiveToCitation: cleanCitation(p.effectiveToCitation),
    lastVerifiedOn: p.lastVerifiedOn || null,
    verificationStatus: official ? 'needs_verification' : 'synthetic',
    extraOfficialHosts: extraHosts,
    linkedRecords,
    catalogueServiceId: p.catalogueServiceId || null,
    criteria,
    questions,
    documents,
    documentsNote: p.documentsNote || null,
    notes,
    fixtures,
    translations,
  };
  return { ok: true, errors: [], value: { ruleSet: core.value, provenance }, requiredFields: fields };
}

// ---------------------------------------------------------------------------
// Applicant answers, explanation tree and translations
// ---------------------------------------------------------------------------

/**
 * Keep only the answers the rules read, typed by their question. An empty answer or
 * "unknown" is left out, so the engine treats it as missing (needs_information).
 * Unknown keys are refused, so a client cannot send extra personal data.
 */
export function cleanAnswers(pkg, answers, evidence = []) {
  const errors = [];
  if (!isPlainObject(answers)) return { ok: false, errors: [{ field: '$', code: 'not_object' }], applicant: null };
  const fields = requiredFields(pkg.ruleSet);
  const questions = pkg.provenance.questions || {};
  for (const key of Object.keys(answers)) {
    if (!fields.includes(key)) errors.push({ field: key.slice(0, 60), code: PERSONAL_KEY_RE.test(key) ? 'personal_data' : 'unknown_field' });
  }
  const applicant = {};
  for (const field of fields) {
    if (!has(answers, field)) continue;
    const raw = answers[field];
    if (raw === undefined || raw === null || raw === '' || raw === 'unknown') continue;
    const q = questions[field];
    if (!q) {
      errors.push({ field, code: 'unknown_field' });
      continue;
    }
    if (q.kind === 'number') {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,6}(\.\d{1,2})?$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
      if (!Number.isFinite(n) || n < q.min || n > q.max) errors.push({ field, code: 'out_of_range' });
      else applicant[field] = n;
    } else if (q.kind === 'boolean') {
      if (raw === true || raw === 'yes' || raw === 'true') applicant[field] = true;
      else if (raw === false || raw === 'no' || raw === 'false') applicant[field] = false;
      else errors.push({ field, code: 'invalid_choice' });
    } else if (q.kind === 'choice') {
      if (typeof raw === 'string' && q.options.some((o) => o.value === raw)) applicant[field] = raw;
      else errors.push({ field, code: 'invalid_choice' });
    }
  }
  const allowedEvidence = new Set([...(pkg.provenance.documents || []).map((d) => d.id), ...Object.keys(pkg.ruleSet.evidenceLabels || {})]);
  const ev = [];
  if (!Array.isArray(evidence) || evidence.length > 30) errors.push({ field: 'evidence', code: 'bad_evidence' });
  else {
    for (const e of evidence) {
      if (typeof e !== 'string' || !allowedEvidence.has(e)) errors.push({ field: 'evidence', code: 'unknown_document' });
      else if (!ev.includes(e)) ev.push(e);
    }
  }
  if (errors.length) return { ok: false, errors, applicant: null };
  return { ok: true, errors: [], applicant: { ...applicant, evidence: ev.sort() } };
}

const LINE_STATUS = Object.freeze({ need_value: 'missing', need_confirm: 'needs_confirmation', need_evidence: 'needs_evidence', need_fix: 'invalid' });

/**
 * Nested explanation for screen readers and small screens: "all of these" and "one of
 * these" groups with each criterion's status. In a met "one of these" group, the other
 * options are marked notNeeded so they are not read as failures.
 */
export function buildExplanationTree(ruleSet, result) {
  if (!result || result.outcome === 'not_in_effect' || !ruleSet || !ruleSet.rule) return null;
  const status = new Map();
  (result.matched || []).forEach((m) => status.set(typeof m === 'string' ? m : m.id, 'met'));
  (result.unmet || []).forEach((m) => status.set(typeof m === 'string' ? m : m.id, 'not_met'));
  for (const line of result.explanation || result.lines || []) {
    if (line && line.criterion && !status.has(line.criterion)) status.set(line.criterion, LINE_STATUS[line.code] || 'missing');
  }
  const markNotNeeded = (n) => {
    n.notNeeded = true;
    (n.children || []).forEach(markNotNeeded);
  };
  function walk(node) {
    if (node.all || node.any) {
      const children = (node.all || node.any).map(walk);
      const vals = children.map((c) => c.value);
      const value = node.all
        ? vals.includes(false) ? false : vals.includes(null) ? null : true
        : vals.includes(true) ? true : vals.includes(null) ? null : false;
      if (node.any && value === true) children.filter((c) => c.value !== true).forEach(markNotNeeded);
      return { type: node.all ? 'all' : 'any', value, children };
    }
    if (node.not) {
      const child = walk(node.not);
      return { type: 'not', value: child.value === null ? null : !child.value, children: [child] };
    }
    const s = status.get(node.id) || 'missing';
    return { type: 'criterion', id: node.id, field: node.field, evidence: node.evidence || null, status: s, value: s === 'met' ? true : s === 'not_met' ? false : null };
  }
  return walk(ruleSet.rule);
}

/**
 * Policy text in one language, falling back to the author's English text item by item.
 * `fallback` lists the parts that had no translation, so the page can say so.
 */
export function localisePolicy(ruleSet, provenance, language) {
  const t = (language !== 'en' && provenance.translations && provenance.translations[language]) || {};
  const fallback = new Set();
  const pick = (value, translated, part) => {
    if (language !== 'en' && translated === undefined) fallback.add(part);
    return translated === undefined ? value : translated;
  };
  const criteria = {};
  for (const leaf of leavesOf(ruleSet.rule)) criteria[leaf.id] = pick(leaf.text, t.criteria && t.criteria[leaf.id], 'criteria');
  const questions = {};
  for (const [field, q] of Object.entries(provenance.questions || {})) {
    const qt = (t.questions && t.questions[field]) || {};
    questions[field] = {
      ...q,
      label: pick(q.label, qt.label, 'questions'),
      ...(q.help !== undefined ? { help: pick(q.help, qt.help, 'questions') } : {}),
      ...(q.kind === 'choice' ? { options: q.options.map((o) => ({ value: o.value, label: qt.options && qt.options[o.value] !== undefined ? qt.options[o.value] : o.label })) } : {}),
    };
  }
  return {
    language,
    title: pick(ruleSet.title, t.title, 'title'),
    criteria,
    questions,
    documents: (provenance.documents || []).map((d) => ({ ...d, label: pick(d.label, t.documents && t.documents[d.id], 'documents') })),
    documentsNote: provenance.documentsNote ? pick(provenance.documentsNote, t.documentsNote, 'documents') : null,
    notes: (provenance.notes || []).map((n) => ({ ...n, text: pick(n.text, t.notes && t.notes[n.id], 'notes') })),
    fallback: [...fallback].sort(),
  };
}

/** Engine message catalog per language, passed to evaluate() as options.messages. */
export const ENGINE_MESSAGES = Object.freeze({
  hi: Object.freeze({
    meets_criteria: 'दी गई जानकारी के आधार पर इस सेवा की शर्तें पूरी होती दिखती हैं।',
    does_not_meet_criteria: 'दी गई जानकारी के आधार पर कुछ शर्तें पूरी होती नहीं दिखतीं। यह अस्वीकृति नहीं है।',
    needs_information: 'शर्तों की जाँच से पहले और जानकारी चाहिए।',
    advisory: 'यह परिणाम केवल सलाह है। निर्णय एक अधिकारी लेता है, और आप समीक्षा माँग सकते हैं।',
    met: 'पूरी हुई',
    not_met: 'पूरी नहीं हुई',
    need_value: 'कृपया बताएँ',
    need_confirm: 'कृपया दस्तावेज़ से पढ़ा गया मान पुष्टि करें',
    need_evidence: 'प्रमाण चाहिए',
    need_fix: 'कृपया यह मान जाँचें',
  }),
  bn: Object.freeze({
    meets_criteria: 'দেওয়া তথ্য অনুযায়ী এই পরিষেবার শর্তগুলি পূরণ হয়েছে বলে মনে হচ্ছে।',
    does_not_meet_criteria: 'দেওয়া তথ্য অনুযায়ী কিছু শর্ত পূরণ হয়নি বলে মনে হচ্ছে। এটি প্রত্যাখ্যান নয়।',
    needs_information: 'শর্তগুলি যাচাইয়ের আগে আরও তথ্য দরকার।',
    advisory: 'এই ফলাফল শুধু পরামর্শ। সিদ্ধান্ত নেন একজন আধিকারিক, এবং আপনি পর্যালোচনা চাইতে পারেন।',
    met: 'পূরণ হয়েছে',
    not_met: 'পূরণ হয়নি',
    need_value: 'অনুগ্রহ করে জানান',
    need_confirm: 'নথি থেকে পড়া মানটি নিশ্চিত করুন',
    need_evidence: 'প্রমাণ দরকার',
    need_fix: 'এই মানটি যাচাই করুন',
  }),
  ta: Object.freeze({
    meets_criteria: 'கொடுத்த தகவலின்படி இந்தச் சேவையின் நிபந்தனைகள் பூர்த்தியாவதாகத் தெரிகிறது.',
    does_not_meet_criteria: 'கொடுத்த தகவலின்படி சில நிபந்தனைகள் பூர்த்தியாகவில்லை எனத் தெரிகிறது. இது நிராகரிப்பு அல்ல.',
    needs_information: 'நிபந்தனைகளைச் சரிபார்க்கும் முன் கூடுதல் தகவல் தேவை.',
    advisory: 'இந்த முடிவு ஆலோசனை மட்டுமே. ஒரு அலுவலர் முடிவு செய்வார்; நீங்கள் மறுஆய்வு கேட்கலாம்.',
    met: 'பூர்த்தியானது',
    not_met: 'பூர்த்தியாகவில்லை',
    need_value: 'தயவுசெய்து தெரிவிக்கவும்',
    need_confirm: 'ஆவணத்திலிருந்து படித்த மதிப்பை உறுதிப்படுத்தவும்',
    need_evidence: 'சான்று தேவை',
    need_fix: 'இந்த மதிப்பைச் சரிபார்க்கவும்',
  }),
});

const messagesFor = (language) => (language && ENGINE_MESSAGES[language]) || undefined;
const pickLanguage = (language) => (POLICY_LANGUAGES.includes(language) ? language : 'en');

/** The parts of an engine result that are kept and returned. No applicant values. */
function evaluationSummary(result) {
  return {
    engineVersion: result.engineVersion,
    ruleSetId: result.ruleSetId,
    service: result.service,
    ruleVersion: result.ruleVersion,
    effectiveFrom: result.effectiveFrom,
    effectiveTo: result.effectiveTo,
    asOf: result.asOf,
    outcome: result.outcome,
    matched: (result.matched || []).map((m) => m.id),
    unmet: (result.unmet || []).map((m) => m.id),
    missingFields: result.missingFields || [],
    missingEvidence: result.missingEvidence || [],
    needsConfirmation: result.needsConfirmation || [],
    invalidFields: result.invalidFields || [],
    lines: (result.explanation || []).map((l) => ({ code: l.code, ...(l.criterion ? { criterion: l.criterion } : {}) })),
    requiresHumanDecision: true,
  };
}

function documentChecklist(provenance, evidence) {
  const have = new Set(evidence || []);
  const documents = (provenance.documents || []).map((d) => ({ id: d.id, have: have.has(d.id) }));
  return { documents, missingDocuments: documents.filter((d) => !d.have).map((d) => d.id) };
}

// ---------------------------------------------------------------------------
// Audit chain in the engine's format (verifyAuditLog can check it)
// ---------------------------------------------------------------------------

const AUDIT_BASE_KEYS = ['seq', 'at', 'type', 'actorId', 'actorRole', 'engineVersion', 'prevHash', 'hash'];

function auditExtras(fields) {
  const extra = {};
  for (const key of Object.keys(fields).sort()) {
    if (AUDIT_BASE_KEYS.includes(key)) continue;
    const v = fields[key];
    if (v === undefined) continue;
    extra[key] = v;
  }
  return extra;
}

/**
 * Append one entry to a chain. The body has the engine's shape and key order (extras
 * sorted), so verifyAuditLog accepts a stored chain after canonicalAuditEntry.
 */
export function chainAuditEntry(head, fields) {
  const seq = (head && Number.isInteger(head.seq) ? head.seq : 0) + 1;
  const prevHash = head && typeof head.hash === 'string' ? head.hash : '0'.repeat(64);
  const body = {
    seq,
    at: fields.at,
    type: fields.type,
    actorId: fields.actorId === undefined ? null : fields.actorId,
    actorRole: fields.actorRole === undefined ? null : fields.actorRole,
    engineVersion: ENGINE_VERSION,
    ...auditExtras(fields),
    prevHash,
  };
  body.hash = sha256Hex(JSON.stringify(body));
  return body;
}

/** Restore the hashing key order of an entry read back from a database. */
export function canonicalAuditEntry(entry) {
  const out = { seq: entry.seq, at: entry.at, type: entry.type, actorId: entry.actorId ?? null, actorRole: entry.actorRole ?? null, engineVersion: entry.engineVersion };
  Object.assign(out, auditExtras(entry));
  out.prevHash = entry.prevHash;
  out.hash = entry.hash;
  return out;
}

/** Engine events from a rebuilt registry, ready to append to the persisted chain. */
function registryEventsToFields(registry) {
  return registry.auditLog().map((ev) => {
    const rest = { ...ev };
    delete rest.seq;
    delete rest.prevHash;
    delete rest.hash;
    delete rest.engineVersion;
    return rest;
  });
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export const versionDocId = (service, version) => `${service}__v${version}`;

const coreStatusOf = (status) => (status === 'approved' ? 'approved' : status === 'withdrawn' ? 'withdrawn' : 'draft');

function registryFor(records, { now, onlyPublished = false, decisions = [] } = {}) {
  const versions = records
    .filter((r) => !onlyPublished || (r.published && r.status === 'approved'))
    .map((r) => ({
      ruleSet: r.ruleSet,
      status: coreStatusOf(r.status),
      publishedBy: r.authorRef,
      approvedBy: r.approverRef || null,
      rollbackOf: r.rollbackOf ?? null,
    }));
  try {
    return createPolicyRegistry({ now, restore: { versions, decisions } });
  } catch (err) {
    throw fromEngineError(err);
  }
}

function versionSummary(r) {
  return {
    version: r.version,
    status: r.status,
    published: Boolean(r.published),
    title: r.ruleSet.title,
    kind: r.provenance.kind,
    verificationStatus: r.provenance.verificationStatus,
    effectiveFrom: isoDay(r.ruleSet.effectiveFrom),
    effectiveTo: r.ruleSet.effectiveTo === null ? null : isoDay(r.ruleSet.effectiveTo),
    rollbackOf: r.rollbackOf ?? null,
    authorRef: r.authorRef,
    approverRef: r.approverRef || null,
    updatedAtMs: r.updatedAtMs,
  };
}

function metaFrom(service, records, previous, nowMs) {
  const sorted = records.slice().sort((a, b) => a.version - b.version);
  const latest = sorted[sorted.length - 1];
  return {
    service,
    maxVersion: Math.max(previous ? previous.maxVersion : 0, ...sorted.map((r) => r.version)),
    jurisdictionKey: latest ? latest.jurisdictionKey : previous?.jurisdictionKey || '',
    title: latest ? latest.ruleSet.title : previous?.title || service,
    scheme: latest ? latest.provenance.scheme : previous?.scheme || '',
    publishedVersions: sorted.filter((r) => r.published && r.status === 'approved').map((r) => r.version),
    versions: sorted.map(versionSummary),
    updatedAtMs: nowMs,
  };
}

/** Public view of a policy version: no staff references. */
function publicPolicyView(r) {
  return {
    service: r.service,
    version: r.version,
    ruleSet: { ...r.ruleSet, effectiveFrom: isoDay(r.ruleSet.effectiveFrom), effectiveTo: r.ruleSet.effectiveTo === null ? null : isoDay(r.ruleSet.effectiveTo) },
    provenance: { ...r.provenance, fixtures: undefined, verifiedBy: undefined },
    jurisdictionLabel: getApplicabilityLabel({ jurisdiction: r.provenance.jurisdiction }),
    requiredFields: requiredFields(r.ruleSet),
    approvedOn: isoDay(r.approvedAtMs),
    publishedOn: isoDay(r.publishedAtMs),
    rollbackOf: r.rollbackOf ?? null,
  };
}

function staffVersionView(r) {
  return {
    ...publicPolicyView(r),
    provenance: r.provenance,
    status: r.status,
    published: Boolean(r.published),
    authorRef: r.authorRef,
    lastEditedBy: r.lastEditedBy,
    approverRef: r.approverRef || null,
    publishedBy: r.publishedBy || null,
    reviews: r.reviews || [],
    basedOn: r.basedOn ?? null,
    createdAtMs: r.createdAtMs,
    updatedAtMs: r.updatedAtMs,
    package: { ruleSet: { ...r.ruleSet, effectiveFrom: isoDay(r.ruleSet.effectiveFrom), effectiveTo: r.ruleSet.effectiveTo === null ? undefined : isoDay(r.ruleSet.effectiveTo) }, provenance: r.provenance },
  };
}

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

const defaultIdFactory = () => {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID().replace(/-/g, '').slice(0, 24);
  return sha256Hex(`${Date.now()}:${Math.random()}`).slice(0, 24);
};

export function createEligibilityPolicyWorkflow({ store, now = () => Date.now(), retention = DEFAULT_RETENTION, idFactory = defaultIdFactory } = {}) {
  if (!store || typeof store.runTransaction !== 'function') throw new PolicyWorkflowError('storage_unavailable', 'A store is required.');
  const keep = { ...DEFAULT_RETENTION, ...(retention || {}) };

  /** Record a refusal in the audit chain, then throw it. */
  async function deny(actor, code, extra = {}) {
    const at = now();
    await store
      .runTransaction(async (tx) => {
        tx.appendAudit({ at, type: 'denied', actorId: actor && actor.ref ? actor.ref : null, actorRole: actor && actor.role ? actor.role : null, reasonCode: code, ...extra });
      })
      .catch(() => {});
    throw new PolicyWorkflowError(code, undefined);
  }

  /**
   * Run an engine call. When the engine refuses, its own audit events (for example
   * "denied") ride on the error, and transact() stores them after the failed
   * transaction has ended.
   */
  function engine(registry, fn) {
    try {
      return fn();
    } catch (err) {
      const out = fromEngineError(err);
      const events = registryEventsToFields(registry);
      if (events.length && out && typeof out === 'object') out.auditEvents = events;
      throw out;
    }
  }

  async function transact(work) {
    try {
      return await store.runTransaction(work);
    } catch (err) {
      if (err && Array.isArray(err.auditEvents)) {
        const events = err.auditEvents;
        delete err.auditEvents;
        await store.runTransaction(async (tx) => events.forEach((e) => tx.appendAudit(e))).catch(() => {});
      }
      throw err;
    }
  }

  function notify(tx, n, nowMs) {
    tx.putNotification({
      id: `ntf-${idFactory()}`,
      type: n.type,
      service: n.service || null,
      ruleVersion: n.ruleVersion ?? null,
      caseId: n.caseId || null,
      audienceRef: n.audienceRef || null,
      audienceRole: n.audienceRole || null,
      jurisdictionKey: n.jurisdictionKey || null,
      read: false,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + keep.notificationDays * DAY_MS,
    });
  }

  async function loadVersionForStaff(actor, service, version) {
    if (!ID_RE.test(String(service)) || !Number.isInteger(version) || version < 1) throw new PolicyWorkflowError('not_found');
    const record = await store.getVersion(service, version);
    if (!record) throw new PolicyWorkflowError('not_found');
    if (!scopeCoversPolicy(actor.scope, record.jurisdictionKey)) await deny(actor, 'wrong_jurisdiction', { service, ruleVersion: version });
    return record;
  }

  /** Persist the versions a registry changed, plus its events, in the open transaction. */
  function persistRegistry(tx, registry, records, service, meta, nowMs, patch = () => ({})) {
    const byVersion = new Map(records.map((r) => [r.version, r]));
    const out = [];
    for (const h of registry.history(service)) {
      const entry = registry.get(service, h.version);
      const prev = byVersion.get(h.version);
      if (!prev) continue;
      const next = { ...prev, ruleSet: entry.ruleSet, ...patch(prev, entry) };
      if (JSON.stringify(next) !== JSON.stringify(prev)) {
        next.updatedAtMs = nowMs;
        tx.putVersion(next);
      }
      out.push(next);
    }
    for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
    tx.putServiceMeta(metaFrom(service, out, meta, nowMs));
    return out;
  }

  // ----- policy authoring -------------------------------------------------

  async function createDraft(actor, { package: input, copyFrom, service } = {}) {
    requireStaff(actor, ['author']);
    let pkg = input;
    if (copyFrom !== undefined) {
      if (typeof service !== 'string' || !Number.isInteger(copyFrom)) throw new PolicyWorkflowError('invalid_input', 'Give the service and the version to copy.');
      const source = await loadVersionForStaff(actor, service, copyFrom);
      pkg = staffVersionView(source).package;
    }
    const v = validatePolicyPackage(pkg);
    if (!v.ok) throw new PolicyWorkflowError('invalid_package', 'The policy package has errors.', v.errors);
    const { ruleSet, provenance } = v.value;
    const jurisdictionKey = jurisdictionKeyOf(provenance.jurisdiction);
    if (!scopeCoversPolicy(actor.scope, jurisdictionKey)) await deny(actor, 'wrong_jurisdiction', { service: ruleSet.service });
    const nowMs = now();
    return transact(async (tx) => {
      const meta = await tx.getServiceMeta(ruleSet.service);
      if (meta && !scopeCoversPolicy(actor.scope, meta.jurisdictionKey)) throw new PolicyWorkflowError('wrong_jurisdiction');
      const records = await tx.listVersions(ruleSet.service);
      if (records.length >= LIMITS.maxVersionsPerService) throw new PolicyWorkflowError('too_many', 'This service has too many versions.');
      const next = Math.max(meta ? meta.maxVersion : 0, ...records.map((r) => r.version), 0) + 1;
      if (await tx.getVersion(ruleSet.service, next)) throw new PolicyWorkflowError('conflict', 'Someone else created a version at the same time. Try again.');
      const registry = registryFor(records, { now: () => nowMs });
      engine(registry, () => registry.publish({ id: actor.ref, role: 'author' }, { ...ruleSet, version: next }));
      const entry = registry.get(ruleSet.service, next);
      const record = {
        id: versionDocId(ruleSet.service, next),
        service: ruleSet.service,
        version: next,
        status: 'draft',
        published: false,
        ruleSet: entry.ruleSet,
        provenance,
        jurisdictionKey,
        authorRef: actor.ref,
        lastEditedBy: actor.ref,
        approverRef: null,
        publishedBy: null,
        reviews: [],
        rollbackOf: null,
        basedOn: copyFrom === undefined ? null : copyFrom,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        approvedAtMs: null,
        publishedAtMs: null,
      };
      tx.putVersion(record);
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      tx.putServiceMeta(metaFrom(ruleSet.service, [...records, record], meta, nowMs));
      return staffVersionView(record);
    });
  }

  /** Author imports the converted official packages as drafts, once per service. */
  async function importOfficialPackages(actor, packages = OFFICIAL_POLICY_PACKAGES) {
    requireStaff(actor, ['author']);
    const created = [];
    const skipped = [];
    for (const pkg of packages) {
      const service = pkg.ruleSet.service;
      if (await store.getServiceMeta(service)) {
        skipped.push({ service, reason: 'exists' });
        continue;
      }
      if (!scopeCoversPolicy(actor.scope, jurisdictionKeyOf(pkg.provenance.jurisdiction))) {
        skipped.push({ service, reason: 'wrong_jurisdiction' });
        continue;
      }
      const view = await createDraft(actor, { package: copy(pkg) });
      created.push({ service, version: view.version });
    }
    return { created, skipped };
  }

  async function updateDraft(actor, service, version, { package: input, expectedUpdatedAtMs } = {}) {
    requireStaff(actor, ['author']);
    await loadVersionForStaff(actor, service, version);
    const v = validatePolicyPackage(input);
    if (!v.ok) throw new PolicyWorkflowError('invalid_package', 'The policy package has errors.', v.errors);
    const { ruleSet, provenance } = v.value;
    if (ruleSet.service !== service) throw new PolicyWorkflowError('invalid_input', 'The service of a version cannot change.');
    const jurisdictionKey = jurisdictionKeyOf(provenance.jurisdiction);
    if (!scopeCoversPolicy(actor.scope, jurisdictionKey)) await deny(actor, 'wrong_jurisdiction', { service, ruleVersion: version });
    const nowMs = now();
    return transact(async (tx) => {
      const record = await tx.getVersion(service, version);
      if (!record) throw new PolicyWorkflowError('not_found');
      if (!['draft', 'changes_requested'].includes(record.status)) throw new PolicyWorkflowError('bad_state', 'Only a draft can be edited. Create a new draft from this version instead.');
      if (expectedUpdatedAtMs !== undefined && expectedUpdatedAtMs !== record.updatedAtMs) throw new PolicyWorkflowError('stale', 'Someone else changed this draft. Reload it.');
      const updated = { ...record, ruleSet: { ...ruleSet, version }, provenance, jurisdictionKey, status: 'draft', lastEditedBy: actor.ref, updatedAtMs: nowMs };
      tx.putVersion(updated);
      tx.appendAudit({ at: nowMs, type: 'draft_updated', actorId: actor.ref, actorRole: actor.role, service, ruleVersion: version });
      const records = (await tx.listVersions(service)).map((r) => (r.version === version ? updated : r));
      tx.putServiceMeta(metaFrom(service, records, await tx.getServiceMeta(service), nowMs));
      return staffVersionView(updated);
    });
  }

  function runFixtures(record) {
    const fixtures = record.provenance.fixtures || [];
    if (!fixtures.length) return { counts: {}, results: [], mismatches: [], changed: [], ruleVersion: record.version, compareVersion: null };
    return simulate(record.ruleSet, fixtures.map((f) => ({ name: f.name, applicant: f.applicant, expected: f.expected })), { asOf: record.ruleSet.effectiveFrom });
  }

  async function submitForReview(actor, service, version) {
    requireStaff(actor, ['author']);
    await loadVersionForStaff(actor, service, version);
    const nowMs = now();
    return transact(async (tx) => {
      const record = await tx.getVersion(service, version);
      if (!record || record.status !== 'draft') throw new PolicyWorkflowError('bad_state', 'Only a draft can be sent for review.');
      const sim = runFixtures(record);
      if (sim.mismatches.length) throw new PolicyWorkflowError('fixtures_fail', 'Some test cases do not give the expected result.', sim.mismatches);
      const updated = { ...record, status: 'in_review', updatedAtMs: nowMs };
      tx.putVersion(updated);
      tx.appendAudit({ at: nowMs, type: 'submitted_for_review', actorId: actor.ref, actorRole: actor.role, service, ruleVersion: version });
      notify(tx, { type: 'review_requested', service, ruleVersion: version, audienceRole: 'approver', jurisdictionKey: record.jurisdictionKey }, nowMs);
      const records = (await tx.listVersions(service)).map((r) => (r.version === version ? updated : r));
      tx.putServiceMeta(metaFrom(service, records, await tx.getServiceMeta(service), nowMs));
      return staffVersionView(updated);
    });
  }

  /** Fixtures, a diff against the published version in effect, and engine conflicts. */
  async function simulateVersion(actor, service, version) {
    requireStaff(actor, STAFF_ROLES);
    const record = await loadVersionForStaff(actor, service, version);
    const records = await store.listVersions(service);
    const published = registryFor(records, { now, onlyPublished: true }).activeAt(service, record.ruleSet.effectiveFrom);
    const fixtures = (record.provenance.fixtures || []).map((f) => ({ name: f.name, applicant: f.applicant, expected: f.expected }));
    const options = { asOf: record.ruleSet.effectiveFrom };
    if (published && published.version !== record.version) options.compareWith = published;
    const simulation = simulate(record.ruleSet, fixtures, options);
    const approved = records.filter((r) => r.status === 'approved' && r.version !== version).map((r) => r.ruleSet);
    const conflicts = detectConflicts([...approved, record.ruleSet]);
    const leaves = leavesOf(record.ruleSet.rule);
    return {
      service,
      version,
      simulation,
      conflicts,
      citations: { criteria: leaves.length, cited: leaves.filter((l) => record.provenance.criteria[l.id]).length },
      engineLimits: { maxDepth: ENGINE_LIMITS.maxDepth, maxNodes: ENGINE_LIMITS.maxNodes },
    };
  }

  async function reviewVersion(actor, service, version, { decision, reason, sourcesChecked } = {}) {
    requireStaff(actor, ['approver']);
    await loadVersionForStaff(actor, service, version);
    if (!['approve', 'request_changes'].includes(decision)) throw new PolicyWorkflowError('invalid_input', 'Choose approve or request changes.');
    const why = cleanReason(reason);
    const nowMs = now();
    return transact(async (tx) => {
      const record = await tx.getVersion(service, version);
      if (!record || record.status !== 'in_review') throw new PolicyWorkflowError('bad_state', 'Only a version in review can be reviewed.');
      if (record.authorRef === actor.ref || record.lastEditedBy === actor.ref) throw new PolicyWorkflowError('self_review', 'The author of a draft cannot review it.');
      const records = await tx.listVersions(service);
      const meta = await tx.getServiceMeta(service);
      const review = { decision, reason: why, reviewerRef: actor.ref, atMs: nowMs };
      if (decision === 'request_changes') {
        const updated = { ...record, status: 'changes_requested', reviews: [...(record.reviews || []), review], updatedAtMs: nowMs };
        tx.putVersion(updated);
        tx.appendAudit({ at: nowMs, type: 'changes_requested', actorId: actor.ref, actorRole: actor.role, service, ruleVersion: version });
        notify(tx, { type: 'changes_requested', service, ruleVersion: version, audienceRef: record.authorRef }, nowMs);
        tx.putServiceMeta(metaFrom(service, records.map((r) => (r.version === version ? updated : r)), meta, nowMs));
        return staffVersionView(updated);
      }
      if (record.provenance.kind === 'official' && sourcesChecked !== true) throw new PolicyWorkflowError('sources_not_checked', 'Confirm that you checked every condition against its cited source.');
      const sim = runFixtures(record);
      if (sim.mismatches.length) throw new PolicyWorkflowError('fixtures_fail', 'Some test cases do not give the expected result.', sim.mismatches);
      const registry = registryFor(records, { now: () => nowMs });
      engine(registry, () => registry.approve({ id: actor.ref, role: 'approver' }, service, version, why));
      const out = persistRegistry(tx, registry, records, service, meta, nowMs, (prev, entry) => {
        if (prev.version !== version) return {};
        return {
          status: 'approved',
          approverRef: entry.approvedBy,
          approvedAtMs: nowMs,
          reviews: [...(prev.reviews || []), review],
          provenance: prev.provenance.kind === 'official'
            ? { ...prev.provenance, verificationStatus: 'verified', verifiedOn: isoDay(nowMs), verifiedBy: actor.ref }
            : prev.provenance,
        };
      });
      notify(tx, { type: 'version_approved', service, ruleVersion: version, audienceRef: record.authorRef }, nowMs);
      return staffVersionView(out.find((r) => r.version === version));
    });
  }

  async function publishVersion(actor, service, version) {
    requireStaff(actor, ['approver']);
    await loadVersionForStaff(actor, service, version);
    const nowMs = now();
    return transact(async (tx) => {
      const record = await tx.getVersion(service, version);
      if (!record || record.status !== 'approved' || record.published) throw new PolicyWorkflowError('bad_state', 'Only an approved, unpublished version can be published.');
      if (record.provenance.kind !== 'official') throw new PolicyWorkflowError('synthetic_not_publishable', 'Synthetic test rules cannot be shown to citizens.');
      const updated = { ...record, published: true, publishedBy: actor.ref, publishedAtMs: nowMs, updatedAtMs: nowMs };
      tx.putVersion(updated);
      tx.appendAudit({ at: nowMs, type: 'released_to_public', actorId: actor.ref, actorRole: actor.role, service, ruleVersion: version });
      notify(tx, { type: 'version_published', service, ruleVersion: version, audienceRef: record.authorRef }, nowMs);
      const records = (await tx.listVersions(service)).map((r) => (r.version === version ? updated : r));
      tx.putServiceMeta(metaFrom(service, records, await tx.getServiceMeta(service), nowMs));
      return staffVersionView(updated);
    });
  }

  async function withdrawVersion(actor, service, version, { reason } = {}) {
    requireStaff(actor, ['approver']);
    await loadVersionForStaff(actor, service, version);
    const why = cleanReason(reason);
    const nowMs = now();
    return transact(async (tx) => {
      const records = await tx.listVersions(service);
      const meta = await tx.getServiceMeta(service);
      const record = records.find((r) => r.version === version);
      if (!record) throw new PolicyWorkflowError('not_found');
      const registry = registryFor(records, { now: () => nowMs });
      engine(registry, () => registry.withdraw({ id: actor.ref, role: 'approver' }, service, version, why));
      const out = persistRegistry(tx, registry, records, service, meta, nowMs, (prev) => (prev.version === version
        ? { status: 'withdrawn', published: false, withdrawnAtMs: nowMs, reviews: [...(prev.reviews || []), { decision: 'withdraw', reason: why, reviewerRef: actor.ref, atMs: nowMs }] }
        : {}));
      notify(tx, { type: 'version_withdrawn', service, ruleVersion: version, audienceRef: record.authorRef }, nowMs);
      return staffVersionView(out.find((r) => r.version === version));
    });
  }

  /**
   * The engine's rollback: a NEW approved version copying an older approved or withdrawn
   * one, from `effectiveFrom`, closing the open period of earlier versions. It is
   * published at once because it restores rules that were already reviewed.
   */
  async function rollbackVersion(actor, service, { toVersion, effectiveFrom, reason } = {}) {
    requireStaff(actor, ['approver']);
    const target = await loadVersionForStaff(actor, service, toVersion);
    const why = cleanReason(reason);
    const nowMs = now();
    const from = effectiveFrom === undefined || effectiveFrom === null || effectiveFrom === '' ? isoDay(nowMs) : effectiveFrom;
    if (!validIsoDate(from)) throw new PolicyWorkflowError('bad_date', 'Give the date the rollback takes effect (YYYY-MM-DD).');
    return transact(async (tx) => {
      const records = await tx.listVersions(service);
      const meta = await tx.getServiceMeta(service);
      if (records.length >= LIMITS.maxVersionsPerService) throw new PolicyWorkflowError('too_many', 'This service has too many versions.');
      const registry = registryFor(records, { now: () => nowMs });
      const result = engine(registry, () => registry.rollback({ id: actor.ref, role: 'approver' }, service, toVersion, from, why));
      const entry = registry.get(service, result.version);
      const created = {
        id: versionDocId(service, result.version),
        service,
        version: result.version,
        status: 'approved',
        published: true,
        ruleSet: entry.ruleSet,
        provenance: target.provenance,
        jurisdictionKey: target.jurisdictionKey,
        authorRef: actor.ref,
        lastEditedBy: actor.ref,
        approverRef: actor.ref,
        publishedBy: actor.ref,
        reviews: [{ decision: 'rollback', reason: why, reviewerRef: actor.ref, atMs: nowMs }],
        rollbackOf: toVersion,
        basedOn: toVersion,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        approvedAtMs: nowMs,
        publishedAtMs: nowMs,
      };
      const out = persistRegistry(tx, registry, records, service, meta, nowMs);
      tx.putVersion(created);
      tx.appendAudit({ at: nowMs, type: 'released_to_public', actorId: actor.ref, actorRole: actor.role, service, ruleVersion: result.version });
      tx.putServiceMeta(metaFrom(service, [...out, created], meta, nowMs));
      notify(tx, { type: 'version_rolled_back', service, ruleVersion: result.version, audienceRole: 'approver', jurisdictionKey: target.jurisdictionKey }, nowMs);
      return staffVersionView(created);
    });
  }

  async function listPolicies(actor) {
    requireStaff(actor, STAFF_ROLES);
    const metas = await store.listServiceMetas({ limit: LIMITS.maxServices });
    return { services: metas.filter((m) => scopeCoversPolicy(actor.scope, m.jurisdictionKey)).sort((a, b) => a.service.localeCompare(b.service)) };
  }

  async function getVersion(actor, service, version) {
    requireStaff(actor, STAFF_ROLES);
    return staffVersionView(await loadVersionForStaff(actor, service, version));
  }

  // ----- published policies (public) ---------------------------------------

  async function activePublished(service, atMs) {
    if (typeof service !== 'string' || !ID_RE.test(service)) return null;
    const meta = await store.getServiceMeta(service);
    if (!meta || !meta.publishedVersions || !meta.publishedVersions.length) return null;
    const records = (await Promise.all(meta.publishedVersions.map((v) => store.getVersion(service, v)))).filter(Boolean);
    const ruleSet = registryFor(records, { now, onlyPublished: true }).activeAt(service, atMs);
    return ruleSet ? records.find((r) => r.version === ruleSet.version) : null;
  }

  async function listPublished() {
    const nowMs = now();
    const metas = await store.listServiceMetas({ limit: LIMITS.maxServices });
    const out = [];
    for (const meta of metas) {
      if (!meta.publishedVersions || !meta.publishedVersions.length) continue;
      const record = await activePublished(meta.service, nowMs);
      if (!record) continue;
      const view = publicPolicyView(record);
      out.push({
        service: view.service,
        version: view.version,
        title: view.ruleSet.title,
        titles: Object.fromEntries(Object.entries(record.provenance.translations || {}).filter(([, t]) => t.title).map(([k, t]) => [k, t.title])),
        scheme: record.provenance.scheme,
        jurisdiction: record.provenance.jurisdiction,
        jurisdictionLabel: view.jurisdictionLabel,
        effectiveFrom: view.ruleSet.effectiveFrom,
        effectiveTo: view.ruleSet.effectiveTo,
        verificationStatus: record.provenance.verificationStatus,
        lastVerifiedOn: record.provenance.lastVerifiedOn,
      });
    }
    return { asOf: isoDay(nowMs), policies: out.sort((a, b) => a.title.localeCompare(b.title)) };
  }

  async function getPublishedPolicy(service) {
    const record = await activePublished(service, now());
    if (!record) throw new PolicyWorkflowError('no_policy', 'No published rules are in effect for this service today.');
    return publicPolicyView(record);
  }

  function evaluateRecord(record, applicant, atMs, language) {
    const result = evaluate(record.ruleSet, applicant, { asOf: atMs, messages: messagesFor(language) });
    const summary = evaluationSummary(result);
    return { result, summary, tree: buildExplanationTree(record.ruleSet, result), ...documentChecklist(record.provenance, applicant.evidence) };
  }

  /** Anonymous advice. Nothing is stored and nothing is audited. */
  async function check({ service, answers, evidence, state, language } = {}) {
    const nowMs = now();
    const record = await activePublished(service, nowMs);
    if (!record) throw new PolicyWorkflowError('no_policy', 'No published rules are in effect for this service today.');
    const cleaned = cleanAnswers(record, answers, evidence || []);
    if (!cleaned.ok) throw new PolicyWorkflowError(cleaned.errors.some((e) => e.code === 'personal_data') ? 'personal_data_rejected' : 'invalid_answers', 'Some answers are not valid.', cleaned.errors);
    const lang = pickLanguage(language);
    const ev = evaluateRecord(record, cleaned.applicant, nowMs, lang);
    const appliesToState = state ? INDIAN_STATES_AND_UTS.includes(state) && matchesJurisdiction({ jurisdiction: record.provenance.jurisdiction }, { state }) : null;
    return {
      evaluation: { ...ev.summary, explanation: ev.result.explanation, appealPath: ev.result.appealPath },
      tree: ev.tree,
      documents: ev.documents,
      missingDocuments: ev.missingDocuments,
      appliesToState,
      stored: false,
    };
  }

  // ----- citizen cases ----------------------------------------------------

  const expiryFor = (status, nowMs) => nowMs + (['decided', 'appeal_resolved', 'appealed'].includes(status) ? keep.closedCaseDays : keep.openCaseDays) * DAY_MS;
  const expired = (c, nowMs) => Number.isFinite(c.expiresAtMs) && c.expiresAtMs <= nowMs;

  async function caseView(c, { forStaff = false, withTree = true } = {}) {
    const latest = c.evaluations[c.evaluations.length - 1] || null;
    let tree = null;
    let policy = null;
    if (latest && withTree && !c.minimised) {
      const record = await store.getVersion(c.service, latest.ruleVersion);
      if (record) {
        tree = buildExplanationTree(record.ruleSet, latest);
        policy = publicPolicyView(record);
      }
    }
    const decision = c.decision
      ? { decision: c.decision.decision, reason: c.decision.reason, ruleVersion: c.decision.ruleVersion, adviceOutcome: c.decision.adviceOutcome, atMs: c.decision.atMs, ...(forStaff ? { decidedBy: c.decision.decidedBy } : {}) }
      : null;
    const appeal = c.appeal
      ? { status: c.appeal.status, reason: c.appeal.reason, resolution: c.appeal.resolution || null, atMs: c.appeal.atMs, resolvedAtMs: c.appeal.resolvedAtMs || null, ...(forStaff ? { resolvedBy: c.appeal.resolvedBy || null } : {}) }
      : null;
    return {
      caseId: c.caseId,
      service: c.service,
      state: c.state,
      status: c.status,
      minimised: Boolean(c.minimised),
      evaluations: c.evaluations.map((e) => (c.minimised ? { evaluationId: e.evaluationId, ruleVersion: e.ruleVersion, outcome: e.outcome, createdAtMs: e.createdAtMs, reason: e.reason } : e)),
      latest: latest && !c.minimised ? latest : null,
      tree,
      policy,
      decision,
      decisionHistory: forStaff ? c.decisionHistory || [] : (c.decisionHistory || []).map(({ decidedBy, ...rest }) => (void decidedBy, rest)),
      appeal,
      ...(forStaff ? { citizenRef: c.citizenRef } : {}),
      createdAtMs: c.createdAtMs,
      updatedAtMs: c.updatedAtMs,
      expiresAtMs: c.expiresAtMs,
    };
  }

  function newEvaluationRecord(ev, applicant, nowMs, reason, note) {
    const answers = { ...applicant };
    delete answers.evidence;
    return {
      evaluationId: `evl-${idFactory()}`,
      ...ev.summary,
      answers,
      evidence: applicant.evidence || [],
      documents: ev.documents,
      missingDocuments: ev.missingDocuments,
      reason,
      ...(note ? { note } : {}),
      createdAtMs: nowMs,
    };
  }

  async function createCase(actor, { service, state, answers, evidence, language, requestId } = {}) {
    requireSignedIn(actor);
    if (!INDIAN_STATES_AND_UTS.includes(state)) throw new PolicyWorkflowError('invalid_input', 'Choose your State or Union Territory.', [{ field: 'state', code: 'required' }]);
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(requestId))) throw new PolicyWorkflowError('invalid_input', 'Bad request id.');
    const nowMs = now();
    const record = await activePublished(service, nowMs);
    if (!record) throw new PolicyWorkflowError('no_policy', 'No published rules are in effect for this service today.');
    if (!matchesJurisdiction({ jurisdiction: record.provenance.jurisdiction }, { state })) throw new PolicyWorkflowError('policy_not_for_area', 'These rules do not apply in the area you chose.');
    const cleaned = cleanAnswers(record, answers, evidence || []);
    if (!cleaned.ok) throw new PolicyWorkflowError(cleaned.errors.some((e) => e.code === 'personal_data') ? 'personal_data_rejected' : 'invalid_answers', 'Some answers are not valid.', cleaned.errors);
    const open = (await store.listCases({ citizenRef: actor.ref, limit: LIMITS.maxListLimit })).filter((c) => !expired(c, nowMs) && ['awaiting_decision', 'more_information', 'appealed'].includes(c.status));
    if (open.length >= LIMITS.maxOpenCasesPerCitizen) throw new PolicyWorkflowError('too_many', 'You have too many open requests.');
    const caseId = requestId ? `case-${sha256Hex(`${actor.ref}|${requestId}`).slice(0, 24)}` : `case-${idFactory()}`;
    const lang = pickLanguage(language);
    const stored = await transact(async (tx) => {
      const existing = await tx.getCase(caseId);
      if (existing) {
        if (existing.citizenRef !== actor.ref || existing.service !== service) throw new PolicyWorkflowError('conflict', 'This request id was already used.');
        return { record: existing, duplicate: true };
      }
      const registry = registryFor([record], { now: () => nowMs, onlyPublished: true });
      const result = registry.evaluateFor(service, caseId, cleaned.applicant, nowMs, { messages: messagesFor(lang) });
      const ev = { result, summary: evaluationSummary(result), ...documentChecklist(record.provenance, cleaned.applicant.evidence) };
      const c = {
        caseId,
        citizenRef: actor.ref,
        service,
        state,
        jurisdictionKey: state,
        status: 'awaiting_decision',
        language: lang,
        evaluations: [newEvaluationRecord(ev, cleaned.applicant, nowMs, 'initial')],
        decision: null,
        decisionHistory: [],
        appeal: null,
        minimised: false,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        expiresAtMs: expiryFor('awaiting_decision', nowMs),
      };
      tx.putCase(c);
      tx.appendAudit({ at: nowMs, type: 'case_created', actorId: actor.ref, actorRole: 'citizen', service, caseId, ruleVersion: record.version });
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      notify(tx, { type: 'case_created', service, caseId, audienceRole: 'officer', jurisdictionKey: state }, nowMs);
      return { record: c, duplicate: false };
    });
    return { duplicate: stored.duplicate, case: await caseView(stored.record) };
  }

  async function loadOwnCase(actor, caseId) {
    requireSignedIn(actor);
    if (typeof caseId !== 'string' || !ID_RE.test(caseId)) throw new PolicyWorkflowError('not_found');
    const c = await store.getCase(caseId);
    if (!c || expired(c, now())) throw new PolicyWorkflowError('not_found');
    if (c.citizenRef !== actor.ref) await deny(actor, 'not_owner', { caseId });
    return c;
  }

  async function listMyCases(actor) {
    requireSignedIn(actor);
    const nowMs = now();
    const rows = (await store.listCases({ citizenRef: actor.ref, limit: LIMITS.maxListLimit })).filter((c) => !expired(c, nowMs));
    return { cases: await Promise.all(rows.map((c) => caseView(c, { withTree: false }))) };
  }

  async function getCase(actor, caseId) {
    requireSignedIn(actor);
    if (typeof caseId !== 'string' || !ID_RE.test(caseId)) throw new PolicyWorkflowError('not_found');
    const c = await store.getCase(caseId);
    if (!c || expired(c, now())) throw new PolicyWorkflowError('not_found');
    if (c.citizenRef === actor.ref) return caseView(c);
    if (actor.role === 'officer' && scopeCoversState(actor.scope, c.state)) return caseView(c, { forStaff: true });
    return deny(actor, 'not_owner', { caseId });
  }

  /** The applicant corrects answers. The earlier evaluation is kept; the newest rules in effect apply. */
  async function correctCase(actor, caseId, { answers, evidence, note, language } = {}) {
    const c0 = await loadOwnCase(actor, caseId);
    const nowMs = now();
    const record = await activePublished(c0.service, nowMs);
    if (!record) throw new PolicyWorkflowError('no_policy', 'No published rules are in effect for this service today.');
    const cleaned = cleanAnswers(record, answers, evidence || []);
    if (!cleaned.ok) throw new PolicyWorkflowError(cleaned.errors.some((e) => e.code === 'personal_data') ? 'personal_data_rejected' : 'invalid_answers', 'Some answers are not valid.', cleaned.errors);
    const cleanNote = cleanReason(note, { required: false });
    const lang = pickLanguage(language || c0.language);
    const updated = await transact(async (tx) => {
      const c = await tx.getCase(caseId);
      if (!c || c.citizenRef !== actor.ref) throw new PolicyWorkflowError('not_found');
      if (!['awaiting_decision', 'more_information'].includes(c.status)) throw new PolicyWorkflowError('bad_state', 'After a decision, ask for a review (appeal) instead.');
      if (c.evaluations.length >= LIMITS.maxEvaluationsPerCase) throw new PolicyWorkflowError('too_many', 'This request has been corrected too many times. Start a new one.');
      const registry = registryFor([record], { now: () => nowMs, onlyPublished: true });
      const result = registry.evaluateFor(c.service, caseId, cleaned.applicant, nowMs, { messages: messagesFor(lang) });
      const ev = { result, summary: evaluationSummary(result), ...documentChecklist(record.provenance, cleaned.applicant.evidence) };
      const next = {
        ...c,
        status: 'awaiting_decision',
        evaluations: [...c.evaluations, newEvaluationRecord(ev, cleaned.applicant, nowMs, 'correction', cleanNote)],
        updatedAtMs: nowMs,
        expiresAtMs: expiryFor('awaiting_decision', nowMs),
      };
      tx.putCase(next);
      tx.appendAudit({ at: nowMs, type: 'case_corrected', actorId: actor.ref, actorRole: 'citizen', service: c.service, caseId, ruleVersion: record.version });
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      notify(tx, { type: 'correction_submitted', service: c.service, caseId, audienceRole: 'officer', jurisdictionKey: c.state }, nowMs);
      return next;
    });
    return caseView(updated);
  }

  async function appealCase(actor, caseId, { reason } = {}) {
    await loadOwnCase(actor, caseId);
    const why = cleanReason(reason);
    const nowMs = now();
    const updated = await transact(async (tx) => {
      const c = await tx.getCase(caseId);
      if (!c || c.citizenRef !== actor.ref) throw new PolicyWorkflowError('not_found');
      if (c.status !== 'decided' || !c.decision || !['approved', 'denied'].includes(c.decision.decision) || c.appeal) throw new PolicyWorkflowError('bad_state', 'Only a decision that has not been appealed yet can be appealed.');
      const registry = registryFor([], { now: () => nowMs, decisions: [c.coreDecision] });
      const d = engine(registry, () => registry.appeal({ id: actor.ref, role: 'citizen', applicantRef: caseId }, caseId, c.service, why));
      const next = {
        ...c,
        status: 'appealed',
        coreDecision: d,
        appeal: { status: 'open', reason: why, atMs: nowMs },
        updatedAtMs: nowMs,
        expiresAtMs: expiryFor('appealed', nowMs),
      };
      tx.putCase(next);
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      notify(tx, { type: 'appeal_opened', service: c.service, caseId, audienceRole: 'officer', jurisdictionKey: c.state }, nowMs);
      return next;
    });
    return caseView(updated);
  }

  /**
   * The applicant deletes a request. Without a decision everything goes. With a decision,
   * the answers and evaluation details are removed and a minimal record (version,
   * outcome, decision) stays until its retention date.
   */
  async function deleteCase(actor, caseId) {
    await loadOwnCase(actor, caseId);
    const nowMs = now();
    return transact(async (tx) => {
      const c = await tx.getCase(caseId);
      if (!c || c.citizenRef !== actor.ref) throw new PolicyWorkflowError('not_found');
      if (c.status === 'appealed') throw new PolicyWorkflowError('bad_state', 'A request with an open appeal cannot be deleted until the appeal is resolved.');
      if (!c.decision) {
        tx.deleteCase(caseId);
        tx.appendAudit({ at: nowMs, type: 'case_deleted', actorId: actor.ref, actorRole: 'citizen', service: c.service, caseId });
        return { deleted: true, minimised: false };
      }
      const minimal = {
        ...c,
        minimised: true,
        evaluations: c.evaluations.map((e) => ({ evaluationId: e.evaluationId, ruleVersion: e.ruleVersion, outcome: e.outcome, createdAtMs: e.createdAtMs, reason: e.reason })),
        updatedAtMs: nowMs,
      };
      tx.putCase(minimal);
      tx.appendAudit({ at: nowMs, type: 'case_minimised', actorId: actor.ref, actorRole: 'citizen', service: c.service, caseId });
      return { deleted: false, minimised: true, expiresAtMs: minimal.expiresAtMs };
    });
  }

  // ----- officers ----------------------------------------------------------

  async function listCases(actor, { status = 'awaiting_decision' } = {}) {
    requireStaff(actor, ['officer']);
    if (!CASE_STATUSES.includes(status)) throw new PolicyWorkflowError('invalid_input', 'Unknown status.');
    const nowMs = now();
    const query = actor.scope === '*' ? { status, limit: LIMITS.maxListLimit } : { state: actor.scope, status, limit: LIMITS.maxListLimit };
    const rows = (await store.listCases(query)).filter((c) => !expired(c, nowMs) && scopeCoversState(actor.scope, c.state));
    return { status, cases: await Promise.all(rows.map((c) => caseView(c, { forStaff: true, withTree: false }))) };
  }

  async function loadCaseForOfficer(actor, caseId) {
    requireStaff(actor, ['officer']);
    if (typeof caseId !== 'string' || !ID_RE.test(caseId)) throw new PolicyWorkflowError('not_found');
    const c = await store.getCase(caseId);
    if (!c || expired(c, now())) throw new PolicyWorkflowError('not_found');
    if (!scopeCoversState(actor.scope, c.state)) await deny(actor, 'wrong_jurisdiction', { caseId });
    if (c.citizenRef === actor.ref) await deny(actor, 'self_decision', { caseId });
    return c;
  }

  /** An officer records the human decision. The engine output is advice only. */
  async function recordDecision(actor, caseId, { decision, reason } = {}) {
    await loadCaseForOfficer(actor, caseId);
    if (!['approved', 'denied', 'more_information'].includes(decision)) throw new PolicyWorkflowError('invalid_input', 'Choose approved, denied or more information needed.');
    const why = cleanReason(reason);
    const nowMs = now();
    const updated = await transact(async (tx) => {
      const c = await tx.getCase(caseId);
      if (!c) throw new PolicyWorkflowError('not_found');
      if (c.status !== 'awaiting_decision') throw new PolicyWorkflowError('bad_state', 'This request is not waiting for a decision.');
      const latest = c.evaluations[c.evaluations.length - 1];
      const registry = registryFor([], { now: () => nowMs, decisions: c.coreDecision ? [c.coreDecision] : [] });
      const d = engine(registry, () => registry.recordDecision({ id: actor.ref, role: 'officer' }, caseId, c.service, latest.ruleVersion, decision, why));
      const entry = { decision, reason: why, decidedBy: actor.ref, ruleVersion: latest.ruleVersion, adviceOutcome: latest.outcome, evaluationId: latest.evaluationId, atMs: nowMs };
      const status = decision === 'more_information' ? 'more_information' : 'decided';
      const next = {
        ...c,
        status,
        coreDecision: d,
        decision: entry,
        decisionHistory: [...(c.decisionHistory || []), entry],
        updatedAtMs: nowMs,
        expiresAtMs: expiryFor(status, nowMs),
      };
      tx.putCase(next);
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      notify(tx, { type: decision === 'more_information' ? 'more_information_requested' : 'decision_recorded', service: c.service, caseId, audienceRef: c.citizenRef }, nowMs);
      return next;
    });
    return caseView(updated, { forStaff: true });
  }

  async function resolveAppeal(actor, caseId, { outcome, reason } = {}) {
    await loadCaseForOfficer(actor, caseId);
    if (!['upheld', 'overturned'].includes(outcome)) throw new PolicyWorkflowError('invalid_input', 'Choose upheld or overturned.');
    const why = cleanReason(reason);
    const nowMs = now();
    const updated = await transact(async (tx) => {
      const c = await tx.getCase(caseId);
      if (!c || c.status !== 'appealed' || !c.coreDecision) throw new PolicyWorkflowError('bad_state', 'There is no open appeal.');
      const registry = registryFor([], { now: () => nowMs, decisions: [c.coreDecision] });
      const d = engine(registry, () => registry.resolveAppeal({ id: actor.ref, role: 'officer' }, caseId, c.service, outcome, why));
      const next = {
        ...c,
        status: 'appeal_resolved',
        coreDecision: d,
        appeal: { ...c.appeal, status: outcome, resolution: why, resolvedBy: actor.ref, resolvedAtMs: nowMs },
        updatedAtMs: nowMs,
        expiresAtMs: expiryFor('appeal_resolved', nowMs),
      };
      tx.putCase(next);
      for (const e of registryEventsToFields(registry)) tx.appendAudit(e);
      notify(tx, { type: 'appeal_resolved', service: c.service, caseId, audienceRef: c.citizenRef }, nowMs);
      return next;
    });
    return caseView(updated, { forStaff: true });
  }

  // ----- notifications, audit, retention ------------------------------------

  async function listNotifications(actor) {
    requireSignedIn(actor);
    const nowMs = now();
    const own = await store.listNotifications({ audienceRef: actor.ref, limit: 50 });
    let byRole = [];
    if (STAFF_ROLES.includes(actor.role) && actor.scope) {
      byRole = await store.listNotifications(actor.scope === '*' ? { audienceRole: actor.role, limit: 50 } : { audienceRole: actor.role, jurisdictionKey: actor.scope, limit: 50 });
    }
    const seen = new Map();
    for (const n of [...own, ...byRole]) if (!(n.expiresAtMs <= nowMs)) seen.set(n.id, n);
    const list = [...seen.values()].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 50);
    return { notifications: list.map(({ audienceRef, ...rest }) => (void audienceRef, rest)) };
  }

  async function markNotificationRead(actor, id) {
    requireSignedIn(actor);
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new PolicyWorkflowError('not_found');
    return transact(async (tx) => {
      const n = await tx.getNotification(id);
      const visible = n && (n.audienceRef === actor.ref || (n.audienceRole === actor.role && STAFF_ROLES.includes(actor.role) && (actor.scope === '*' || n.jurisdictionKey === actor.scope)));
      if (!visible) throw new PolicyWorkflowError('not_found');
      tx.putNotification({ ...n, read: true });
      return { id, read: true };
    });
  }

  async function auditLog(actor, { limit = 100 } = {}) {
    requireStaff(actor, ['approver']);
    const n = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 500);
    const entries = (await store.listAudit({ limit: n })).map(canonicalAuditEntry);
    const check = verifyAuditLog(entries);
    // The first entry of a window links to one we did not read; check the link inside the window only.
    return { entries, verification: check };
  }

  /** Delete what has passed its retention date. Reads already hide expired records. */
  async function runRetention(actor) {
    if (actor !== 'system') requireStaff(actor, ['approver']);
    const nowMs = now();
    const cases = await store.listExpired({ kind: 'cases', nowMs, limit: 200 });
    const notifications = await store.listExpired({ kind: 'notifications', nowMs, limit: 500 });
    await transact(async (tx) => {
      cases.forEach((c) => tx.deleteCase(c.caseId));
      notifications.forEach((n) => tx.deleteNotification(n.id));
      tx.appendAudit({ at: nowMs, type: 'retention_run', actorId: actor === 'system' ? 'system' : actor.ref, actorRole: actor === 'system' ? 'system' : actor.role, deletedCases: cases.length, deletedNotifications: notifications.length });
    });
    return { deletedCases: cases.length, deletedNotifications: notifications.length, ranAt: new Date(nowMs).toISOString() };
  }

  async function whoami(actor) {
    requireSignedIn(actor);
    return {
      ref: actor.ref,
      role: actor.role,
      scope: actor.scope || '',
      staff: STAFF_ROLES.includes(actor.role),
      storage: { kind: store.kind || 'custom', persistent: Boolean(store.persistent) },
      versions: { engine: ENGINE_VERSION, workflow: WORKFLOW_VERSION },
    };
  }

  return {
    // public
    listPublished,
    getPublishedPolicy,
    check,
    // citizens
    whoami,
    createCase,
    listMyCases,
    getCase,
    correctCase,
    appealCase,
    deleteCase,
    listNotifications,
    markNotificationRead,
    // staff
    listPolicies,
    getVersion,
    importOfficialPackages,
    createDraft,
    updateDraft,
    submitForReview,
    simulateVersion,
    reviewVersion,
    publishVersion,
    withdrawVersion,
    rollbackVersion,
    listCases,
    recordDecision,
    resolveAppeal,
    auditLog,
    runRetention,
  };
}
