/**
 * PMAY-U 2.0 AHP (Affordable Housing in Partnership) project discovery and allotment guide engine (#2443).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2443PmayU2AhpData.js). It holds no scheme facts itself and
 * imports the date, source and freshness rules of the PMAY-U 2.0 overview engine (#2441), so one policy applies: a fact is shown only
 * with an official https source, a short quote, a locator and a fresh last-verified date; a window is shown as open only from a dated
 * official notice with an approved review.
 *
 * Three things are specific to AHP. The stage model keeps "registered for a project" apart from "allotted a house". `projectListingGate`
 * decides whether a registration link for one named project may be published: it needs a dated project-level official notice, an official
 * registration host and a checked RERA registration, and it never marks a project open without a dated window. `bookingAmountRange`
 * applies the SOP's 5-10% booking rule to a beneficiary share the caller supplies. Nothing is stored or sent.
 */
import {
  WINDOW_STATUS,
  TIMEZONE,
  MAX_VERIFICATION_AGE_DAYS,
  istDay,
  parseDay,
  checkSourceUrl,
  evaluateRecord,
  evaluateFact,
  diffRecords,
} from './issue2441PmayU2OverviewService.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateFact, diffRecords };

export const SCHEMA_VERSION = 1;
export const BOOKING_RATE = Object.freeze({ min: 0.05, max: 0.1 });
export const PROJECT_APPROVALS = Object.freeze(['listed', 'whitelisted', 'sanctioned']);
export const PROJECT_MODELS = Object.freeze(['public', 'private']);

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i];
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (from, to) => Math.round((new Date(`${to}T00:00:00+05:30`) - new Date(`${from}T00:00:00+05:30`)) / DAY_MS);
const findFact = (records, id, field) => records.find((r) => r.id === id)?.facts?.[field] ?? null;

/** Guide-level status: AHP registration is per project, so the guide itself is never "open". */
export function guideStatus(records, now, options = {}) {
  const views = records.map((r) => evaluateRecord(r, now, options));
  const anyOpen = views.some((v) => v.window.showAsOpen);
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    vertical: 'AHP',
    label: anyOpen ? 'window_open_per_dated_notice' : 'no_open_window_announced',
    showAsOpen: anyOpen,
    explanation: anyOpen
      ? 'A dated official notice and an approved review show a window as open; confirm it on the official portal.'
      : 'No source read names an AHP project or a registration window. AHP registration is project by project: a project must be verified by the ULB and listed on the portal, and a registration is not an allotment.',
    invalidRecords: views.filter((v) => v.window.status === WINDOW_STATUS.INVALID).map((v) => v.id),
  };
}

const ORDER = ['pmay-u2-ahp-discovery', 'pmay-u2-ahp-application', 'pmay-u2-ahp-booking-allotment', 'pmay-u2-ahp-project-milestones'];

export function buildGuide(records, now, options = {}) {
  const ranked = [...records].sort((a, b) => {
    const ra = ORDER.indexOf(a.id);
    const rb = ORDER.indexOf(b.id);
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
  });
  return {
    status: guideStatus(records, now, options),
    records: ranked.map((r) => ({ ...evaluateRecord(r, now, options), gaps: r.gaps ?? [] })),
    missingRecords: ORDER.filter((id) => !records.some((r) => r.id === id)),
  };
}

/** Ordered stages. A stage with no shown fact is `withheld`. Exactly the stage flagged `isAllotment` can mean a house is allotted. */
export function buildStages(records, stages, now, options = {}) {
  return [...stages]
    .sort((a, b) => a.order - b.order)
    .map((stage) => {
      const facts = [];
      const withheld = [];
      for (const [id, field] of stage.refs) {
        const fact = findFact(records, id, field);
        if (!fact) throw new Error(`Stage ${stage.id} refers to a missing fact ${id}.${field}`);
        const ev = evaluateFact(fact, now, options);
        if (ev.shown) {
          facts.push({ recordId: id, field, value: fact.value, caveat: fact.caveat ?? null, locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn });
        } else withheld.push({ recordId: id, field, state: ev.state });
      }
      return {
        order: stage.order,
        id: stage.id,
        title: stage.title,
        where: stage.where,
        isAllotment: stage.isAllotment === true,
        meaning: stage.isAllotment === true ? 'A house is allotted at this stage.' : 'This stage is not an allotment of a house.',
        state: facts.length ? 'shown' : 'withheld',
        facts,
        withheld,
      };
    });
}

/** Facts where two official texts differ, so a reader sees the caveat. */
export function supersessionNotes(records) {
  const out = [];
  for (const r of records) for (const [field, f] of Object.entries(r.facts || {})) if (f.caveat) out.push({ recordId: r.id, field, caveat: f.caveat });
  return out;
}

/** Topics no source states, listed so they are never mistaken for "no rule exists". */
export function listGaps(records) {
  return records.flatMap((r) => (r.gaps ?? []).map((g) => ({ recordId: r.id, ...g })));
}

/**
 * Decides whether a registration link for one named project may be published. All inputs are about the project, never a person.
 * Requires a dated official notice (https, gov.in or nic.in, dated on or before today), an official registration URL, an approval
 * status of whitelisted or sanctioned, and a checked RERA registration. "open" needs a window that contains today; a notice with no
 * dates gives `listed_no_window`, which may show an official project link but never reads as open.
 */
export function projectListingGate(project, now, options = {}) {
  const allowed = ['name', 'city', 'state', 'agencyName', 'model', 'approvalStatus', 'reraRegistrationChecked', 'noticeUrl', 'noticeDate', 'registrationUrl', 'opensOn', 'closesOn'];
  const extra = Object.keys(project || {}).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`Fields not accepted: ${extra.join(', ')}`);
  for (const v of Object.values(project || {})) if (typeof v === 'string' && SENSITIVE.some((re) => re.test(v))) throw new Error('Project fields must not contain identifiers');

  const today = istDay(now);
  const reasons = [];
  const p = project || {};
  if (!p.name || typeof p.name !== 'string') reasons.push('missing_project_name');
  if (!PROJECT_MODELS.includes(p.model)) reasons.push('model_must_be_public_or_private');
  if (!PROJECT_APPROVALS.includes(p.approvalStatus)) reasons.push('approval_status_unknown');
  else if (p.approvalStatus === 'listed') reasons.push('project_not_yet_whitelisted_or_sanctioned');
  if (p.reraRegistrationChecked !== true) reasons.push('rera_registration_not_checked');
  const notice = checkSourceUrl(p.noticeUrl, options);
  if (!notice.ok) reasons.push(`notice_${notice.reason}`);
  const noticeDay = parseDay(p.noticeDate);
  if (!noticeDay) reasons.push('notice_date_missing_or_invalid');
  else if (noticeDay > today) reasons.push('notice_dated_in_future');
  const reg = checkSourceUrl(p.registrationUrl, options);
  if (!reg.ok) reasons.push(`registration_${reg.reason}`);
  const opens = p.opensOn == null ? null : parseDay(p.opensOn);
  const closes = p.closesOn == null ? null : parseDay(p.closesOn);
  if (p.opensOn != null && !opens) reasons.push('invalid_opens_on');
  if (p.closesOn != null && !closes) reasons.push('invalid_closes_on');
  if (opens && closes && closes < opens) reasons.push('closes_before_opens');
  if ((opens && !closes) || (!opens && closes)) reasons.push('incomplete_window_dates');

  const blocked = reasons.length > 0;
  let window = 'listed_no_window';
  if (opens && closes && !reasons.includes('closes_before_opens')) {
    window = closes < today ? 'closed' : opens > today ? 'upcoming' : 'open';
  }
  const show = !blocked && (window === 'open' || window === 'listed_no_window');
  return {
    asOf: today,
    timezone: TIMEZONE,
    showRegistrationLink: show,
    status: blocked ? 'not_publishable' : window,
    openForRegistration: !blocked && window === 'open',
    daysToClose: !blocked && window === 'open' ? dayDiff(today, closes) : null,
    reasons,
    notice: 'A listing or a registration is not an allotment. Confirm the project on the official portal and with the ULB before paying anything.',
  };
}

/**
 * Applies the SOP's 5-10% booking rule to a beneficiary share in rupees. The result is the range a developer is told to collect; the
 * actual amount comes from the project notice and State rules, and no refund rule is stated in the sources read.
 */
export function bookingAmountRange(beneficiaryShareRupees) {
  const n = beneficiaryShareRupees;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 100000000) throw new Error('beneficiaryShareRupees must be a number above 0 and at most 100000000');
  return {
    beneficiaryShareRupees: n,
    minimum: Math.round(n * BOOKING_RATE.min),
    maximum: Math.round(n * BOOKING_RATE.max),
    ratePercent: [5, 10],
    source: 'AHP SOP (April 2026) section 5.1(xvi)',
    refundRuleStated: false,
    notice: 'Indicative arithmetic only. The project notice and the State decide the actual amount; the sources read state no cancellation or refund rule, and the Government of India is not responsible for reimbursing amounts paid to a developer for an ineligible or duplicate applicant.',
  };
}

/** Plain-text sheet; every fact line carries locator, source and dates, caveats and gaps are printed. */
export function printableGuide(records, now, fraudWarning, options = {}) {
  const guide = buildGuide(records, now, options);
  const lines = [
    `PMAY-U 2.0 AHP guide as of ${guide.status.asOf} (${TIMEZONE}). This is a guide, not an approval, a booking or an application.`,
    fraudWarning,
    `Status: ${guide.status.label.replace(/_/g, ' ')}. ${guide.status.explanation}`,
  ];
  for (const r of guide.records) {
    lines.push(`- ${r.name}${r.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of r.facts) {
      const cav = records.find((x) => x.id === r.id)?.facts?.[f.field]?.caveat;
      lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]${cav ? ` CAVEAT: ${cav}` : ''}`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of r.gaps) lines.push(`    NOT STATED (${g.topic}): ${g.note}`);
  }
  return lines;
}
