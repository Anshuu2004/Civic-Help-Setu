/**
 * Shared core for the scholarship and student-aid guides (AICTE, UGC, Ministry and other schemes).
 *
 * A scheme is a plain, versioned record: every rule points at the official document it came from, and
 * anything that was not read from an official document stays `null` (unknown) instead of being guessed.
 * The functions here take a scheme record and a self-reported profile and return what is known:
 * which criteria are met, not met or unknown, which phase of the yearly cycle it is, which documents
 * to check, and what to do next. Nothing here promises eligibility, a deadline or a payment.
 *
 * Privacy: the profile holds yes/no and short-choice answers only. Identifiers, credentials, bank details,
 * caste or religion and medical details are removed if they are passed in, and are never asked for.
 */

// ---------------------------------------------------------------- stages and phases

/** The states a student's own application can be in (reported by the student, never read from the portal). */
export const APPLICATION_STAGES = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  OPEN: 'open',
  DEFECT_PENDING: 'defect_pending',
  INSTITUTE_VERIFICATION_PENDING: 'institute_verification_pending',
  SELECTED: 'selected',
  SANCTIONED: 'sanctioned',
  PAYMENT_PENDING: 'payment_pending',
  CLOSED: 'closed',
  GRIEVANCE: 'grievance',
});

const STAGE_FLOW = Object.freeze({
  [APPLICATION_STAGES.NOT_ANNOUNCED]: ['open', 'closed'],
  [APPLICATION_STAGES.OPEN]: ['defect_pending', 'institute_verification_pending', 'closed', 'grievance'],
  [APPLICATION_STAGES.DEFECT_PENDING]: ['open', 'institute_verification_pending', 'closed', 'grievance'],
  [APPLICATION_STAGES.INSTITUTE_VERIFICATION_PENDING]: ['defect_pending', 'selected', 'closed', 'grievance'],
  [APPLICATION_STAGES.SELECTED]: ['sanctioned', 'closed', 'grievance'],
  [APPLICATION_STAGES.SANCTIONED]: ['payment_pending', 'closed', 'grievance'],
  [APPLICATION_STAGES.PAYMENT_PENDING]: ['closed', 'grievance'],
  [APPLICATION_STAGES.CLOSED]: ['grievance'],
  [APPLICATION_STAGES.GRIEVANCE]: ['closed', 'selected', 'sanctioned', 'payment_pending'],
});

/** Where the yearly cycle is on a given day, from the dates the portal lists for it. */
export const CYCLE_PHASES = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  NOT_YET_OPEN: 'not_yet_open',
  STUDENT_APPLICATION_OPEN: 'student_application_open',
  DEFECT_CORRECTION_ONLY: 'defect_correction_only',
  INSTITUTE_VERIFICATION_ONLY: 'institute_verification_only',
  OFFICER_VERIFICATION_ONLY: 'officer_verification_only',
  CLOSED: 'closed',
});

export const CRITERION_STATUS = Object.freeze({ MET: 'met', NOT_MET: 'not_met', UNKNOWN: 'unknown' });

export const OVERALL = Object.freeze({
  BLOCKED: 'blocked',
  INCOMPLETE: 'incomplete',
  NO_BLOCKER_FOUND: 'no_blocker_found',
});

// ---------------------------------------------------------------- privacy

const PROHIBITED_KEY_PARTS = Object.freeze([
  'aadhaar', 'aadhar', 'pan', 'password', 'passwd', 'otp', 'pin', 'bank', 'account', 'ifsc', 'upi', 'card', 'cvv',
  'biometric', 'caste', 'category', 'religion', 'diagnosis', 'disabilitytype', 'udid', 'phone', 'mobile', 'email',
  'address', 'name', 'dob', 'birth', 'upload', 'document', 'photo', 'scan',
]);

/** Removes anything that looks like an identifier, credential, document or sensitive detail. */
export function sanitizeProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('The profile must be an object.');
  }
  const profile = {};
  const redacted = [];
  for (const [key, value] of Object.entries(input)) {
    const lower = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    // 'pan' and 'pin' are short, so they only count as a whole word or a prefix like panNumber / pinCode.
    const hit = PROHIBITED_KEY_PARTS.some((part) => (part.length <= 3 ? lower === part || lower.startsWith(part) : lower.includes(part)));
    if (hit) redacted.push(key);
    else profile[key] = typeof value === 'string' ? value.trim() : value;
  }
  return { profile, redacted };
}

// ---------------------------------------------------------------- dates (India Standard Time)

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar date in India (YYYY-MM-DD) at the instant `now`. A portal date runs to the end of that day, IST. */
export function istDate(now = new Date()) {
  const t = now instanceof Date ? now.getTime() : Date.parse(now);
  if (Number.isNaN(t)) throw new TypeError('A valid date is required.');
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** True for a real calendar date written YYYY-MM-DD ('2031-02-30' is not one, even though Date.parse rolls it over). */
function isRealDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

function assertDateOrNull(name, value) {
  if (value === null || value === undefined) return null;
  if (!isRealDate(value)) throw new RangeError(`${name} must be a real YYYY-MM-DD date or null.`);
  return value;
}

function daysBetween(fromDate, toDate) {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}

/**
 * The phase of a cycle on `now`. Each date is the last day of that step (inclusive, IST), as the portal words it:
 * "Student Application Open till". A cycle with no dates is `not_announced`, never an assumed window.
 */
export function cyclePhase(cycle, now = new Date()) {
  const none = { student: false, defect: false, institute: false, officer: false };
  if (!cycle || !cycle.opensOn) return { phase: CYCLE_PHASES.NOT_ANNOUNCED, today: istDate(now), daysLeft: null, nextDate: null, windows: none };
  const opens = assertDateOrNull('cycle.opensOn', cycle.opensOn);
  const ends = {
    student: assertDateOrNull('cycle.studentApplicationUntil', cycle.studentApplicationUntil),
    defect: assertDateOrNull('cycle.defectCorrectionUntil', cycle.defectCorrectionUntil),
    institute: assertDateOrNull('cycle.instituteVerificationUntil', cycle.instituteVerificationUntil),
    officer: assertDateOrNull('cycle.officerVerificationUntil', cycle.officerVerificationUntil),
  };
  const today = istDate(now);
  if (today < opens) return { phase: CYCLE_PHASES.NOT_YET_OPEN, today, daysLeft: daysBetween(today, opens), nextDate: opens, windows: none };
  // Several steps can be open on the same day (for example defect correction and institute verification), so
  // report each window, and name the phase after the earliest step that is still open.
  const windows = Object.fromEntries(Object.entries(ends).map(([k, until]) => [k, Boolean(until) && today <= until]));
  const order = [
    ['student', CYCLE_PHASES.STUDENT_APPLICATION_OPEN],
    ['defect', CYCLE_PHASES.DEFECT_CORRECTION_ONLY],
    ['institute', CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY],
    ['officer', CYCLE_PHASES.OFFICER_VERIFICATION_ONLY],
  ];
  for (const [key, phase] of order) {
    if (windows[key]) return { phase, today, daysLeft: daysBetween(today, ends[key]), nextDate: ends[key], windows };
  }
  return { phase: CYCLE_PHASES.CLOSED, today, daysLeft: null, nextDate: null, windows };
}

// ---------------------------------------------------------------- source freshness

/** Whether the record was checked against its official sources recently enough to be shown without a warning. */
export function sourceFreshness(record, now = new Date(), maxAgeDays = 180) {
  const checked = record?.lastVerifiedOn;
  if (!isRealDate(checked)) return { fresh: false, ageDays: null, reason: 'The record has no verification date.' };
  const age = daysBetween(checked, istDate(now));
  if (age < 0) return { fresh: false, ageDays: age, reason: 'The verification date is in the future.' };
  if (age > maxAgeDays) return { fresh: false, ageDays: age, reason: `Last checked ${age} days ago; check the official pages again.` };
  return { fresh: true, ageDays: age, reason: null };
}

// ---------------------------------------------------------------- criteria

/**
 * Compare a self-reported answer with a rule. `true`/`false` answers decide; anything else is unknown.
 * `rule.test(profile)` returns true, false or undefined (cannot tell).
 */
export function evaluateCriteria(scheme, profile) {
  return scheme.criteria.map((rule) => {
    let result;
    try {
      result = rule.test(profile);
    } catch {
      result = undefined;
    }
    const status = result === true ? CRITERION_STATUS.MET : result === false ? CRITERION_STATUS.NOT_MET : CRITERION_STATUS.UNKNOWN;
    return { id: rule.id, label: rule.label, status, source: rule.source, note: status === CRITERION_STATUS.NOT_MET ? rule.whenNotMet : status === CRITERION_STATUS.UNKNOWN ? rule.whenUnknown : null };
  });
}

export function overallFrom(criteria) {
  if (criteria.some((c) => c.status === CRITERION_STATUS.NOT_MET)) return OVERALL.BLOCKED;
  if (criteria.some((c) => c.status === CRITERION_STATUS.UNKNOWN)) return OVERALL.INCOMPLETE;
  return OVERALL.NO_BLOCKER_FOUND;
}

// ---------------------------------------------------------------- documents

/** The documents to have ready, from the scheme's own list for the student's route. */
export function documentChecklist(scheme, profile, have = [], isRenewal = false) {
  const routes = scheme.documentRoutes ?? {};
  const own = (key) => (typeof key === 'string' && Object.hasOwn(routes, key) ? routes[key] : undefined);
  const route = (isRenewal ? own('renewal') : own(profile.route)) ?? own('default') ?? [];
  const owned = new Set((have ?? []).map((d) => String(d)));
  return route.map((doc) => ({ id: doc.id, label: doc.label, issuedBy: doc.issuedBy ?? null, ready: owned.has(doc.id), source: doc.source }));
}

// ---------------------------------------------------------------- the guided journey

function openWindows(windows) {
  const names = { defect: 'correcting an application marked defective', institute: 'verification by the institute', officer: 'verification by the nodal officer' };
  return Object.keys(names).filter((k) => windows?.[k]).map((k) => names[k]).join(', ') || 'none';
}

/**
 * Where to apply and who decides are properties of the scheme, not of this file. A scheme record may set
 * `applyOn` (for example 'the Kendriya Sainik Board portal'), `decidedBy`, and the whole sentence for `applyStep`
 * or `renewStep`. Without them the text is the National Scholarship Portal wording the AICTE guides use.
 */
export function schemeWording(scheme) {
  const applyOn = scheme?.applyOn ?? 'the National Scholarship Portal';
  const decidedBy = scheme?.decidedBy ?? 'the National Scholarship Portal and AICTE';
  return {
    apply: scheme?.applyStep ?? `Apply on ${applyOn}, then ask your institute to verify the application.`,
    renew: scheme?.renewStep ?? `Renew on ${applyOn} with the promotion certificate and the bonafide letter from your institute.`,
    disclaimer: `This is guidance from published rules, not a decision. Only ${decidedBy} can decide eligibility, selection and payment.`,
  };
}

function nextSteps({ phase, windows, application, documents, overall, wording }) {
  const steps = [];
  const missing = documents.filter((d) => !d.ready);
  if (overall === OVERALL.BLOCKED) steps.push('One condition is not met, so do not apply until you have checked it on the official page.');
  if (phase === CYCLE_PHASES.NOT_ANNOUNCED) steps.push('No application dates are published for this cycle. Watch the official notice; do not trust dates from anywhere else.');
  if (phase === CYCLE_PHASES.NOT_YET_OPEN) steps.push('The cycle has not opened yet. Prepare the documents now.');
  if (phase === CYCLE_PHASES.STUDENT_APPLICATION_OPEN) {
    steps.push(application?.isRenewal ? wording.renew : wording.apply);
  }
  if (phase === CYCLE_PHASES.DEFECT_CORRECTION_ONLY || phase === CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY || phase === CYCLE_PHASES.OFFICER_VERIFICATION_ONLY) {
    steps.push('New student applications are closed. Only the steps still open can be done: ' + openWindows(windows) + '.');
  }
  if (phase === CYCLE_PHASES.CLOSED) steps.push('This cycle is closed. Keep the documents and watch for the next notice.');
  if (missing.length && phase !== CYCLE_PHASES.CLOSED) steps.push(`Get ${missing.length} document${missing.length === 1 ? '' : 's'} ready: ${missing.map((d) => d.label).join('; ')}.`);
  if (application?.stage === APPLICATION_STAGES.DEFECT_PENDING) steps.push('Open the application on the portal and fix the defect the institute or officer reported.');
  if (application?.stage === APPLICATION_STAGES.INSTITUTE_VERIFICATION_PENDING) steps.push('Ask your institute to verify the application before its deadline.');
  if (application?.stage === APPLICATION_STAGES.GRIEVANCE) steps.push('Use the grievance route on the official pages.');
  return steps;
}

/** One call for the whole guide: criteria, cycle phase, documents, warnings and next steps. */
export function guideJourney(scheme, input, { now = new Date(), application = null, haveDocuments = [] } = {}) {
  const { profile, redacted } = sanitizeProfile(input ?? {});
  const criteria = evaluateCriteria(scheme, profile);
  const overall = overallFrom(criteria);
  const cycle = cyclePhase(scheme.cycle, now);
  const documents = documentChecklist(scheme, profile, haveDocuments, application?.isRenewal === true);
  const freshness = sourceFreshness(scheme, now);
  const wording = schemeWording(scheme);

  const warnings = [...scheme.warnings];
  if (redacted.length) warnings.push(`These answers were not used and not kept: ${redacted.join(', ')}. This guide never asks for them.`);
  if (!freshness.fresh) warnings.push(freshness.reason);
  if (scheme.guidelineIsCurrent === false) warnings.push(`The rules here come from the ${scheme.guidelineVersion} guideline. Check the current guideline on the scheme page before you rely on them.`);
  if (application?.profileCount > 1) warnings.push('More than one profile is reported for this student. Use a single registration; duplicates can lead to rejection.');
  if (application && application.isRenewal === true && application.hasPriorAward === false) warnings.push('This is marked as a renewal but no earlier award is reported. A renewal is only for a student who already holds the scholarship.');

  return {
    scheme: { id: scheme.id, name: scheme.name, version: scheme.version, cycleLabel: scheme.cycle?.label ?? null },
    guarantee: false,
    disclaimer: wording.disclaimer,
    overall,
    criteria,
    cycle,
    mode: application?.isRenewal ? 'renewal' : 'fresh',
    award: typeof scheme.award === 'function' ? scheme.award(profile) : null,
    documents,
    warnings,
    nextSteps: nextSteps({ phase: cycle.phase, windows: cycle.windows, application, documents, overall, wording }),
    sources: scheme.sources,
    freshness,
    redactedFields: redacted,
  };
}

/** A plain-text checklist that can be printed. */
export function printableChecklist(journey) {
  const lines = [`${journey.scheme.name} (${journey.scheme.cycleLabel ?? 'cycle not announced'})`, journey.disclaimer, ''];
  lines.push('Conditions');
  for (const c of journey.criteria) lines.push(`  [${c.status === CRITERION_STATUS.MET ? 'x' : ' '}] ${c.label}${c.status === CRITERION_STATUS.UNKNOWN ? ' (not known yet)' : ''}`);
  lines.push('', 'Documents');
  for (const d of journey.documents) lines.push(`  [${d.ready ? 'x' : ' '}] ${d.label}${d.issuedBy ? ` - ${d.issuedBy}` : ''}`);
  lines.push('', 'Next');
  for (const s of journey.nextSteps) lines.push(`  - ${s}`);
  lines.push('', 'Official sources');
  for (const s of journey.sources) lines.push(`  ${s.url}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- the student's own application stage

/** Move an application to another stage. Only the transitions in the flow are allowed; each one is written to the trail. */
export function transitionApplication(application, nextStage, { at = new Date().toISOString(), note = '' } = {}) {
  const current = application?.stage ?? APPLICATION_STAGES.NOT_ANNOUNCED;
  if (!Object.values(APPLICATION_STAGES).includes(nextStage)) throw new RangeError(`Unknown stage "${nextStage}".`);
  if (!STAGE_FLOW[current]?.includes(nextStage)) throw new RangeError(`An application cannot move from ${current} to ${nextStage}.`);
  return { ...application, stage: nextStage, trail: [...(application?.trail ?? []), { from: current, to: nextStage, at, note: String(note).slice(0, 200) }] };
}

// ---------------------------------------------------------------- reviewed rule changes

const OFFICIAL_URL_RE = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in(\/|$)/i;

/**
 * Apply a change to a scheme record. It needs a reviewer who is not the author, an official source for the change
 * and a verification date. The old values are kept in `history`, so every rule change and every academic-year
 * transition has an audit trail.
 */
export function applyReviewedChange(scheme, patch, { author, reviewer, reason, verifiedOn, sourceUrl }) {
  if (!author || !reviewer) throw new Error('A change needs an author and a reviewer.');
  if (String(author).trim().toLowerCase() === String(reviewer).trim().toLowerCase()) throw new Error('The reviewer must be a different person from the author.');
  if (!reason || !String(reason).trim()) throw new Error('A change needs a reason.');
  if (!OFFICIAL_URL_RE.test(String(sourceUrl ?? ''))) throw new Error('A change needs an official source URL (https, gov.in or nic.in).');
  if (!isRealDate(verifiedOn)) throw new RangeError('verifiedOn must be a real YYYY-MM-DD date.');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('The change must be an object.');
  const allowed = ['cycle', 'guidelineVersion', 'guidelineIsCurrent', 'warnings', 'sources', 'documentRoutes'];
  const unknown = Object.keys(patch).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new RangeError(`These fields cannot be changed here: ${unknown.join(', ')}.`);
  if (patch.cycle) {
    for (const [k, v] of Object.entries(patch.cycle)) if (k !== 'label' && v !== null) assertDateOrNull(`cycle.${k}`, v);
  }
  const before = {};
  for (const key of Object.keys(patch)) before[key] = scheme[key];
  return {
    ...scheme,
    ...patch,
    version: scheme.version + 1,
    lastVerifiedOn: verifiedOn,
    history: [...(scheme.history ?? []), { version: scheme.version + 1, author, reviewer, reason: String(reason).trim(), sourceUrl, verifiedOn, changed: Object.keys(patch), before }],
  };
}

// ---------------------------------------------------------------- when the portal is down

/** What to do when the portal is not reachable. It points only at official places and gives no phone numbers or dates. */
export function portalFallback(scheme) {
  return {
    portalReachable: false,
    steps: [
      'Wait and try again later; portals are often busy near a closing date.',
      'Check the official scheme page for a notice about an outage or an extension. Trust only an extension that is published there.',
      'Write down what you tried and when, and keep a screenshot of any error.',
      'Do not pay an agent, share a password or an OTP, or use a look-alike website to get around the outage.',
    ],
    officialPages: scheme.sources.map((s) => s.url),
  };
}
