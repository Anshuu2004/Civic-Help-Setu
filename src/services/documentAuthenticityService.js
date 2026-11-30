import { isOfficialSource } from './correctionBannerService.js';

export const REVIEW_DAYS = 180;
export const CYBERCRIME_PORTAL = 'https://cybercrime.gov.in/';
export const CYBERCRIME_HELPLINE = '1930';

export const WARNINGS = [
  'Never share an OTP, password or PIN with anyone who offers to verify a document.',
  'Type the address yourself or use the official link. Do not trust a link sent in a message.',
  'A website or agent asking for payment outside the official portal is a reason to stop.',
];

export const STATUS_TEXT = {
  ok: 'Link reviewed',
  stale: 'Needs a recheck: the last review is too old',
  missing: 'No official channel is recorded',
  conflicting: 'Records disagree about the official site, so no link is shown',
  invalid: 'The record is incomplete or does not point to a government domain, so no link is shown',
};

const DAY = 86400000;
const text = (value) => (typeof value === 'string' ? value.trim() : '');

const dayOf = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return Number.NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return Number.NaN;
  return time / DAY;
};

export function isValidRecord(record, today) {
  const checked = dayOf(record?.checkedOn);
  return Boolean(
    text(record?.document) && text(record?.authority) && isOfficialSource(record?.url) && checked <= dayOf(today)
  );
}

/**
 * What may be shown for one kind of document. A link is returned only when every record for it is
 * valid and they all point to the same site.
 */
export function channelFor(records, document, today) {
  const wanted = text(document).toLowerCase();
  const matches = records.filter((record) => text(record.document).toLowerCase() === wanted);
  if (!matches.length) return { status: 'missing' };
  if (!matches.every((record) => isValidRecord(record, today))) return { status: 'invalid' };
  if (new Set(matches.map((record) => new URL(record.url).hostname)).size > 1) return { status: 'conflicting' };
  const record = matches.reduce((a, b) => (b.checkedOn > a.checkedOn ? b : a));
  const status = dayOf(today) - dayOf(record.checkedOn) > REVIEW_DAYS ? 'stale' : 'ok';
  return { status, record };
}

export const SCAM_TYPES = [
  { id: 'agent', label: 'Someone claiming to be an agent or official' },
  { id: 'site', label: 'A fake website or app' },
  { id: 'payment', label: 'An unexpected payment request' },
  { id: 'forged', label: 'A document that appears forged' },
];

// Ten or more digits (spaces or hyphens allowed), a PAN, or a code or password written out.
const SENSITIVE =
  /(?:\d[ -]?){10,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b(?:otp|pin|password)\b\s*(?:is|was|:|=)\s*\S+/i;

/** A local draft the resident copies into the official reporting channel. Nothing is sent. */
export function scamReport({ type, when, details } = {}, today) {
  const errors = [];
  const kind = SCAM_TYPES.find((item) => item.id === type);
  if (!kind) errors.push('Choose what happened.');
  if (!(dayOf(when) <= dayOf(today))) errors.push('Give the date it happened, not a future date.');
  if (!text(details)) errors.push('Describe what happened.');
  else if (SENSITIVE.test(details)) {
    errors.push('Remove ID numbers, account or phone numbers, codes and passwords from the description.');
  }
  if (errors.length) return { ok: false, errors };
  const lines = ['Suspected document scam', `Type: ${kind.label}`, `Date: ${when}`, `What happened: ${text(details)}`];
  return { ok: true, errors, text: lines.join('\n') };
}
