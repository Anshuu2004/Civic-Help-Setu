/**
 * Civic case closure quality auditor (#2833).
 *
 * Deterministic, dependency-free check of whether a closure note addresses the
 * original complaint, carries the evidence the closure standard requires and meets
 * the response-time standard. It uses rules plus a small lexical NLP step (tokens,
 * light stemming, category lexicon coverage). No model weights, no network.
 *
 * The result is ADVISORY. A flagged closure goes to a supervisor review queue. This
 * module never reopens or closes a case, and every output says so
 * (`autoActionTaken: false`).
 *
 * Two parts:
 *  - `auditClosure(record, options)`: pure function, record in, findings out.
 *  - `createClosureReviewStore(options)`: in-memory review workflow with role based
 *    access, ward scoping, role separation, appeal, a hash-chained audit trail,
 *    export and retention purge. A real deployment would back it with storage.
 *
 * The standards in CLOSURE_STANDARDS are SYNTHETIC examples that show the schema. A
 * municipality must supply its own standards before use.
 */

export const SCHEMA_VERSION = 'closure-audit/1';
export const RULESET_VERSION = '2026.12.08-synthetic';

export const MAX_NOTE_CHARS = 5000;
export const MAX_COMPLAINT_CHARS = 5000;

export class ClosureAuditError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'ClosureAuditError';
    this.code = code;
  }
}

/**
 * Synthetic closure standards. `lexicon` holds stems that count as addressing the
 * category even when the complaint wording differs. `evidence` lists evidence types
 * required for a `resolved` closure. Only the type name is stored, never the file.
 */
export const CLOSURE_STANDARDS = Object.freeze({
  road_damage: {
    slaHours: 168,
    evidence: ['photo_after'],
    lexicon: ['pothol', 'road', 'patch', 'resurfac', 'repair', 'asphalt', 'tarr', 'crater'],
  },
  streetlight: {
    slaHours: 72,
    evidence: ['photo_after', 'lamp_id'],
    lexicon: ['light', 'lamp', 'bulb', 'pole', 'wiring', 'fuse', 'electric'],
  },
  garbage: {
    slaHours: 48,
    evidence: ['photo_after'],
    lexicon: ['garbag', 'waste', 'trash', 'bin', 'clean', 'collect', 'dump', 'sweep'],
  },
  water_supply: {
    slaHours: 96,
    evidence: ['work_order'],
    lexicon: ['water', 'pipe', 'leak', 'valve', 'suppl', 'pressure', 'tank'],
  },
  generic: { slaHours: 240, evidence: [], lexicon: [] },
});

const RESOLVED_ACTION_STEMS = [
  'repair', 'fix', 'replac', 'clear', 'clean', 'restor', 'resolv', 'patch', 'instal', 'remov',
  'complet', 'unblock', 'reconnect', 'collect', 'sweep', 'resurfac', 'rectif', 'tighten', 'upgrad',
];
const STOPWORDS = new Set((
  'a an the and or of to in on at for from by with is are was were be been it this that these those '
  + 'as but not no yes we you i they he she there here has have had do does did please kindly sir madam '
  + 'near road street area ward complaint issue case regarding about also very so'
).split(' '));

const BOILERPLATE = new Set([
  'closed', 'done', 'ok', 'okay', 'resolved', 'issue resolved', 'problem resolved', 'case closed',
  'completed', 'no issue', 'nil', 'na', 'n/a', 'fixed', 'resolved ok', 'action taken',
]);

const CLOSURE_TYPES = new Set(['resolved', 'rejected', 'duplicate', 'referred']);

/* ------------------------------------------------------------------- text */

export function stem(word) {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

export function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

const PII_PATTERNS = [
  { kind: 'email', re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  { kind: 'phone', re: /(?:\+?\d{1,3}[\s-]?)?\b\d{5}[\s-]?\d{5}\b/g },
  { kind: 'id_number', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g },
];

/** Returns { text, kinds } with personal identifiers replaced by [redacted:<kind>]. */
export function redactPersonalData(text) {
  let out = String(text ?? '');
  const kinds = new Set();
  for (const { kind, re } of PII_PATTERNS) {
    out = out.replace(re, () => {
      kinds.add(kind);
      return `[redacted:${kind}]`;
    });
  }
  return { text: out, kinds: [...kinds].sort() };
}

const hoursBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 3600000;

/* ------------------------------------------------------------------ audit */

function validateRecord(record) {
  if (!record || typeof record !== 'object') throw new ClosureAuditError('A closure record is required.');
  const need = ['caseId', 'complaintText', 'closureNote', 'openedAt', 'closedAt'];
  for (const k of need) {
    if (typeof record[k] !== 'string' || record[k].trim() === '') {
      throw new ClosureAuditError(`Field "${k}" must be a non-empty string.`);
    }
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(record.caseId)) throw new ClosureAuditError('caseId has an invalid format.');
  if (Number.isNaN(Date.parse(record.openedAt)) || Number.isNaN(Date.parse(record.closedAt))) {
    throw new ClosureAuditError('openedAt and closedAt must be ISO date strings.');
  }
  if (Date.parse(record.closedAt) < Date.parse(record.openedAt)) {
    throw new ClosureAuditError('closedAt is before openedAt.');
  }
  if (record.evidence !== undefined && !Array.isArray(record.evidence)) {
    throw new ClosureAuditError('evidence must be an array of { type } objects.');
  }
}

function finding(code, severity, message, extra = {}) {
  return { code, severity, message, ...extra };
}

const PENALTY = {
  complaint_not_addressed: 40,
  complaint_weakly_addressed: 20,
  no_action_stated: 20,
  missing_evidence: 15,
  late_closure: 10,
  citizen_not_notified: 10,
  note_too_short: 15,
  generic_note: 25,
  echoes_complaint: 25,
  missing_reason: 20,
  missing_reference: 20,
  missing_referral_target: 20,
  personal_data_in_note: 10,
};

/**
 * Audits one closure. Pure and deterministic: the same record always gives the same
 * result. Throws ClosureAuditError for malformed input; callers that must not fail
 * should use `safeAuditClosure`.
 */
export function auditClosure(record, options = {}) {
  validateRecord(record);
  const standards = options.standards ?? CLOSURE_STANDARDS;
  const closureType = record.closureType ?? 'resolved';
  if (!CLOSURE_TYPES.has(closureType)) throw new ClosureAuditError('Unknown closureType.');

  const findings = [];
  const truncated = record.closureNote.length > MAX_NOTE_CHARS || record.complaintText.length > MAX_COMPLAINT_CHARS;
  const note = record.closureNote.slice(0, MAX_NOTE_CHARS);
  const complaint = record.complaintText.slice(0, MAX_COMPLAINT_CHARS);

  let standard = standards[record.category];
  let usedFallbackStandard = false;
  if (!standard) {
    standard = standards.generic ?? CLOSURE_STANDARDS.generic;
    usedFallbackStandard = true;
  }

  const noteTokens = tokenize(note);
  const complaintTokens = tokenize(complaint);
  const noteSet = new Set(noteTokens);
  const complaintSet = new Set(complaintTokens);
  const lexicon = standard.lexicon ?? [];

  // Coverage: share of complaint terms found in the note, plus lexicon credit.
  const matched = [...complaintSet].filter((t) => noteSet.has(t));
  const lexiconHit = lexicon.some((s) => noteTokens.some((t) => t.startsWith(s)));
  const complaintInLexicon = lexicon.some((s) => complaintTokens.some((t) => t.startsWith(s)));
  const base = complaintSet.size === 0 ? 0 : matched.length / complaintSet.size;
  const coverage = Math.min(1, base + (lexiconHit && complaintInLexicon ? 0.2 : 0));
  const jaccard = complaintSet.size + noteSet.size === 0
    ? 0
    : matched.length / (complaintSet.size + noteSet.size - matched.length);

  const normalizedNote = note.toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const generic = BOILERPLATE.has(normalizedNote);
  const hasActionVerb = noteTokens.some((t) => RESOLVED_ACTION_STEMS.some((s) => t.startsWith(s)));

  if (generic) {
    findings.push(finding('generic_note', 'high', 'The closure note is a generic phrase and says nothing about what was done.'));
  } else if (noteSet.size < 4) {
    findings.push(finding('note_too_short', 'medium', 'The closure note is too short to show what was done.'));
  }

  if (!generic) {
    // A note that mostly repeats the complaint without any action is not a resolution.
    if (complaintSet.size >= 4 && jaccard >= 0.8 && !hasActionVerb) {
      findings.push(finding('echoes_complaint', 'high', 'The closure note repeats the complaint wording and states no action.'));
    } else if (closureType === 'resolved') {
      if (coverage < 0.12) {
        findings.push(finding('complaint_not_addressed', 'high', 'The note does not mention the subject of the complaint.', { coverage: round2(coverage) }));
      } else if (coverage < 0.25) {
        findings.push(finding('complaint_weakly_addressed', 'medium', 'The note only weakly matches the subject of the complaint.', { coverage: round2(coverage) }));
      }
      if (!hasActionVerb) {
        findings.push(finding('no_action_stated', 'high', 'The note does not state what action was taken.'));
      }
    }
  }

  if (closureType === 'resolved') {
    const have = new Set((record.evidence ?? []).map((e) => String(e?.type ?? '')));
    const missing = (standard.evidence ?? []).filter((t) => !have.has(t));
    for (const type of missing) {
      findings.push(finding('missing_evidence', 'high', `Required evidence "${type}" is not attached.`, { evidenceType: type }));
    }
  } else if (closureType === 'rejected' && noteSet.size < 6) {
    findings.push(finding('missing_reason', 'high', 'A rejected complaint needs a stated reason.'));
  } else if (closureType === 'duplicate' && !record.referenceCaseId) {
    findings.push(finding('missing_reference', 'high', 'A duplicate closure must reference the original case.'));
  } else if (closureType === 'referred' && !record.referredTo) {
    findings.push(finding('missing_referral_target', 'high', 'A referral must name the receiving department.'));
  }

  const hours = hoursBetween(record.openedAt, record.closedAt);
  if (standard.slaHours && hours > standard.slaHours) {
    findings.push(finding('late_closure', 'low', `Closed after ${Math.round(hours)} h; the standard is ${standard.slaHours} h.`, { hours: Math.round(hours), slaHours: standard.slaHours }));
  }
  if (record.citizenNotified === false) {
    findings.push(finding('citizen_not_notified', 'medium', 'The complainant was not informed of the closure.'));
  }

  const pii = redactPersonalData(note);
  if (pii.kinds.length > 0) {
    findings.push(finding('personal_data_in_note', 'medium', 'The note contains personal identifiers; they are redacted in this output.', { kinds: pii.kinds }));
  }

  let score = 100;
  const counted = new Set();
  for (const f of findings) {
    const key = f.code === 'missing_evidence' ? `${f.code}:${f.evidenceType}` : f.code;
    if (counted.has(key)) continue;
    counted.add(key);
    score -= PENALTY[f.code] ?? 0;
  }
  score = Math.max(0, score);

  const threshold = options.reviewThreshold ?? 70;
  const needsReview = score < threshold || findings.some((f) => f.severity === 'high');
  const borderline = !needsReview && (coverage < 0.35 || usedFallbackStandard || truncated || findings.length > 0);
  const confidence = usedFallbackStandard || truncated ? 'low' : borderline ? 'medium' : 'high';

  return {
    schemaVersion: SCHEMA_VERSION,
    rulesetVersion: RULESET_VERSION,
    caseId: record.caseId,
    ward: record.ward ?? null,
    closedBy: record.closedBy ?? null,
    category: record.category ?? null,
    closureType,
    verdict: needsReview ? 'needs_supervisor_review' : 'no_issue_found',
    score,
    confidence,
    findings,
    signals: {
      coverage: round2(coverage),
      tokenOverlap: round2(jaccard),
      actionStated: hasActionVerb,
      closureHours: Math.round(hours),
      usedFallbackStandard,
      truncated,
    },
    explanation: explain(needsReview, findings, confidence),
    noteExcerpt: pii.text.slice(0, 160),
    advisory: true,
    autoActionTaken: false,
    limitations: 'Lexical rules only. It cannot verify that work was physically done, judge photo content or read other languages.',
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

function explain(needsReview, findings, confidence) {
  if (!needsReview && findings.length === 0) {
    return 'No problems were found by the automatic checks. This is not proof that the work was done.';
  }
  const list = findings.map((f) => f.message).join(' ');
  const head = needsReview
    ? 'This closure is suggested for supervisor review. No case has been changed.'
    : 'No review is suggested, but there are minor notes.';
  const tail = confidence === 'low' ? ' Confidence is low because a generic standard or truncated text was used.' : '';
  return `${head} ${list}${tail}`.trim();
}

/** Never throws: malformed input becomes an `unable_to_assess` item for a person to check. */
export function safeAuditClosure(record, options = {}) {
  try {
    return auditClosure(record, options);
  } catch (err) {
    return {
      schemaVersion: SCHEMA_VERSION,
      rulesetVersion: RULESET_VERSION,
      caseId: typeof record?.caseId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(record.caseId) ? record.caseId : null,
      ward: record?.ward ?? null,
      closedBy: record?.closedBy ?? null,
      verdict: 'unable_to_assess',
      score: null,
      confidence: 'none',
      findings: [finding('input_invalid', 'high', 'The record could not be checked automatically.')],
      explanation: 'The record was not machine readable. A person should check it. No case has been changed.',
      errorCode: err instanceof ClosureAuditError ? err.code : 'unexpected',
      advisory: true,
      autoActionTaken: false,
    };
  }
}

/**
 * Evaluation helper: compares verdicts with human labels ('review' or 'ok') and
 * returns precision, recall and F1 for the review class. Fixtures must be labelled
 * synthetic by the caller.
 */
export function evaluateAuditor(labelled, options = {}) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const { record, label } of labelled) {
    const predicted = safeAuditClosure(record, options).verdict !== 'no_issue_found';
    const actual = label === 'review';
    if (predicted && actual) tp += 1;
    else if (predicted && !actual) fp += 1;
    else if (!predicted && actual) fn += 1;
    else tn += 1;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { tp, fp, fn, tn, precision: round2(precision), recall: round2(recall), f1: round2(f1), total: labelled.length };
}

/* ------------------------------------------------------------- audit chain */

function hash32(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}

/** Tamper-evident (not cryptographic) digest used to chain audit events. */
export function chainDigest(text) {
  return hash32(text, 0x811c9dc5).toString(16).padStart(8, '0') + hash32(text, 0x9747b28c).toString(16).padStart(8, '0');
}

/* ------------------------------------------------------------------ roles */

export const ROLE_PERMISSIONS = Object.freeze({
  system: ['ingest'],
  agent: ['view_own', 'appeal'],
  supervisor: ['view_ward', 'decide', 'assign'],
  admin: ['view_all', 'resolve_appeal', 'export', 'purge'],
  citizen: ['view_own_case', 'appeal'],
});

const can = (actor, perm) => Boolean(actor && ROLE_PERMISSIONS[actor.role]?.includes(perm));

/**
 * In-memory review workflow. Every method takes an `actor` { id, role, wards? }.
 * Statuses: open -> decided -> (appealed -> appeal_resolved). Nothing here changes a
 * case; decisions are recorded for the case system to act on through a person.
 */
export function createClosureReviewStore(options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const retentionDays = options.retentionDays ?? 365;
  const items = new Map();
  const events = [];
  let seq = 0;

  function log(type, actor, itemId, detail = {}) {
    const prev = events.length ? events[events.length - 1].digest : 'genesis';
    const body = { seq: (seq += 1), at: now(), type, actorId: actor?.id ?? 'system', actorRole: actor?.role ?? 'system', itemId, detail };
    events.push({ ...body, prev, digest: chainDigest(prev + JSON.stringify(body)) });
  }
  const deny = (actor, action, itemId) => {
    log('access_denied', actor, itemId, { action });
    throw new ClosureAuditError('Not permitted.', 'forbidden');
  };
  const getItem = (id) => {
    const it = items.get(id);
    if (!it) throw new ClosureAuditError('Review item not found.', 'not_found');
    return it;
  };
  const inScope = (actor, item) => actor.role === 'admin' || (Array.isArray(actor.wards) && actor.wards.includes(item.ward));

  function view(item) {
    return JSON.parse(JSON.stringify(item));
  }

  return {
    /** Stores an audit result as a review item when it asks for review. */
    ingest(actor, result) {
      if (!can(actor, 'ingest')) deny(actor, 'ingest', result?.caseId ?? null);
      if (!result || result.advisory !== true) throw new ClosureAuditError('Only advisory audit results can be ingested.');
      if (result.verdict === 'no_issue_found') {
        log('audit_passed', actor, result.caseId, { score: result.score, rulesetVersion: result.rulesetVersion });
        return null;
      }
      const id = `rv-${String(items.size + 1).padStart(5, '0')}`;
      const item = {
        id,
        caseId: result.caseId,
        ward: result.ward,
        closedBy: result.closedBy,
        verdict: result.verdict,
        score: result.score,
        confidence: result.confidence,
        findingCodes: result.findings.map((f) => f.code),
        explanation: result.explanation,
        rulesetVersion: result.rulesetVersion,
        status: 'open',
        createdAt: now(),
        decision: null,
        appeal: null,
        autoActionTaken: false,
      };
      items.set(id, item);
      log('flag_created', actor, id, { caseId: item.caseId, rulesetVersion: item.rulesetVersion, findingCodes: item.findingCodes });
      return view(item);
    },

    list(actor, filter = {}) {
      const all = can(actor, 'view_all');
      const ward = can(actor, 'view_ward');
      const own = can(actor, 'view_own');
      if (!all && !ward && !own) deny(actor, 'list', null);
      const out = [...items.values()].filter((it) => {
        if (filter.status && it.status !== filter.status) return false;
        if (all) return true;
        if (ward) return inScope(actor, it);
        return it.closedBy === actor.id;
      });
      log('list_viewed', actor, null, { count: out.length });
      return out.map(view);
    },

    decide(actor, itemId, decision, rationale) {
      if (!can(actor, 'decide')) deny(actor, 'decide', itemId);
      const item = getItem(itemId);
      if (!inScope(actor, item)) deny(actor, 'decide_out_of_ward', itemId);
      if (item.closedBy && item.closedBy === actor.id) deny(actor, 'decide_own_closure', itemId);
      if (item.status !== 'open') throw new ClosureAuditError('Item is not open.', 'bad_state');
      if (!['confirm_incomplete', 'dismiss_flag', 'recommend_reopen'].includes(decision)) throw new ClosureAuditError('Unknown decision.');
      if (typeof rationale !== 'string' || rationale.trim().length < 10) throw new ClosureAuditError('A rationale of at least 10 characters is required.');
      item.decision = { decision, by: actor.id, at: now(), rationale: redactPersonalData(rationale).text.slice(0, 1000) };
      item.status = 'decided';
      log('decision_recorded', actor, itemId, { decision });
      return view(item);
    },

    /** The closing agent, or the complainant, can contest a decision or flag. */
    appeal(actor, itemId, reason) {
      if (!can(actor, 'appeal')) deny(actor, 'appeal', itemId);
      const item = getItem(itemId);
      if (actor.role === 'agent' && item.closedBy !== actor.id) deny(actor, 'appeal_not_owner', itemId);
      if (actor.role === 'citizen' && !(Array.isArray(actor.caseIds) && actor.caseIds.includes(item.caseId))) deny(actor, 'appeal_not_owner', itemId);
      if (item.status !== 'decided' || item.decision.decision === 'dismiss_flag') {
        throw new ClosureAuditError('Only a confirmed or reopen-recommended decision can be appealed.', 'bad_state');
      }
      if (typeof reason !== 'string' || reason.trim().length < 10) throw new ClosureAuditError('A reason of at least 10 characters is required.');
      item.appeal = { by: actor.id, at: now(), reason: redactPersonalData(reason).text.slice(0, 1000), outcome: null };
      item.status = 'appealed';
      log('appeal_filed', actor, itemId, {});
      return view(item);
    },

    resolveAppeal(actor, itemId, outcome, rationale) {
      if (!can(actor, 'resolve_appeal')) deny(actor, 'resolve_appeal', itemId);
      const item = getItem(itemId);
      if (item.status !== 'appealed') throw new ClosureAuditError('No appeal is pending.', 'bad_state');
      if (actor.id === item.decision.by) deny(actor, 'resolve_own_decision', itemId);
      if (!['uphold', 'overturn'].includes(outcome)) throw new ClosureAuditError('Outcome must be uphold or overturn.');
      if (typeof rationale !== 'string' || rationale.trim().length < 10) throw new ClosureAuditError('A rationale of at least 10 characters is required.');
      item.appeal.outcome = outcome;
      item.appeal.resolvedBy = actor.id;
      item.appeal.resolvedAt = now();
      item.appeal.rationale = redactPersonalData(rationale).text.slice(0, 1000);
      item.status = 'appeal_resolved';
      log('appeal_resolved', actor, itemId, { outcome });
      return view(item);
    },

    /** Audit history without free text; only ids, event types and codes. */
    exportAudit(actor) {
      if (!can(actor, 'export')) deny(actor, 'export', null);
      log('audit_exported', actor, null, { count: events.length });
      return events.map((e) => JSON.parse(JSON.stringify(e)));
    },

    verifyChain() {
      let prev = 'genesis';
      for (const e of events) {
        const { prev: p, digest, ...body } = e;
        if (p !== prev || chainDigest(prev + JSON.stringify(body)) !== digest) return { ok: false, brokenAt: e.seq };
        prev = digest;
      }
      return { ok: true, length: events.length };
    },

    /** Removes resolved items older than the retention window. The audit chain keeps a count only. */
    purgeExpired(actor) {
      if (!can(actor, 'purge')) deny(actor, 'purge', null);
      const cutoff = Date.parse(now()) - retentionDays * 86400000;
      let removed = 0;
      for (const [id, it] of items) {
        const done = ['appeal_resolved', 'decided'].includes(it.status);
        if (done && Date.parse(it.createdAt) < cutoff) {
          items.delete(id);
          removed += 1;
        }
      }
      log('retention_purge', actor, null, { removed, retentionDays });
      return { removed };
    },

    size: () => items.size,
  };
}
