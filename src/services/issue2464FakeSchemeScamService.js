/**
 * Fake free laptop / phone / scooty scheme and registration-scam guide and message checker (#2464).
 *
 * Pure and dependency-free apart from the #2356 anti-fraud helpers, which are imported, not copied: the fee, OTP/Aadhaar,
 * guaranteed-award, pressure, chat-app and link rules in assessFraudRisk, the sensitive-identifier detector, the strict date
 * parser and the 30-day freshness limit. This module adds only rules specific to free-asset offers and decides which researched
 * records may be shown as current.
 *
 * The checker never says a message is genuine. A message that trips no rule gets "no rule fired", which is not proof. Nothing is
 * stored or sent anywhere, and the text a person pastes is never echoed back or kept in a result: results carry rule codes,
 * record ids and link hosts only.
 */
import {
  DEFAULT_OFFICIAL_DOMAINS,
  MAX_VERIFICATION_AGE_DAYS,
  assessFraudRisk,
  findSensitiveIdentifiers,
  istDay,
  parseDay,
} from './issue2356ScholarshipAlertService.js';
import { OFFICIAL_CHANNELS, SCAM_PATTERN_RECORDS } from '../data/issue2464FakeSchemeScamData.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A record published longer ago than this is marked as an older item. It can still be current: it describes a recurring pattern. */
export const OLDER_ITEM_DAYS = 365;

export const RECORD_STATUS = Object.freeze({
  CURRENT: 'current',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
  INVALID: 'invalid',
});

const dayNumber = (day) => Math.round(new Date(`${day}T00:00:00Z`).getTime() / DAY_MS);
const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

const isHttpsUrl = (value) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

const hostOf = (value) => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
};

const isOfficialHost = (host, officialDomains) => officialDomains.some((d) => host === d || host.endsWith(`.${d}`));

// ---------------------------------------------------------------- records

/**
 * Decides how one researched record or channel may be shown on `now`. Anything not read in full from its source is
 * `unverified`; a missing/non-https/non-official source or bad dates is `invalid`; a verification older than the limit is
 * `stale`. Only `current` may be presented as current. Items published over a year ago also get the reason `older_item`.
 */
export function evaluateRecord(record, now, { maxVerificationAgeDays = MAX_VERIFICATION_AGE_DAYS, officialDomains = DEFAULT_OFFICIAL_DOMAINS } = {}) {
  const today = istDay(now);
  const reasons = [];
  const result = (status) => ({ id: record.id, status, reasons, showAsCurrent: status === RECORD_STATUS.CURRENT });

  if (record.verificationStatus !== 'verified_from_fetched_text') {
    reasons.push(record.verificationStatus === 'translation_only' ? 'read_through_translation_only' : 'source_not_read');
    return result(RECORD_STATUS.UNVERIFIED);
  }
  if (!record.sourceUrl) reasons.push('missing_source');
  else if (!isHttpsUrl(record.sourceUrl)) reasons.push('source_not_https');
  else if (!isOfficialHost(hostOf(record.sourceUrl), officialDomains)) reasons.push('source_not_official_domain');
  if (!record.quote) reasons.push('missing_quote');
  if (!record.locator) reasons.push('missing_locator');
  const verified = parseDay(record.lastVerifiedOn);
  if (!verified) reasons.push('missing_or_invalid_last_verified_date');
  else if (verified > today) reasons.push('verified_in_future');
  if (record.publishedOn == null) {
    if (!record.publishedBasis) reasons.push('missing_published_date_and_basis');
  } else {
    const published = parseDay(record.publishedOn);
    if (!published) reasons.push('invalid_published_date');
    else if (published > today) reasons.push('published_in_future');
    else if (verified && verified < published) reasons.push('verified_before_published');
  }
  if (reasons.length) return result(RECORD_STATUS.INVALID);

  if (daysBetween(verified, today) > maxVerificationAgeDays) {
    reasons.push('verification_too_old');
    return result(RECORD_STATUS.STALE);
  }
  if (record.publishedOn && daysBetween(record.publishedOn, today) > OLDER_ITEM_DAYS) reasons.push('older_item');
  return result(RECORD_STATUS.CURRENT);
}

/**
 * Splits the researched scam records into those that may be shown as current and those withheld, each with reasons.
 * Optional filter: `kind`.
 */
export function listScamRecords(now, { kind, records = SCAM_PATTERN_RECORDS } = {}, options = {}) {
  const current = [];
  const withheld = [];
  for (const record of records) {
    if (kind && record.kind !== kind) continue;
    const evaluation = evaluateRecord(record, now, options);
    (evaluation.showAsCurrent ? current : withheld).push({ record, evaluation });
  }
  return { current, withheld };
}

/** Official channels that may be shown, with the reason any other is held back. A held-back channel is never given as a contact. */
export function listOfficialChannels(now, options = {}) {
  const shown = [];
  const withheld = [];
  for (const channel of OFFICIAL_CHANNELS) {
    const evaluation = evaluateRecord(channel, now, options);
    (evaluation.showAsCurrent ? shown : withheld).push({ channel, evaluation });
  }
  return { shown, withheld };
}

// ---------------------------------------------------------------- checker

const URL_RE = /\bhttps?:\/\/[^\s<>"')]+|\bwww\.[^\s<>"')]+/gi;
const normaliseName = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Link-like strings found in free text, trailing punctuation removed. */
export function extractLinks(text) {
  if (typeof text !== 'string') return [];
  const found = text.match(URL_RE) || [];
  return [...new Set(found.map((l) => l.replace(/[.,;:!?]+$/, '')))];
}

const toUrl = (link) => (/^https?:\/\//i.test(link) ? link : `http://${link}`);

const OWN_TEXT_RULES = Object.freeze([
  {
    code: 'free_asset_offer',
    severity: 'medium',
    re: /\bfree\s+(laptops?|smart\s?phones?|mobiles?|phones?|tablets?|scooty|scooties|scooters?|bicycles?|cycles?)\b|\b(laptop|scooty|scooter|smart\s?phone|mobile)\s+(scheme|yojana)\b/i,
    reason: 'Offers a free laptop, phone, scooty or similar item. PIB has denied several such central-government offers; genuine state schemes exist but are announced on that state\'s own official site.',
  },
  {
    code: 'personal_details_request',
    severity: 'medium',
    re: /\b(share|send|enter|fill|submit|upload)\b[^.]{0,40}\b(personal details|your details|name,? address|documents?|photos?|selfie|bank details)\b/i,
    reason: 'Asks you to hand over personal details or documents. PIB says such messages are often attempts to collect personal or financial information.',
  },
  {
    code: 'forward_chain',
    severity: 'medium',
    re: /\b(forward|share)\b[^.]{0,30}\b(to|with)\b[^.]{0,20}\b(\d+|ten|five|all)\b[^.]{0,20}\b(friends|groups|contacts|people)\b/i,
    reason: 'Asks you to forward the message to many people, a common chain-message trick.',
  },
  {
    code: 'fake_approval_letter',
    severity: 'high',
    re: /\b(approval|sanction|selection)\s+letter\b[^.]{0,60}\b(fee|pay|payment|deposit)\b|\b(fee|pay|payment|deposit)\b[^.]{0,60}\b(approval|sanction|selection)\s+letter\b/i,
    reason: 'Links an approval or selection letter to a payment. PIB has warned of fake approval letters sent to collect a registration fee.',
  },
]);

const LOOKALIKE_RE = /(gov|pib|myscheme|sarkari|yojana|scheme|digital[-\s]?india)/i;

const deniedNames = (records) =>
  records
    .filter((r) => r.verificationStatus === 'verified_from_fetched_text' && r.kind !== 'registration_fee_scam')
    .flatMap((r) => r.claimedSchemeNames.map((name) => ({ name: normaliseName(name), recordId: r.id })));

/**
 * Checks pasted message text and/or links against the deterministic rules. Returns rule codes, matched record ids, link hosts
 * and next steps. It never returns the input text and never reports "safe".
 *
 * `level` is `high`, `medium` or `none`. `none` only means no rule fired.
 */
export function checkMessage(input, { officialDomains = DEFAULT_OFFICIAL_DOMAINS, records = SCAM_PATTERN_RECORDS } = {}) {
  const text = typeof input?.text === 'string' ? input.text : '';
  const links = [...new Set([...(Array.isArray(input?.links) ? input.links.filter((l) => typeof l === 'string' && l.trim()) : []), ...extractLinks(text)])];
  const flags = [];
  const seen = new Set();
  const add = (flag, origin) => {
    const key = `${flag.code}|${flag.reason}`;
    if (seen.has(key)) return;
    seen.add(key);
    flags.push({ code: flag.code, severity: flag.severity, reason: flag.reason, origin });
  };

  // Reused #2356 rules: text rules first (summary carries the pasted text), then one pass per link.
  for (const f of assessFraudRisk({ summary: text }, { officialDomains }).flags) add(f, 'issue2356');
  const linkInfo = links.map((link) => {
    const url = toUrl(link);
    const host = hostOf(url);
    const official = Boolean(host) && isOfficialHost(host, officialDomains);
    for (const f of assessFraudRisk({ sourceUrl: url }, { officialDomains }).flags) add(f, 'issue2356');
    if (host && !official && LOOKALIKE_RE.test(host)) {
      add({ code: 'lookalike_government_domain', severity: 'high', reason: `Host ${host} uses government-style words but is not on the official domain list.` }, 'issue2464');
    }
    return { host, official, https: /^https:/i.test(link) };
  });

  for (const rule of OWN_TEXT_RULES) {
    if (rule.re.test(text)) add(rule, 'issue2464');
  }

  const normalised = normaliseName(text);
  const matched = new Map();
  for (const { name, recordId } of deniedNames(records)) {
    if (name && normalised.includes(name)) matched.set(recordId, true);
  }
  if (matched.size) {
    add({ code: 'matches_officially_denied_scheme_name', severity: 'high', reason: 'The message names a scheme that an official PIB fact check has denied.' }, 'issue2464');
  }
  const matchedRecordIds = [...matched.keys()].sort();

  const privacyWarnings = findSensitiveIdentifiers(text).length
    ? ['The text you checked looks like it contains a personal identifier (Aadhaar, phone, e-mail, account number, OTP or similar). Do not paste or share these anywhere. This tool did not keep or return the text.']
    : [];

  const level = flags.some((f) => f.severity === 'high') ? 'high' : flags.length ? 'medium' : 'none';
  const nextSteps = [
    'Do not click the link, pay any fee, or share an OTP, password, Aadhaar or bank details.',
    'Look the scheme up on myscheme.gov.in or the relevant state government site you type in yourself.',
  ];
  if (level !== 'none') {
    nextSteps.push('Send the message to PIB Fact Check, and if money was lost report it at once to the National Helpline 1930 and cybercrime.gov.in.');
  }
  const notice = level === 'none'
    ? 'No rule fired. That is not proof the message is genuine: verify it on the official site before acting.'
    : level === 'medium'
      ? 'Some scam signs found. Treat as unverified until confirmed on an official site.'
      : 'Strong scam signs found. Do not act on this message.';
  return { level, flags, matchedRecordIds, links: linkInfo, privacyWarnings, nextSteps, notice };
}

// ---------------------------------------------------------------- report workflow and printable guide

/** Plain steps for reporting a scam, built only from official channels that may be shown on `now`. */
export function reportWorkflow(now, options = {}) {
  const { shown, withheld } = listOfficialChannels(now, options);
  const byId = Object.fromEntries(shown.map(({ channel }) => [channel.id, channel]));
  const steps = [];
  if (byId['pib-fact-check']) {
    const d = byId['pib-fact-check'].details;
    steps.push({ id: 'ask-pib-fact-check', text: `To have a suspicious message checked, send it to PIB Fact Check on WhatsApp ${d.whatsapp} or e-mail ${d.email}.`, sourceUrl: byId['pib-fact-check'].sourceUrl });
  }
  if (byId['cybercrime-portal-and-1930']) {
    const d = byId['cybercrime-portal-and-1930'].details;
    steps.push({ id: 'report-cyber-crime', text: `Report cyber crime at ${d.portal}. If money was lost to online fraud, call the National Helpline ${d.helpline} first, then finish the complaint on the portal.`, sourceUrl: byId['cybercrime-portal-and-1930'].sourceUrl });
  }
  if (byId['myscheme-verify']) {
    steps.push({ id: 'verify-scheme', text: 'Check whether a scheme exists on myscheme.gov.in. If it is not there, ask the department named in the message through its official website.', sourceUrl: byId['myscheme-verify'].sourceUrl });
  }
  return { steps, withheld: withheld.map(({ channel, evaluation }) => ({ id: channel.id, reasons: evaluation.reasons })) };
}

/** Plain-text guide for printing or sharing. Only records that are current appear as current facts. */
export function printableGuide(now, options = {}) {
  const { current, withheld } = listScamRecords(now, {}, options);
  const lines = [
    'FAKE FREE LAPTOP / PHONE / SCOOTY OFFERS: WHAT OFFICIAL SOURCES HAVE SAID',
    `Checked on ${istDay(now)} (India date). Facts are from the pages named below; this is not a list of every scam.`,
    '',
    'Never: pay a fee to "register", open an unknown link, or give an OTP, password, Aadhaar or bank details. No agent is needed to apply for a genuine scheme.',
    '',
    'OFFICIAL DENIALS AND WARNINGS',
  ];
  for (const { record, evaluation } of current) {
    lines.push(`- ${record.claim}`, `  Official position: ${record.officialVerdict}`, `  Source: ${record.issuer}, ${record.publishedOn}. ${record.sourceUrl}`);
    if (evaluation.reasons.includes('older_item')) lines.push('  Note: older item; shows a recurring pattern, not a current offer.');
  }
  if (withheld.length) {
    lines.push('', 'NOT SHOWN AS FACT (could not be confirmed from the source text)');
    for (const { record, evaluation } of withheld) lines.push(`- ${record.id}: ${evaluation.reasons.join(', ')}`);
  }
  const { steps } = reportWorkflow(now, options);
  lines.push('', 'IF YOU RECEIVED OR FELL FOR ONE', ...steps.map((s, i) => `${i + 1}. ${s.text}`));
  return lines.join('\n');
}
