import { isOfficialSource } from './correctionBannerService.js';

export const REPORT_TYPES = [
  { id: 'agent', label: 'Someone posing as a service agent or official' },
  { id: 'payment', label: 'Suspicious payment request' },
  { id: 'link', label: 'Fake website, app or link' },
];

export const HELPLINE = '1930';
export const EMERGENCY = '112';
/** Share of words two descriptions must have in common to be grouped. */
export const SIMILARITY = 0.6;

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const dayOk = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const SENSITIVE = [
  /(?:\d[\s-]?){10,}/, // card, account, Aadhaar or phone numbers
  /\b[A-Z]{5}\d{4}[A-Z]\b/i, // PAN
  /\b(?:otp|pin|cvv|mpin|password)\b\s*(?:is|was|:|=)\s*\S+/i,
];

const URGENT = [
  { pattern: /\b(?:kill|hurt|attack|weapon|kidnap)/i, reason: 'physical threat', call: EMERGENCY },
  { pattern: /\b(?:digital arrest|blackmail|leak (?:my|the) (?:photo|video))/i, reason: 'threat or blackmail', call: HELPLINE },
  { pattern: /\b(?:money (?:was )?(?:taken|debited|lost)|i (?:paid|sent|transferred))/i, reason: 'money already moved', call: HELPLINE },
];

/** Keyword hints only. A report that matches nothing may still be urgent. */
export function urgencyOf(details) {
  return URGENT.filter((rule) => rule.pattern.test(text(details))).map(({ reason, call }) => ({ reason, call }));
}

export function validateReport(report = {}, today) {
  const errors = [];
  if (!REPORT_TYPES.some((type) => type.id === report.type)) errors.push('Choose the report type.');
  if (!dayOk(report.date)) errors.push('Give the date it happened.');
  else if (report.date > today) errors.push('The date cannot be in the future.');
  if (!text(report.details)) errors.push('Describe what happened.');
  if ([report.details, report.evidence].some((value) => SENSITIVE.some((pattern) => pattern.test(text(value))))) {
    errors.push('Remove ID, card, account or phone numbers, codes and passwords.');
  }
  return { ok: errors.length === 0, errors };
}

const words = (value) => new Set(text(value).toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) || []);

export function similarity(a, b) {
  const left = words(a);
  const right = words(b);
  const shared = [...left].filter((word) => right.has(word)).length;
  const total = left.size + right.size - shared;
  return total ? shared / total : 0;
}

/** Groups likely duplicates: same type and mostly the same words. Nothing is merged or deleted. */
export function groupReports(reports = []) {
  const groups = [];
  reports.forEach((report) => {
    const group = groups.find(
      (item) => item.type === report.type && similarity(item.reports[0].details, report.details) >= SIMILARITY
    );
    if (group) group.reports.push(report);
    else groups.push({ type: report.type, reports: [report] });
  });
  return groups;
}

export function draftText(report) {
  return [
    'Scam or impersonation report (draft)',
    `Type: ${REPORT_TYPES.find((type) => type.id === report.type)?.label}`,
    `Date: ${report.date}`,
    `What happened: ${text(report.details)}`,
    `Evidence I hold: ${text(report.evidence) || 'none listed'}`,
  ].join('\n');
}

/**
 * Only reviewed, sourced and unexpired advisories are published. Advisories that share an identifier
 * but differ are all withheld.
 */
export function publishedAdvisories(advisories = [], today) {
  const complete = advisories.filter(
    (item) =>
      text(item.id) &&
      text(item.title) &&
      text(item.advice) &&
      text(item.reviewedBy) &&
      isOfficialSource(item.sourceUrl) &&
      dayOk(item.reviewedOn) &&
      dayOk(item.expiresOn) &&
      item.reviewedOn <= today &&
      item.expiresOn >= today
  );
  return complete.filter((item) =>
    advisories.every(
      (other) =>
        other === item ||
        other.id !== item.id ||
        (other.advice === item.advice && other.sourceUrl === item.sourceUrl)
    )
  ).filter((item, index, list) => list.findIndex((other) => other.id === item.id) === index);
}
