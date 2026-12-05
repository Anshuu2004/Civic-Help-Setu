/**
 * Scheme-comparison tool that keeps scholarships, fee waivers, fellowships and loan subsidies apart (#2334).
 *
 * A pure, dependency-free service. It holds no scheme facts of its own: records are supplied as data, each carrying its source URL,
 * publication date and last-verified date. The service decides how a record may be presented. Anything without a source, with an
 * unreviewed or stale record, or whose source is not on an official domain is never shown as current, and a missing fact is shown as
 * "not stated in a verified source" rather than guessed.
 *
 * A scheme is only ever called a cash scholarship when its record says so explicitly (instrumentType "scholarship", cashPayment
 * "yes") and quotes the official rule that says it. Fee reimbursement, fee waiver, stipend, fellowship and loan-interest support
 * are separate instrument types and are never merged.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time (Asia/Kolkata, UTC+05:30). A deadline day is valid until 23:59:59.999
 * IST of that day. Nothing here collects Aadhaar, bank details, OTPs, passwords, caste, religion, disability details or documents.
 */

export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A scheme rule record verified longer ago than this (days) is stale. */
export const MAX_RULE_AGE_DAYS = 90;
/** A cycle/deadline record verified longer ago than this (days) is stale. */
export const MAX_CYCLE_AGE_DAYS = 30;
export const NOT_STATED = 'Not stated in a verified source';

export const INSTRUMENT_TYPES = Object.freeze({
  scholarship: 'Scholarship',
  fee_reimbursement: 'Fee reimbursement',
  fee_waiver: 'Fee waiver or concession',
  stipend: 'Stipend or maintenance allowance',
  fellowship: 'Fellowship',
  loan_interest_subsidy: 'Education-loan interest subsidy',
  loan_guarantee: 'Education-loan guarantee',
  other_assistance: 'Other assistance',
});

export const CASH_VALUES = Object.freeze(['yes', 'no', 'not_stated']);

/** Timeline states a cycle can be in. */
export const CYCLE_STATES = Object.freeze([
  'not_announced',
  'open',
  'defect_pending',
  'institute_verification_pending',
  'selected',
  'sanctioned',
  'payment_pending',
  'closed',
  'grievance',
]);

export const STATUS = Object.freeze({
  CURRENT: 'current',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  UNOFFICIAL_SOURCE: 'unofficial_source',
  INVALID: 'invalid',
});

export const OFFICIAL_DOMAINS = Object.freeze(['gov.in', 'nic.in', 'ac.in', 'edu.in']);

// ---------------------------------------------------------------- dates

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses a strict calendar day. Returns null for anything that is not a real date. */
export function parseDay(value) {
  if (typeof value !== 'string') return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return value;
}

const startOfDay = (day) => new Date(`${day}T00:00:00.000${IST_OFFSET}`).getTime();

/** The calendar day in India for a moment in time. */
export function istDay(now) {
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(t)) throw new TypeError('A valid date is required');
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayDiff = (fromDay, toDay) => Math.round((startOfDay(toDay) - startOfDay(fromDay)) / DAY_MS);

// ---------------------------------------------------------------- links and sensitive data

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** True only for an https link whose host is, or is a subdomain of, an official domain. */
export function isOfficialUrl(url, domains = OFFICIAL_DOMAINS) {
  const host = hostOf(url);
  return Boolean(host) && domains.some((d) => host === d || host.endsWith(`.${d}`));
}

const SENSITIVE_PATTERNS = Object.freeze([
  { code: 'aadhaar_like', re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { code: 'phone_like', re: /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/ },
  { code: 'email', re: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { code: 'otp_or_password', re: /\b(otp|password|passcode|pin)\b\s*[:=]?\s*\S+/i },
  { code: 'account_number_like', re: /\b\d{9,18}\b/ },
  { code: 'ifsc_like', re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/ },
  { code: 'caste_religion_disability', re: /\b(caste|religion|disability|diagnosis)\b\s*[:=]/i },
]);

/** Returns the codes of sensitive-identifier patterns found in a piece of text. */
export function findSensitiveIdentifiers(text) {
  if (typeof text !== 'string') return [];
  return SENSITIVE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.code);
}

// ---------------------------------------------------------------- instrument classification

/**
 * Whether a record may be described as a cash scholarship. This needs all of: instrumentType "scholarship", cashPayment "yes" and a
 * quoted official rule with its URL. A record's name or a benefit field alone is never enough.
 */
export function canCallCashScholarship(scheme) {
  return (
    scheme?.instrumentType === 'scholarship' &&
    scheme?.cashPayment === 'yes' &&
    Boolean(scheme?.instrumentBasis?.quote && String(scheme.instrumentBasis.quote).trim()) &&
    isOfficialUrl(scheme?.instrumentBasis?.sourceUrl)
  );
}

/** Plain label for how a scheme may be described. Never says "cash scholarship" unless canCallCashScholarship is true. */
export function instrumentLabel(scheme) {
  const base = INSTRUMENT_TYPES[scheme?.instrumentType];
  if (!base) return 'Type not stated in a verified source';
  if (scheme.instrumentType === 'scholarship') {
    return canCallCashScholarship(scheme) ? 'Scholarship (cash payment stated in the official rule)' : 'Scholarship (payment form not confirmed in an official rule)';
  }
  return base;
}

const BENEFIT_KEY_RULES = Object.freeze([
  { re: /^reimbursementOf.*Fees?$/i, type: 'fee_reimbursement' },
  { re: /(tuitionFeeConcession|hostelFeeWaiver|feeWaiver)/i, type: 'fee_waiver' },
  { re: /^courseFeeAllowance/i, type: 'fee_reimbursement' },
  { re: /^maintenanceAllowance/i, type: 'stipend' },
  { re: /^scholarshipPerAnnum/i, type: 'scholarship' },
  { re: /^(mentorshipGrant|studyTourAllowance|thesisTypingAllowance)/i, type: 'other_assistance' },
]);

/**
 * Reads the benefit fields of a record from src/data/scholarshipDirectoryData.js and lists the instrument types they suggest. This
 * is a hint for an editor, not a verified classification: the directory does not quote the official rule, so cash payment is never
 * confirmed here, and a scheme whose name says "Scholarship" but whose benefits are fees or allowances is flagged.
 */
export function classifyDirectoryRecord(record) {
  const keys = Object.keys(record?.benefits || {});
  const types = [...new Set(keys.map((k) => BENEFIT_KEY_RULES.find((r) => r.re.test(k))?.type).filter(Boolean))];
  const unmapped = keys.filter((k) => !BENEFIT_KEY_RULES.some((r) => r.re.test(k)));
  const nameSaysScholarship = /scholarship/i.test(record?.name || '');
  const flags = [];
  if (nameSaysScholarship && !types.includes('scholarship')) flags.push('name_says_scholarship_but_benefits_are_not');
  if (types.length > 1) flags.push('mixed_instruments');
  if (unmapped.length) flags.push('unmapped_benefit_fields');
  return { id: record?.id, suggestedTypes: types, flags, unmapped, cashConfirmed: false, basis: 'repo_directory_unconfirmed' };
}

// ---------------------------------------------------------------- scheme evaluation

/**
 * Decides how one scheme record may be shown on `now`. Order: invalid (missing source, owner or dates, bad order), unofficial
 * source, unreviewed, stale, current. Only "current" is shown as a current fact.
 */
export function evaluateScheme(scheme, now, options = {}) {
  const maxAge = options.maxRuleAgeDays ?? MAX_RULE_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const result = (status) => ({ id: scheme?.id, status, reasons, showAsCurrent: status === STATUS.CURRENT });

  if (!scheme || !scheme.id) reasons.push('missing_id');
  if (!scheme?.name) reasons.push('missing_name');
  if (!scheme?.sourceUrl) reasons.push('missing_source');
  else if (!hostOf(scheme.sourceUrl)) reasons.push('source_not_https');
  if (!scheme?.administeringBody) reasons.push('missing_administering_body');
  if (!INSTRUMENT_TYPES[scheme?.instrumentType]) reasons.push('missing_or_unknown_instrument_type');
  if (!CASH_VALUES.includes(scheme?.cashPayment)) reasons.push('missing_or_invalid_cash_payment');
  const verified = parseDay(scheme?.lastVerifiedOn);
  const published = scheme?.publishedOn == null ? null : parseDay(scheme.publishedOn);
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  if (scheme?.publishedOn != null && !published) reasons.push('invalid_published_date');
  if (verified && verified > today) reasons.push('verified_in_future');
  if (published && published > today) reasons.push('published_in_future');
  if (published && verified && verified < published) reasons.push('verified_before_published');
  if (scheme?.instrumentType === 'scholarship' && scheme.cashPayment === 'yes' && !canCallCashScholarship(scheme)) {
    reasons.push('cash_scholarship_claim_without_official_rule');
  }
  if (reasons.length) return result(STATUS.INVALID);

  if (!isOfficialUrl(scheme.sourceUrl, options.officialDomains)) {
    reasons.push('source_not_on_official_domain');
    return result(STATUS.UNOFFICIAL_SOURCE);
  }
  if (scheme.reviewStatus !== 'approved') {
    reasons.push('not_reviewed');
    return result(STATUS.UNVERIFIED);
  }
  if (dayDiff(verified, today) > maxAge) {
    reasons.push('verification_too_old');
    return result(STATUS.STALE);
  }
  if (!published) reasons.push('publication_date_not_stated');
  return result(STATUS.CURRENT);
}

// ---------------------------------------------------------------- cycles and deadlines

/**
 * Evaluates one application cycle. A deadline is only shown when the cycle has an official notice URL, a notice publication date and
 * a recent last-verified date. The deadline day is valid until the end of that day in India. Extensions are never assumed: an
 * extension is shown only when `extensionAnnounced` is true and carries its own notice URL and date.
 */
export function evaluateCycle(cycle, now, options = {}) {
  const maxAge = options.maxCycleAgeDays ?? MAX_CYCLE_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const base = { academicYear: cycle?.academicYear ?? null, state: cycle?.state ?? null, deadline: null, daysLeft: null, deadlineShown: false, extension: null, reasons };
  if (!cycle?.academicYear) reasons.push('missing_academic_year');
  if (!CYCLE_STATES.includes(cycle?.state)) reasons.push('unknown_state');
  if (reasons.length) return { ...base, status: STATUS.INVALID };

  if (cycle.state === 'not_announced') {
    reasons.push('not_announced');
    return { ...base, status: STATUS.CURRENT, display: 'Not announced' };
  }
  const noticeOk = isOfficialUrl(cycle.noticeUrl, options.officialDomains) && parseDay(cycle.noticePublishedOn) && parseDay(cycle.lastVerifiedOn);
  if (!noticeOk) {
    reasons.push('missing_official_notice_or_dates');
    return { ...base, status: STATUS.UNVERIFIED, display: NOT_STATED };
  }
  if (parseDay(cycle.noticePublishedOn) > today || parseDay(cycle.lastVerifiedOn) > today) {
    reasons.push('date_in_future');
    return { ...base, status: STATUS.INVALID, display: NOT_STATED };
  }
  if (cycle.reviewStatus !== 'approved') {
    reasons.push('not_reviewed');
    return { ...base, status: STATUS.UNVERIFIED, display: NOT_STATED };
  }
  if (dayDiff(cycle.lastVerifiedOn, today) > maxAge) {
    reasons.push('verification_too_old');
    return { ...base, status: STATUS.STALE, display: NOT_STATED };
  }

  let deadline = cycle.deadline == null ? null : parseDay(cycle.deadline);
  if (cycle.deadline != null && !deadline) reasons.push('invalid_deadline');
  let extension = null;
  if (cycle.extensionAnnounced === true) {
    const ok = isOfficialUrl(cycle.extensionNoticeUrl, options.officialDomains) && parseDay(cycle.extensionNoticeOn) && parseDay(cycle.extendedDeadline);
    if (ok) {
      extension = { deadline: cycle.extendedDeadline, noticeUrl: cycle.extensionNoticeUrl, noticeOn: cycle.extensionNoticeOn };
      if (!deadline || cycle.extendedDeadline > deadline) deadline = cycle.extendedDeadline;
    } else reasons.push('extension_without_official_notice');
  }
  if (!deadline) {
    reasons.push('deadline_not_stated');
    return { ...base, status: STATUS.CURRENT, state: cycle.state, display: 'Deadline not stated in the official notice', extension };
  }
  const daysLeft = dayDiff(today, deadline);
  // An open or defect-pending cycle past its deadline day is closed. The deadline day itself is still open.
  const open = cycle.state === 'open' || cycle.state === 'defect_pending';
  const effective = open && daysLeft < 0 ? 'closed' : cycle.state;
  if (effective !== cycle.state) reasons.push('deadline_passed');
  return { ...base, status: STATUS.CURRENT, state: effective, deadline, daysLeft, deadlineShown: true, extension, display: `${deadline} (${TIMEZONE}), ${daysLeft >= 0 ? `${daysLeft} day(s) left` : 'passed'}` };
}

/**
 * Chooses the cycle to show: the requested academic year if given, otherwise the latest year recorded. A returning student's
 * renewal and a first-time applicant's fresh application are different tracks, so `track` ("fresh" or "renewal") selects among
 * cycles that name one; a cycle with no track applies to both.
 */
export function pickCycle(scheme, { academicYear, track } = {}) {
  const cycles = (scheme?.cycles || []).filter((c) => (!track || !c.track || c.track === track) && (!academicYear || c.academicYear === academicYear));
  return [...cycles].sort((a, b) => String(b.academicYear).localeCompare(String(a.academicYear)))[0] || null;
}

// ---------------------------------------------------------------- comparison

const field = (v) => (v == null || (typeof v === 'string' && !v.trim()) ? NOT_STATED : v);

/**
 * Builds the side-by-side comparison. Every row keeps its instrument type separate. Unreviewed, stale, unofficial or invalid
 * schemes are listed under `withheld` with reasons and are never given a current deadline. Optional filters: instrumentType,
 * academicYear, track.
 */
export function compareSchemes(schemes, now, filters = {}, options = {}) {
  const out = { asOf: istDay(now), timezone: TIMEZONE, rows: [], withheld: [], byInstrument: {} };
  const seen = new Set();
  for (const scheme of schemes) {
    if (filters.instrumentType && scheme?.instrumentType !== filters.instrumentType) continue;
    const ev = evaluateScheme(scheme, now, options);
    if (scheme?.id) {
      if (seen.has(scheme.id)) {
        out.withheld.push({ id: scheme.id, name: scheme.name ?? null, status: STATUS.INVALID, reasons: ['duplicate_id'] });
        continue;
      }
      seen.add(scheme.id);
    }
    if (!ev.showAsCurrent) {
      out.withheld.push({ id: ev.id ?? null, name: scheme?.name ?? null, status: ev.status, reasons: ev.reasons, sourceUrl: scheme?.sourceUrl ?? null });
      continue;
    }
    const cycleRaw = pickCycle(scheme, filters);
    const cycle = cycleRaw ? evaluateCycle(cycleRaw, now, options) : { status: STATUS.UNVERIFIED, display: NOT_STATED, reasons: ['no_cycle_recorded'], state: null, deadlineShown: false };
    const row = {
      id: scheme.id,
      name: scheme.name,
      instrumentType: scheme.instrumentType,
      instrumentLabel: instrumentLabel(scheme),
      cashScholarship: canCallCashScholarship(scheme),
      administeringBody: scheme.administeringBody,
      benefit: field(scheme.benefitSummary),
      eligibility: field(scheme.eligibilitySummary),
      renewal: field(scheme.renewalSummary),
      cycle: { status: cycle.status, state: cycle.state, deadline: cycle.deadlineShown ? cycle.deadline : null, display: cycle.display ?? NOT_STATED, reasons: cycle.reasons },
      sourceUrl: scheme.sourceUrl,
      publishedOn: scheme.publishedOn ?? 'Not stated by the source',
      lastVerifiedOn: scheme.lastVerifiedOn,
      portalUnavailableFallback: PORTAL_FALLBACK,
    };
    out.rows.push(row);
    (out.byInstrument[row.instrumentType] ||= []).push(row.id);
  }
  out.rows.sort((a, b) => a.instrumentType.localeCompare(b.instrumentType) || a.id.localeCompare(b.id));
  return out;
}

/** What to do when an official portal is down. It names no phone number or address: those come only from a verified source. */
export const PORTAL_FALLBACK = Object.freeze([
  'Do not use a look-alike site, an agent or a link received by message; type the official address from the source link yourself.',
  'Keep your own notes of the date and the error shown, and try again later; do not rely on a deadline being extended unless the official notice says so.',
  'Use only the helpdesk or grievance route printed on the official portal or notice. Never share an OTP, password, Aadhaar or bank details with anyone who contacts you.',
]);

/** Guided flow. Only these answers are accepted; any other key, or text that looks sensitive, is refused. */
export const GUIDED_KEYS = Object.freeze(['goal', 'studyLevel', 'academicYear', 'track']);
export const GUIDED_GOALS = Object.freeze(Object.keys(INSTRUMENT_TYPES));

export function guidedFilters(answers = {}) {
  const extra = Object.keys(answers).filter((k) => !GUIDED_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const k of GUIDED_KEYS) {
    const found = findSensitiveIdentifiers(answers[k]);
    if (found.length) throw new Error(`Answer ${k} looks like a sensitive identifier (${found.join(', ')})`);
  }
  if (answers.goal != null && !GUIDED_GOALS.includes(answers.goal)) throw new Error('Unknown goal');
  if (answers.track != null && !['fresh', 'renewal'].includes(answers.track)) throw new Error('track must be fresh or renewal');
  if (answers.academicYear != null && !/^\d{4}-\d{2}$/.test(answers.academicYear)) throw new Error('academicYear must look like 2099-00');
  return { instrumentType: answers.goal, academicYear: answers.academicYear, track: answers.track };
}

/** Printable plain-text checklist. Every line carries its source and dates; no line promises eligibility or payment. */
export function printableComparison(comparison) {
  const lines = [`Scheme comparison as of ${comparison.asOf} (${comparison.timezone}). Confirm every item on the source page. This is information, not a guarantee of eligibility or payment.`];
  for (const r of comparison.rows) {
    lines.push(`- ${r.name} | ${r.instrumentLabel} | by ${r.administeringBody} | deadline: ${r.cycle.display} | published ${r.publishedOn}; verified ${r.lastVerifiedOn}; source ${r.sourceUrl}`);
  }
  if (!comparison.rows.length) lines.push('No scheme is currently verified for this comparison.');
  for (const w of comparison.withheld) lines.push(`- Withheld: ${w.name ?? w.id ?? 'unnamed record'} (${w.status}: ${w.reasons.join(', ')})`);
  return lines;
}

// ---------------------------------------------------------------- reviewed updates and audit trail

const EDITABLE = Object.freeze(['name', 'administeringBody', 'instrumentType', 'cashPayment', 'instrumentBasis', 'benefitSummary', 'eligibilitySummary', 'renewalSummary', 'sourceUrl', 'publishedOn', 'lastVerifiedOn', 'cycles']);

const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

export function createStore() {
  return { schemaVersion: SCHEMA_VERSION, schemes: {}, auditLog: [] };
}

function audit(store, entry) {
  const prev = store.auditLog[store.auditLog.length - 1];
  const body = { seq: store.auditLog.length + 1, ...entry, prevHash: prev ? prev.hash : null };
  return { ...store, auditLog: [...store.auditLog, { ...body, hash: fnv(JSON.stringify(body)) }] };
}

/** Checks the chained audit log: sequence 1..n and each hash matches its entry and predecessor. Not a cryptographic guarantee. */
export function verifyAuditLog(store) {
  let prevHash = null;
  for (let i = 0; i < store.auditLog.length; i += 1) {
    const { hash, ...body } = store.auditLog[i];
    if (body.seq !== i + 1 || body.prevHash !== prevHash || fnv(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i + 1 };
    prevHash = hash;
  }
  return { ok: true, brokenAt: null };
}

/**
 * Applies an editorial change to a scheme record only with a named proposer and a different named reviewer. Each field's before
 * and after go into the record's history and the audit log, which is how rule changes and academic-year transitions stay traceable.
 * Approved records always carry reviewStatus "approved" and an increased version.
 */
export function applyReviewedChange(store, { id, fields, proposer, reviewer, reason, now }) {
  for (const [v, n] of [[id, 'id'], [proposer, 'proposer'], [reviewer, 'reviewer'], [reason, 'reason']]) if (!v || !String(v).trim()) throw new Error(`${n} is required`);
  if (proposer === reviewer) throw new Error('The reviewer must be a different person from the proposer');
  const bad = Object.keys(fields || {}).filter((k) => !EDITABLE.includes(k));
  if (bad.length) throw new Error(`Fields not allowed: ${bad.join(', ')}`);
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && !k.endsWith('Url') && findSensitiveIdentifiers(DATE_RE.test(v) ? '' : v).length) throw new Error(`Field ${k} looks like a sensitive identifier`);
  }
  const before = store.schemes[id] || null;
  const at = new Date(now).toISOString();
  const diffs = Object.entries(fields).filter(([k, v]) => JSON.stringify(before?.[k]) !== JSON.stringify(v)).map(([f, to]) => ({ field: f, from: before && f in before ? before[f] : null, to }));
  const version = before ? before.version + 1 : 1;
  const scheme = { ...(before || { id, history: [] }), ...fields, reviewStatus: 'approved', version, history: [...(before ? before.history : []), { version, at, proposer, reviewer, reason, diffs }] };
  const next = { ...store, schemes: { ...store.schemes, [id]: scheme } };
  return audit(next, { at, action: before ? 'updated' : 'created', proposer, reviewer, schemeId: id, reason, diffs });
}
