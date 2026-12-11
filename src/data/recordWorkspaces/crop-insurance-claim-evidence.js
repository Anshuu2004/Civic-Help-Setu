// Crop-insurance loss survey, assessment and claim-grievance evidence workspace (#3166).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// The scheme pointers come only from the Revamped Operational Guidelines of PMFBY (17 August 2020),
// read on pmfby.gov.in on 2026-12-11; the State notification for the season is entered by the farmer.
import { addDays, daysBetween, formatMoney, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
const GUIDELINES = 'Revamped Operational Guidelines of PMFBY (17 August 2020)';
export const STALE_AFTER_DAYS = 180;
/** Paras 21.5.4.1 and Table 10: intimation within 72 hours of the peril. Dates only, so day 3 depends on the hour. */
export const INTIMATION_DAYS = 3;
/** Para 21.6.1: harvested crop drying in the field is covered up to 14 days from harvesting. */
export const POST_HARVEST_DAYS = 14;
/** Table 10: localised losses within 15 days of normal harvest are assessed by sample survey and crop cutting experiments, 50:50. */
export const NEAR_HARVEST_DAYS = 15;
/** Table 10: loss assessor within 48 hours of the intimation, assessment within 10 days of that. */
export const SURVEY_POINTER_DAYS = 12;
/** Table 10: claim payment within 15 days of the loss assessment report, subject to the Government's subsidy share. */
export const PAYMENT_POINTER_DAYS = 15;
/** Paras 30.2 to 30.4: grievance officer 7 days, DGRC 15 days, representation to SGRC within 15 days of the DGRC decision. */
export const OFFICER_DAYS = 7;
export const DGRC_DAYS = 15;
export const SGRC_WITHIN_DAYS = 15;

export const LOCALISED_PERILS = ['hailstorm', 'landslide', 'inundation', 'cloudburst', 'lightningFire'];
export const POST_HARVEST_PERILS = ['hailstorm', 'cyclone', 'cyclonicRain', 'unseasonalRain'];
const PERIL_LABEL = {
  hailstorm: 'Hailstorm', landslide: 'Landslide', inundation: 'Inundation (water standing on the field)', cloudburst: 'Cloud burst', lightningFire: 'Natural fire from lightning',
  cyclone: 'Cyclone', cyclonicRain: 'Cyclonic rain', unseasonalRain: 'Unseasonal rain', drought: 'Drought or dry spell', pestDisease: 'Pest or disease', widespread: 'Widespread flood or other calamity', other: 'Other',
};
const SEASON_LABEL = { kharif: 'Kharif', rabi: 'Rabi', zaid: 'Summer or Zaid' };
const COMM_LABEL = {
  intimation: 'Loss intimation', acknowledgement: 'Docket or ticket received', survey: 'Field survey or loss assessment visit', surveyReport: 'Copy of the loss assessment received',
  decision: 'Claim decision', payment: 'Claim amount received', grievance: 'Grievance filed', grievanceReply: 'Reply or decision on a grievance',
};
const FORUM_LABEL = {
  insurer: 'the insurance company', officer: 'the taluka or district grievance officer', dgrc: 'the District Level Grievance Redressal Committee', sgrc: 'the State Level Grievance Redressal Committee',
  helpline: 'the PMFBY helpline', cpgrams: 'CPGRAMS', other: 'another office',
};
const OFFICIAL_PLACES = ['portal', 'stateDept', 'gazette'];

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function byDate(list, field) {
  return [...list].sort((a, b) => ((val(a, field) || '9999') < (val(b, field) || '9999') ? -1 : 1));
}

function cropLabel(r) {
  return val(r, 'crop') || 'the crop';
}

/**
 * The State notification for an enrolment, and how close the match is.
 * status: 'noSeason' | 'cropNotFound' | 'areaMismatch' | 'ok'. Among versions for the same
 * crop and area, the latest issued on or before `day` is used.
 */
export function notificationFor(notifications, enrolment, day) {
  const season = val(enrolment, 'season');
  const year = norm(val(enrolment, 'seasonYear'));
  const sameSeason = notifications.filter((n) => val(n, 'season') === season && norm(val(n, 'seasonYear')) === year);
  if (!sameSeason.length) return { status: 'noSeason' };
  const crop = norm(val(enrolment, 'crop'));
  const sameCrop = sameSeason.filter((n) => norm(val(n, 'crop')) === crop);
  if (!sameCrop.length) return { status: 'cropNotFound', crops: [...new Set(sameSeason.map((n) => val(n, 'crop')))] };
  const area = norm(val(enrolment, 'area'));
  const versions = sameCrop.filter((n) => norm(val(n, 'area')) === area);
  if (!versions.length) return { status: 'areaMismatch', areas: [...new Set(sameCrop.map((n) => val(n, 'area')))] };
  const ordered = byDate(versions, 'issuedOn');
  const issued = ordered.filter((n) => !val(n, 'issuedOn') || !day || val(n, 'issuedOn') <= day);
  return { status: 'ok', notification: (issued.length ? issued : ordered)[issued.length ? issued.length - 1 : 0], versions: ordered };
}

/** How the 2020 guidelines say a loss is assessed: farm by farm, or by the area approach. */
export function assessmentRoute(loss, notification) {
  const peril = val(loss, 'peril');
  const stage = val(loss, 'stage');
  const localised = notification ? val(notification, 'localised') : null;
  const postHarvest = notification ? val(notification, 'postHarvest') : null;
  if (stage === 'preventedSowing') return { route: 'unclear', text: 'Prevented or failed sowing is a separate provision that this workspace does not explain. Ask the agriculture office or the insurer.' };
  if (stage === 'harvested') {
    if (!POST_HARVEST_PERILS.includes(peril)) return { route: 'unclear', text: `The 2020 guidelines' post-harvest cover names hailstorm, cyclone, cyclonic rain and unseasonal rain. ${PERIL_LABEL[peril] || 'This peril'} is not one of them; ask the agriculture office how such a loss is counted.` };
    if (postHarvest === 'yes') return { route: 'postHarvest', text: 'Post-harvest loss to a crop drying in the field: the 2020 guidelines say it is assessed for the individual farm, if the State notified the crop for this cover.' };
    if (postHarvest === 'no') return { route: 'unclear', text: 'The notification you entered does not include post-harvest cover for this crop, so this loss may not be assessed farm by farm. Ask the agriculture office.' };
    return { route: 'unclear', text: 'Whether post-harvest cover is notified for this crop is not known. Check the State notification.' };
  }
  if (LOCALISED_PERILS.includes(peril)) {
    if (localised === 'yes') return { route: 'localised', text: `${PERIL_LABEL[peril]} is a localised calamity in the 2020 guidelines: it is assessed for the individual farm when the State notified this cover, and when the affected area is a small part of the insurance unit (under 25 per cent of the cropped area; above that, assessment is area based).` };
    if (localised === 'no') return { route: 'area', text: 'The notification you entered does not include localised-calamity cover, so the loss would be counted through the area approach: yield for the whole insurance unit from crop cutting experiments.' };
    return { route: 'unclear', text: 'Whether localised-calamity cover is notified for this crop is not known. Check the State notification.' };
  }
  return { route: 'area', text: `${PERIL_LABEL[peril] || 'This loss'}: the 2020 guidelines work out widespread losses by the area approach, from crop cutting experiments for the notified insurance unit, not farm by farm. A field survey of your farm is not part of that route.` };
}

function notificationFindings(notifications, today) {
  const out = [];
  for (const n of notifications) {
    const name = `the ${SEASON_LABEL[val(n, 'season')] || ''} ${val(n, 'seasonYear') || ''} notification for ${cropLabel(n)} in ${val(n, 'area') || 'an unknown area'}`.replace(/\s+/g, ' ');
    const where = val(n, 'whereRead');
    const checked = val(n, 'lastChecked');
    if (where && !OFFICIAL_PLACES.includes(where)) out.push({ id: `${n.id}-source`, level: 'gap', recordIds: [n.id], text: `Current rules cannot be verified from where you read ${name}. Find the notification on the crop insurance portal or the State agriculture department's site.` });
    if (stateOf(n, 'citation') !== 'value') out.push({ id: `${n.id}-citation`, level: 'gap', recordIds: [n.id], text: `${name[0].toUpperCase()}${name.slice(1)} has no number, so it cannot be matched with the official copy.` });
    if (checked && isIsoDay(today) && daysBetween(checked, today) > STALE_AFTER_DAYS) out.push({ id: `${n.id}-fresh`, level: 'check', recordIds: [n.id], text: `${name[0].toUpperCase()}${name.slice(1)} was last checked ${daysBetween(checked, today)} days ago. Check for an amendment.` });
    const g = val(n, 'guidelines');
    if (g === 'later') out.push({ id: `${n.id}-guidelines`, level: 'gap', recordIds: [n.id], text: `${name[0].toUpperCase()}${name.slice(1)} follows guidelines later than the ${GUIDELINES}. The time pointers in this workspace come from 2020 and may differ; check the newer guidelines.` });
    if (g === null || stateOf(n, 'guidelines') === 'unknown') out.push({ id: `${n.id}-guidelines`, level: 'gap', recordIds: [n.id], text: `Which operational guidelines apply to ${name} is not known, so the current rules cannot be verified.` });
  }
  return out;
}

/** Field-by-field changes between versions of the same notification. */
export function versionChanges(versions) {
  const fields = [['enrolmentCutoff', 'Enrolment cut-off'], ['coverFrom', 'Cover from'], ['harvestBy', 'Notified harvest date'], ['localised', 'Localised-calamity cover'], ['postHarvest', 'Post-harvest cover']];
  const lines = [];
  for (let i = 1; i < versions.length; i += 1) {
    const a = versions[i - 1];
    const b = versions[i];
    for (const [f, label] of fields) {
      if (val(a, f) !== val(b, f)) lines.push(`${label}: ${val(a, f) ?? 'not entered'} in ${val(a, 'citation') || a.id} -> ${val(b, f) ?? 'not entered'} in ${val(b, 'citation') || b.id} (issued ${val(b, 'issuedOn') || 'on an unknown date'})`);
    }
  }
  return lines;
}

function enrolmentFindings(e, match) {
  const out = [];
  const label = `your ${SEASON_LABEL[val(e, 'season')] || ''} ${val(e, 'seasonYear') || ''} enrolment for ${cropLabel(e)}`.replace(/\s+/g, ' ');
  if (match.status === 'noSeason') out.push({ id: `${e.id}-notified`, level: 'gap', recordIds: [e.id], text: `No State notification is entered for the season and year of ${label}. Add it from the crop insurance portal; without it the crop, area and dates cannot be checked.` });
  if (match.status === 'cropNotFound') out.push({ id: `${e.id}-notified`, level: 'check', recordIds: [e.id], text: `${cropLabel(e)} is not among the crops in the notifications you entered for this season (${match.crops.join('; ')}). Check whether it is notified for your area; if it is not, the scheme may not cover it.` });
  if (match.status === 'areaMismatch') out.push({ id: `${e.id}-notified`, level: 'check', recordIds: [e.id], text: `${cropLabel(e)} is notified in the notifications you entered for ${match.areas.join('; ')}, but not for ${val(e, 'area') || 'the area on your enrolment'}. Check the insurance unit on your application against the notification.` });
  if (match.status !== 'ok') return out;
  const n = match.notification;
  const cutoff = val(n, 'enrolmentCutoff');
  const enrolled = val(e, 'enrolledOn');
  if (cutoff && enrolled && enrolled > cutoff) out.push({ id: `${e.id}-cutoff`, level: 'check', recordIds: [e.id, n.id], text: `The enrolment date (${enrolled}) is after the cut-off date in the notification (${cutoff}). Ask the bank or the agriculture office whether the application was accepted.`, calculation: [`${enrolled} - ${cutoff} = ${daysBetween(cutoff, enrolled)} days after the cut-off`] });
  if (match.versions.length > 1) {
    const lines = versionChanges(match.versions);
    out.push({ id: `${e.id}-versions`, level: lines.length ? 'check' : 'note', recordIds: match.versions.map((v) => v.id), text: `${match.versions.length} versions of the notification for ${cropLabel(e)} in ${val(e, 'area')} are entered. The version issued last on or before the loss date (or today, before any loss) is used.${lines.length ? ' They differ as shown.' : ' They do not differ in the dates and covers entered.'}`, calculation: lines });
  }
  return out;
}

function seasonFindings(loss, n) {
  const out = [];
  const on = val(loss, 'on');
  if (!on || !n) return out;
  const coverFrom = val(n, 'coverFrom');
  const harvestBy = val(n, 'harvestBy');
  const stage = val(loss, 'stage');
  if (coverFrom && on < coverFrom) out.push({ id: `${loss.id}-season`, level: 'check', recordIds: [loss.id, n.id], text: `The loss on ${on} is before the cover start in the notification (${coverFrom}). Check both dates.`, calculation: [`${coverFrom} - ${on} = ${daysBetween(on, coverFrom)} days before cover`] });
  if (stage === 'standing' && harvestBy && on > harvestBy) out.push({ id: `${loss.id}-season`, level: 'check', recordIds: [loss.id, n.id], text: `The loss on ${on} is after the notified harvest date (${harvestBy}). If the crop had been cut and was drying in the field, record the stage as harvested with its harvest date.`, calculation: [`${on} - ${harvestBy} = ${daysBetween(harvestBy, on)} days after`] });
  if (stage === 'standing' && harvestBy && on <= harvestBy && daysBetween(on, harvestBy) <= NEAR_HARVEST_DAYS && LOCALISED_PERILS.includes(val(loss, 'peril'))) {
    out.push({ id: `${loss.id}-near-harvest`, level: 'note', recordIds: [loss.id, n.id], text: `The loss is within ${NEAR_HARVEST_DAYS} days of the notified harvest date. The 2020 guidelines say such localised losses are assessed by a sample survey and crop cutting experiments with equal weight.`, calculation: [`${harvestBy} - ${on} = ${daysBetween(on, harvestBy)} days`] });
  }
  return out;
}

function harvestFinding(loss) {
  if (val(loss, 'stage') !== 'harvested') return null;
  const on = val(loss, 'on');
  const cut = val(loss, 'harvestedOn');
  if (!cut || !on) return { id: `${loss.id}-harvest`, level: 'gap', recordIds: [loss.id], text: 'The harvest date is not known, so the 14-day post-harvest window cannot be counted.' };
  const days = daysBetween(cut, on);
  const lines = [`${on} - ${cut} = ${days} days after harvesting`, `Window in the 2020 guidelines: up to ${POST_HARVEST_DAYS} days, ending ${addDays(cut, POST_HARVEST_DAYS)}`];
  if (days < 0) return { id: `${loss.id}-harvest`, level: 'check', recordIds: [loss.id], text: 'The loss date is before the harvest date, but the stage says the crop was harvested. Check both dates.', calculation: lines };
  if (days > POST_HARVEST_DAYS) return { id: `${loss.id}-harvest`, level: 'check', recordIds: [loss.id], text: `The loss came ${days} days after harvesting, beyond the ${POST_HARVEST_DAYS}-day window for a crop drying in the field. Ask the agriculture office how it is counted.`, calculation: lines };
  return { id: `${loss.id}-harvest`, level: 'note', recordIds: [loss.id], text: `The loss came ${days} days after harvesting, within the ${POST_HARVEST_DAYS}-day post-harvest window.`, calculation: lines };
}

/** Whole days from the peril to the intimation, and what that means for the 72-hour pointer. */
export function intimationTiming(lossOn, intimatedOn) {
  if (!isIsoDay(lossOn) || !isIsoDay(intimatedOn)) return null;
  const days = daysBetween(lossOn, intimatedOn);
  if (days < 0) return { days, level: 'check', text: 'is dated before the loss' };
  if (days < INTIMATION_DAYS) return { days, level: 'note', text: 'is within 72 hours by the dates' };
  if (days === INTIMATION_DAYS) return { days, level: 'gap', text: 'is on the third day after the loss, so whether it was within 72 hours depends on the hours; write down both times' };
  return { days, level: 'check', text: 'is more than 72 hours after the loss by the dates' };
}

function processFindings(loss, route, comms, enrolment, today) {
  const out = [];
  const on = val(loss, 'on');
  const after = (kind) => byDate(comms.filter((c) => val(c, 'kind') === kind && (!on || !val(c, 'on') || val(c, 'on') >= on)), 'on');
  const intimations = after('intimation');
  const individual = route === 'localised' || route === 'postHarvest';
  const intim = intimations[0];
  if (!intim) {
    out.push({ id: `${loss.id}-intimation`, level: individual ? 'gap' : 'note', recordIds: [loss.id], text: individual ? 'No loss intimation is recorded. The 2020 guidelines ask for it within 72 hours, through the Crop Insurance App, the helpline, the insurer, the bank or the agriculture office. Record it with its docket number.' : 'No loss intimation is recorded. For a loss counted by the area approach the claim comes from yield data, but a dated intimation still helps.' });
  } else {
    const t = intimationTiming(on, val(intim, 'on'));
    if (t) out.push({ id: `${loss.id}-intimation`, level: individual ? t.level : 'note', recordIds: [loss.id, intim.id], text: `The intimation on ${val(intim, 'on')} ${t.text}.`, calculation: [`${val(intim, 'on')} - ${on} = ${t.days} days`] });
    if (stateOf(intim, 'ref') !== 'value' && !after('acknowledgement').length) out.push({ id: `${loss.id}-docket`, level: 'gap', recordIds: [intim.id], text: 'No docket or ticket number is recorded for the intimation. Ask the channel you used for it; the grievance steps need it.' });
    if (['bank', 'officer'].includes(val(intim, 'channel'))) out.push({ id: `${loss.id}-forwarded`, level: 'note', recordIds: [intim.id], text: 'The intimation was given through the bank or an official. The 2020 guidelines say they forward it to the insurer within 48 hours; ask for the insurer\'s docket number.' });
  }
  if (individual) {
    const surveys = after('survey');
    const intimOn = intim ? val(intim, 'on') : null;
    if (!surveys.length) {
      const due = intimOn ? addDays(intimOn, SURVEY_POINTER_DAYS) : null;
      const passed = due && isIsoDay(today) && today > due;
      out.push({ id: `${loss.id}-survey`, level: passed ? 'check' : 'gap', recordIds: [loss.id], text: passed ? `No field survey is recorded, and the 2020 guidelines' timetable (a loss assessor within 48 hours, the assessment within 10 days of that) ended about ${due}. Ask the insurer or the block agriculture officer, quoting the docket number.` : 'No field survey is recorded yet. Note the date of the visit, who came (by role), and ask for a copy of the assessment.', calculation: due ? [`${intimOn} + ${SURVEY_POINTER_DAYS} days = ${due}`] : [] });
    } else if (!after('surveyReport').length) {
      out.push({ id: `${loss.id}-survey-report`, level: 'gap', recordIds: [surveys[0].id], text: `A survey on ${val(surveys[0], 'on') || 'an unknown date'} is recorded, but no copy of the loss assessment. Ask for one; it is the main record if you disagree with the result.` });
    }
    const report = after('surveyReport')[0];
    const decisions = after('decision');
    if (decisions.length && surveys.length && val(decisions[0], 'on') && val(surveys[0], 'on') && val(decisions[0], 'on') < val(surveys[0], 'on')) {
      out.push({ id: `${loss.id}-order`, level: 'check', recordIds: [decisions[0].id, surveys[0].id], text: 'The claim decision is dated before the survey. Check both dates.' });
    }
    if (report && val(report, 'on') && !decisions.length && !after('payment').length && isIsoDay(today) && daysBetween(val(report, 'on'), today) > PAYMENT_POINTER_DAYS) {
      out.push({ id: `${loss.id}-payment-time`, level: 'note', recordIds: [report.id], text: `No claim decision or payment is recorded ${daysBetween(val(report, 'on'), today)} days after the loss assessment. The 2020 guidelines' table gives 15 days from the assessment report for payment, once the Government's share of the premium subsidy has been received. A grievance can ask for the status.`, calculation: [`${val(report, 'on')} + ${PAYMENT_POINTER_DAYS} days = ${addDays(val(report, 'on'), PAYMENT_POINTER_DAYS)}`] });
    }
    const premium = enrolment ? val(enrolment, 'premiumOn') : null;
    if (enrolment && on) {
      if (!premium) out.push({ id: `${loss.id}-premium`, level: 'gap', recordIds: [enrolment.id], text: 'The date the premium was paid or debited is not known. The 2020 guidelines tie localised cover to premium debited before the peril; the bank passbook entry or receipt shows it.' });
      else if (premium > on) out.push({ id: `${loss.id}-premium`, level: 'check', recordIds: [enrolment.id, loss.id], text: `The premium date (${premium}) is after the loss (${on}). The 2020 guidelines tie localised cover to premium debited before the peril; check the date on the receipt or passbook.` });
    }
  }
  const decision = after('decision').slice(-1)[0];
  const payments = after('payment');
  if (decision && val(decision, 'amount') !== null && payments.length) {
    const paid = payments.filter((p) => val(p, 'amount') !== null).reduce((s, p) => s + val(p, 'amount'), 0);
    if (paid !== val(decision, 'amount')) out.push({ id: `${loss.id}-paid`, level: 'check', recordIds: [decision.id, ...payments.map((p) => p.id)], text: 'The amounts received do not add up to the claim decision you recorded. Ask for the claim calculation.', calculation: [`Decision = ${formatMoney(val(decision, 'amount'))}`, `Received = ${payments.map((p) => formatMoney(val(p, 'amount') ?? 0)).join(' + ')} = ${formatMoney(paid)}`, `Difference = ${formatMoney(val(decision, 'amount') - paid)}`] });
  }
  return out;
}

function grievanceFindings(comms, today) {
  const out = [];
  const grievances = byDate(comms.filter((c) => val(c, 'kind') === 'grievance'), 'on');
  const replies = comms.filter((c) => val(c, 'kind') === 'grievanceReply');
  for (const g of grievances) {
    const forum = val(g, 'forum');
    const reply = replies.find((r) => val(r, 'forum') === forum && (!val(g, 'on') || !val(r, 'on') || val(r, 'on') >= val(g, 'on')));
    const since = val(g, 'on') && isIsoDay(today) ? daysBetween(val(g, 'on'), today) : null;
    if (!reply && since !== null) {
      if (['insurer', 'officer'].includes(forum) && since > OFFICER_DAYS) out.push({ id: `${g.id}-grievance`, level: 'note', recordIds: [g.id], text: `No reply is recorded from ${FORUM_LABEL[forum]} ${since} days after the grievance. The 2020 guidelines give ${OFFICER_DAYS} days for a response; the next step there is the District Level Grievance Redressal Committee.`, calculation: [`${val(g, 'on')} + ${OFFICER_DAYS} days = ${addDays(val(g, 'on'), OFFICER_DAYS)}`] });
      if (forum === 'dgrc' && since > OFFICER_DAYS) out.push({ id: `${g.id}-grievance`, level: 'note', recordIds: [g.id], text: `No decision is recorded from the District Level Grievance Redressal Committee ${since} days after the grievance. The 2020 guidelines say it disposes of a matter within ${DGRC_DAYS} days, and that if it does not take the matter up within ${OFFICER_DAYS} days, it may be raised directly with the State Level Committee.`, calculation: [`${val(g, 'on')} + ${OFFICER_DAYS} days = ${addDays(val(g, 'on'), OFFICER_DAYS)}`, `${val(g, 'on')} + ${DGRC_DAYS} days = ${addDays(val(g, 'on'), DGRC_DAYS)}`] });
    }
    if (reply && forum === 'dgrc' && val(reply, 'on') && !grievances.some((x) => val(x, 'forum') === 'sgrc')) {
      const by = addDays(val(reply, 'on'), SGRC_WITHIN_DAYS);
      out.push({ id: `${g.id}-sgrc`, level: 'note', recordIds: [g.id, reply.id], text: `If you disagree with the District Committee's decision of ${val(reply, 'on')}, the 2020 guidelines say a representation to the State Level Committee is made within ${SGRC_WITHIN_DAYS} days, that is by ${by}.${isIsoDay(today) && today > by ? ' That date has passed; ask the agriculture office what is still possible.' : ''}`, calculation: [`${val(reply, 'on')} + ${SGRC_WITHIN_DAYS} days = ${by}`] });
    }
  }
  return out;
}

export function analyseCropClaim(records, ctx = {}) {
  const today = ctx.today;
  const notifications = records.filter((r) => r.type === 'notification');
  const enrolments = records.filter((r) => r.type === 'enrolment');
  const losses = records.filter((r) => r.type === 'loss');
  const comms = records.filter((r) => r.type === 'communication');
  const out = [...notificationFindings(notifications, today)];
  const matches = new Map();
  for (const e of enrolments) {
    const firstLoss = byDate(losses.filter((l) => norm(val(l, 'crop')) === norm(val(e, 'crop'))), 'on')[0];
    const match = notificationFor(notifications, e, firstLoss ? val(firstLoss, 'on') : today);
    matches.set(e.id, match);
    out.push(...enrolmentFindings(e, match));
  }
  if (losses.length && !enrolments.length) out.push({ id: 'no-enrolment', level: 'gap', text: 'No enrolment is recorded. The application acknowledgement or premium receipt shows the season, crop and insurance unit.' });
  for (const loss of byDate(losses, 'on')) {
    const e = enrolments.find((x) => norm(val(x, 'crop')) === norm(val(loss, 'crop'))) || null;
    if (enrolments.length && !e) out.push({ id: `${loss.id}-crop`, level: 'check', recordIds: [loss.id], text: `The loss is for ${cropLabel(loss)}, but no enrolment for that crop is recorded. Check the crop name on your application.` });
    const m = e ? matches.get(e.id) : null;
    const n = m && m.status === 'ok' ? notificationFor(notifications, e, val(loss, 'on')).notification : null;
    const route = assessmentRoute(loss, n);
    out.push({ id: `${loss.id}-route`, level: route.route === 'unclear' ? 'gap' : 'note', recordIds: [loss.id, ...(n ? [n.id] : [])], text: `${PERIL_LABEL[val(loss, 'peril')] || 'Loss'} on ${val(loss, 'on') || 'an unknown date'}: ${route.text}` });
    out.push(...seasonFindings(loss, n));
    const h = harvestFinding(loss);
    if (h) out.push(h);
    out.push(...processFindings(loss, route.route, comms, e, today));
  }
  out.push(...grievanceFindings(comms, today));
  return out;
}

export default {
  slug: 'crop-insurance-claim-evidence',
  issue: 3166,
  title: 'Crop insurance loss survey and claim grievance evidence',
  summary: 'Record the State notification for your season, your enrolment, each crop loss and every intimation, survey, claim decision and grievance. See whether the crop and area match the notification, whether the loss is assessed for your farm or by the area approach, the 72-hour, 14-day and grievance time pointers from the official guidelines, and a chronology with the evidence still missing.',
  jurisdiction: `India, Pradhan Mantri Fasal Bima Yojana (PMFBY). The scheme pointers come only from the ${GUIDELINES}, read on pmfby.gov.in on 2026-12-11; later amendments were not checked. The crops, insurance units, cut-off and harvest dates and add-on covers for each State, season and year come from the State notification, which you enter.`,
  reviewNote: 'This workspace does not decide whether a claim is payable or how much. A qualified person has not reviewed it. If the notification or the current guidelines cannot be verified, ask the agriculture office or the insurer before relying on any pointer here.',
  intro: [
    'Crop insurance is notified by the State for each season and year, crop by crop and area by area (the insurance unit). Most losses are worked out for the whole insurance unit from crop cutting experiments; some localised and post-harvest losses are assessed for your own farm, if the State notified those covers.',
    'This workspace never asks for bank account numbers, identity numbers, phone numbers or passwords. The official intimation asks for some of these: give them only on the official channel.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the dates and values you entered and the 2020 guidelines. They are preparation aids, not a decision on any claim.',
  sections: [
    { id: 'assessment', title: 'Individual and area-yield assessment', paragraphs: [`From the ${GUIDELINES}:`], items: [
      'Area approach (paras 7.2.1.1, 18.1 and 21.2.1): the scheme works for notified insurance units, such as a village or panchayat for major crops. If the unit\'s actual yield, measured by crop cutting experiments, falls short of the threshold yield, all insured farmers growing that crop in the unit are treated as having a shortfall of similar size.',
      'Localised calamities (para 21.5): hailstorm, landslide, inundation, cloud burst and natural fire from lightning are assessed for the individual farm, if the State notified this add-on cover. Intimation is asked for within 72 hours.',
      'Post-harvest losses (para 21.6): hailstorm, cyclone, cyclonic rain and unseasonal rain damaging a cut crop drying in the field, up to 14 days from harvesting, are assessed for the individual plot, if the State notified the crop for this cover.',
      'When more than 25 per cent of the cropped area is affected by a localised calamity, the guidelines move to an area-based assessment.',
    ] },
    { id: 'grievance', title: 'Grievance steps in the 2020 guidelines', paragraphs: ['Keep the docket or ticket number and the date of each step. The State notifies the names and contacts of its grievance officers.'], items: [
      'The insurer and the taluka or district grievance officer: a response within 7 days (paras 30.2 and 30.6).',
      'District Level Grievance Redressal Committee, headed by the District Collector: disposes of a matter within 15 days (para 30.3).',
      'State Level Grievance Redressal Committee: a representation within 15 days of the District Committee\'s decision, or directly if the District Committee does not take it up within 7 days (paras 30.3 and 30.4).',
      'The PMFBY helpline registers a complaint against a ticket number (para 30.5). CPGRAMS is also listed as a channel (para 30.6.1).',
    ] },
  ],
  provenance: [
    { id: 'notification', label: 'State notification or the crop insurance portal' },
    { id: 'receipt', label: 'Receipt, acknowledgement or passbook' },
    { id: 'message', label: 'Message or letter from the insurer or office' },
    { id: 'own', label: 'Your own note or photo' },
  ],
  sources: [
    { id: 'og', label: GUIDELINES, url: 'https://pmfby.gov.in/pdf/Revamped%20Operational%20Guidelines_17th%20August%202020.pdf', checkedOn: CHECKED, covers: 'Area approach and insurance units (7.2.1), cut-off dates (16), localised calamities with the 72-hour intimation and the timetable for assessment and payment (21.5, Table 10), post-harvest losses up to 14 days (21.6) and grievance redressal (30).' },
    { id: 'pmfby', label: 'Pradhan Mantri Fasal Bima Yojana portal', url: 'https://pmfby.gov.in/', checkedOn: CHECKED, covers: 'The national crop insurance portal, with State notifications, application status and the Krishi Rakshak Portal and Helpline, 14447.' },
    { id: 'dafw', label: 'Department of Agriculture and Farmers Welfare', url: 'https://agriwelfare.gov.in/', checkedOn: CHECKED, covers: 'The Department that runs the scheme. Its site lists the Kisan Call Centre, 1800-180-1551.' },
    { id: 'cpgrams', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'The Government\'s grievance portal, listed among grievance channels in para 30.6.1 of the guidelines.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'Find the State notification', what: 'Find the notification for your State, season and year. Check that your crop is notified for your insurance unit, and whether localised and post-harvest covers are notified.', who: 'Crop insurance portal or State agriculture department', sources: ['pmfby', 'og'] },
    { title: 'Intimate the loss quickly', what: 'For a localised or post-harvest loss, intimate it within 72 hours through the Crop Insurance App, the helpline, the insurer, the bank or the agriculture office, and note the docket number.', who: 'Insurer, through any of these channels', sources: ['og', 'pmfby'] },
    { title: 'Keep the survey record', what: 'Note the date of the field survey and ask for a copy of the loss assessment.', who: 'Insurer and block agriculture officer', sources: ['og'] },
    { title: 'Raise a grievance', what: 'Start with the insurer or the grievance officer, then the District Committee, then the State Committee. Keep each date and reply.', who: 'Grievance officer, DGRC, SGRC', sources: ['og', 'pmfby'] },
    { title: 'Other channels', what: 'CPGRAMS takes grievances about government offices. The Kisan Call Centre answers farming questions.', who: 'CPGRAMS or Kisan Call Centre', sources: ['cpgrams', 'dafw'] },
    { title: 'Free legal help', what: 'A District Legal Services Authority can advise if the grievance steps do not settle it.', who: 'District Legal Services Authority', sources: ['nalsa'] },
  ],
  checklists: [
    { id: 'enrolment', title: 'Enrolment proof', items: ['Application acknowledgement or policy copy showing season, crop, area and insurance unit', 'Premium receipt or the passbook line showing the debit date (cover up the account number on copies)', 'Land or sowing record you used to apply (kept with you, not here)'] },
    { id: 'intimation', title: 'Loss intimation', items: ['Date and hour of the loss, and of the intimation', 'Channel used and the docket or ticket number', 'Dated photos of the field and crop', 'Local news report or weather report for the day'] },
    { id: 'survey', title: 'Survey communication', items: ['Date of the survey visit and the roles of those who came', 'Copy of the loss assessment, or your request for it', 'Claim decision with the calculation, and the amounts received'] },
  ],
  glossary: [
    { term: 'Insurance unit (IU)', also: 'बीमा इकाई', meaning: 'The notified area, such as a village or panchayat, for which yield is measured.' },
    { term: 'Crop cutting experiment (CCE)', also: 'फसल कटाई प्रयोग', meaning: 'Harvesting sample plots to measure the yield of the insurance unit.' },
    { term: 'Area approach', meaning: 'Working out losses for the whole insurance unit from its measured yield, not farm by farm.' },
    { term: 'Localised calamity', also: 'स्थानीय आपदा', meaning: 'Hailstorm, landslide, inundation, cloud burst or natural fire from lightning hitting part of a unit, assessed farm by farm if notified.' },
    { term: 'Loss intimation', also: 'नुकसान की सूचना', meaning: 'Telling the insurer about a loss, with a docket number in return.' },
    { term: 'DGRC and SGRC', meaning: 'District and State Level Grievance Redressal Committees for crop insurance.' },
  ],
  recordTypes: [
    {
      id: 'notification',
      label: 'State notification',
      plural: 'State notifications',
      description: 'One entry per crop and insurance unit, copied from the notification for the season. A later amendment is a new entry with its own issue date.',
      provenance: ['notification', 'own'],
      dates: [{ field: 'issuedOn', label: 'Notification issued' }, { field: 'enrolmentCutoff', label: 'Enrolment cut-off' }, { field: 'harvestBy', label: 'Notified harvest date' }],
      compare: true,
      compareNote: 'Shows how two versions differ, field by field.',
      summary: (r) => `${SEASON_LABEL[val(r, 'season')] || 'Season'} ${val(r, 'seasonYear') || ''}: ${val(r, 'crop') || '?'} in ${val(r, 'area') || '?'}`,
      fields: [
        { id: 'state', label: 'State', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'season', label: 'Season', kind: 'select', options: Object.entries(SEASON_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'seasonYear', label: 'Season year as written (for example 2026 or 2026-27)', kind: 'text', maxLength: 20 },
        { id: 'crop', label: 'Crop', kind: 'text', required: true, maxLength: 60 },
        { id: 'area', label: 'Insurance unit or area as written', kind: 'text', required: true, maxLength: 120 },
        { id: 'issuedOn', label: 'Issued on', kind: 'date', states: ['unknown'] },
        { id: 'enrolmentCutoff', label: 'Enrolment cut-off date', kind: 'date', states: ['unknown'] },
        { id: 'coverFrom', label: 'Cover starts (sowing or as notified)', kind: 'date', states: ['unknown', 'na'] },
        { id: 'harvestBy', label: 'Notified harvest date', kind: 'date', states: ['unknown'] },
        { id: 'localised', label: 'Localised-calamity cover notified?', kind: 'yesno', states: ['unknown'] },
        { id: 'postHarvest', label: 'Post-harvest cover notified for this crop?', kind: 'yesno', states: ['unknown'] },
        { id: 'guidelines', label: 'Operational guidelines it follows', kind: 'select', states: ['unknown'], options: [
          { id: 'og2020', label: 'Revamped Operational Guidelines, 2020' },
          { id: 'later', label: 'A later version' },
        ] },
        { id: 'citation', label: 'Notification number', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'whereRead', label: 'Where you read it', kind: 'select', states: ['unknown'], options: [
          { id: 'portal', label: 'Crop insurance portal' },
          { id: 'stateDept', label: 'State agriculture department' },
          { id: 'gazette', label: 'State Gazette' },
          { id: 'unofficial', label: 'Poster, news or someone\'s word' },
        ] },
        { id: 'lastChecked', label: 'Last checked on', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'enrolment',
      label: 'Enrolment',
      plural: 'enrolments',
      article: 'an',
      description: 'Your application for one crop in one season.',
      provenance: ['receipt', 'notification', 'own'],
      dates: [{ field: 'enrolledOn', label: 'Enrolled' }, { field: 'premiumOn', label: 'Premium paid or debited' }],
      summary: (r) => `${SEASON_LABEL[val(r, 'season')] || 'Season'} ${val(r, 'seasonYear') || ''}: ${val(r, 'crop') || '?'}`,
      fields: [
        { id: 'season', label: 'Season', kind: 'select', options: Object.entries(SEASON_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'seasonYear', label: 'Season year as written on the application', kind: 'text', maxLength: 20 },
        { id: 'crop', label: 'Crop insured', kind: 'text', required: true, maxLength: 60 },
        { id: 'area', label: 'Insurance unit or village on the application', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'insuredArea', label: 'Area insured', kind: 'number', min: 0, unit: 'hectares', states: ['unknown'] },
        { id: 'channel', label: 'How you enrolled', kind: 'select', states: ['unknown'], options: [
          { id: 'loan', label: 'Through the bank with a crop loan' },
          { id: 'bank', label: 'At a bank without a loan' },
          { id: 'csc', label: 'Common Service Centre' },
          { id: 'portal', label: 'Online on the portal' },
          { id: 'agent', label: 'Insurance agent' },
        ] },
        { id: 'enrolledOn', label: 'Enrolled on', kind: 'date', states: ['unknown'] },
        { id: 'premiumOn', label: 'Premium paid or debited on', kind: 'date', states: ['unknown'] },
        { id: 'applicationRef', label: 'Application number (optional)', kind: 'ref', maxLength: 40, states: ['unknown', 'blank'], help: 'Not an account number.' },
      ],
    },
    {
      id: 'loss',
      label: 'Crop loss',
      plural: 'crop losses',
      provenance: ['own', 'message'],
      dates: [{ field: 'on', label: 'Loss' }, { field: 'harvestedOn', label: 'Harvested' }],
      summary: (r) => `${PERIL_LABEL[val(r, 'peril')] || 'Loss'} to ${val(r, 'crop') || 'crop'}`,
      fields: [
        { id: 'crop', label: 'Crop', kind: 'text', required: true, maxLength: 60 },
        { id: 'peril', label: 'What caused it', kind: 'select', states: ['unknown'], options: Object.entries(PERIL_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'stage', label: 'Crop stage', kind: 'select', states: ['unknown'], options: [
          { id: 'standing', label: 'Standing crop' },
          { id: 'harvested', label: 'Cut and drying in the field' },
          { id: 'preventedSowing', label: 'Could not sow' },
        ] },
        { id: 'on', label: 'Date of the loss', kind: 'date', states: ['unknown'] },
        { id: 'harvestedOn', label: 'Date harvested (for a cut crop)', kind: 'date', states: ['na', 'unknown'] },
        { id: 'affectedArea', label: 'Area affected', kind: 'number', min: 0, unit: 'hectares', states: ['unknown'] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'communication',
      label: 'Intimation, survey or claim step',
      plural: 'intimation, survey and claim steps',
      article: 'an',
      description: 'Each contact about the loss: the intimation, the docket, the survey, the assessment copy, the claim decision, payments and grievances.',
      provenance: ['message', 'receipt', 'own'],
      dates: [{ field: 'on', label: 'Step' }],
      summary: (r) => `${COMM_LABEL[val(r, 'kind')] || 'Step'}${val(r, 'forum') ? ` (${FORUM_LABEL[val(r, 'forum')]})` : ''}`,
      fields: [
        { id: 'kind', label: 'What happened', kind: 'select', options: Object.entries(COMM_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'channel', label: 'Channel', kind: 'select', states: ['unknown', 'na'], options: [
          { id: 'app', label: 'Crop Insurance App' },
          { id: 'helpline', label: 'Helpline' },
          { id: 'insurer', label: 'Insurer directly' },
          { id: 'bank', label: 'Bank branch' },
          { id: 'officer', label: 'Agriculture or district official' },
          { id: 'visit', label: 'Field visit' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'forum', label: 'For a grievance or reply: where', kind: 'select', states: ['na'], options: Object.entries(FORUM_LABEL).map(([id, label]) => ({ id, label: label[0].toUpperCase() + label.slice(1) })) },
        { id: 'ref', label: 'Docket, ticket or reference number', kind: 'ref', maxLength: 60, states: ['unknown', 'blank', 'na'] },
        { id: 'amount', label: 'Amount (for a claim decision or payment)', kind: 'money', states: ['na', 'unknown'] },
        { id: 'summary', label: 'What it said, in a line', kind: 'text', maxLength: 200, states: ['unknown', 'na'] },
      ],
    },
  ],
  analyse: analyseCropClaim,
  example: {
    title: 'an invented Kharif hailstorm loss with an amended notification, a late-looking intimation and no survey',
    today: '2026-12-11',
    records: [
      { type: 'notification', provenance: 'notification', values: { state: 'Example State', season: 'kharif', seasonYear: '2026', crop: 'Paddy', area: 'Example Panchayat', issuedOn: '2026-04-10', enrolmentCutoff: '2026-07-15', coverFrom: '2026-06-15', harvestBy: '2026-10-31', localised: 'yes', postHarvest: 'yes', guidelines: 'og2020', citation: 'EX-AGRI-7/2026', whereRead: 'portal', lastChecked: '2026-11-20' } },
      { type: 'notification', provenance: 'notification', values: { state: 'Example State', season: 'kharif', seasonYear: '2026', crop: 'Paddy', area: 'Example Panchayat', issuedOn: '2026-07-10', enrolmentCutoff: '2026-07-31', coverFrom: '2026-06-15', harvestBy: '2026-10-31', localised: 'yes', postHarvest: 'yes', guidelines: 'og2020', citation: 'EX-AGRI-7A/2026', whereRead: 'portal', lastChecked: '2026-11-20' } },
      { type: 'enrolment', provenance: 'receipt', values: { season: 'kharif', seasonYear: '2026', crop: 'Paddy', area: 'Example Panchayat', insuredArea: '1.2', channel: 'csc', enrolledOn: '2026-07-22', premiumOn: '2026-07-22', applicationRef: { state: 'blank' } } },
      { type: 'loss', provenance: 'own', values: { crop: 'Paddy', peril: 'hailstorm', stage: 'standing', on: '2026-09-14', harvestedOn: { state: 'na' }, affectedArea: '0.8' } },
      { type: 'communication', provenance: 'own', values: { kind: 'intimation', on: '2026-09-17', channel: 'bank', forum: { state: 'na' }, ref: { state: 'blank' }, amount: { state: 'na' }, summary: 'Told the branch about hail damage' } },
      { type: 'communication', provenance: 'receipt', values: { kind: 'grievance', on: '2026-10-20', channel: 'helpline', forum: 'insurer', ref: 'EX-TKT-0042', amount: { state: 'na' }, summary: 'Asked when the survey will happen' } },
    ],
  },
};
