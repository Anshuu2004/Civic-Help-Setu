const RTI_SOURCE = {
  name: 'Right to Information Act, 2005 (Central Information Commission copy)',
  url: 'https://cic.gov.in/sites/default/files/RTI-Act_English.pdf',
};

/**
 * `checkedOn` is the date the period was last compared with the source. A rule with no date, or
 * one older than RECHECK_AFTER_DAYS, is shown with a warning.
 */
export const DEADLINE_RULES = [
  {
    id: 'rti-reply',
    title: 'Reply to an RTI request',
    days: 30,
    startsOn: 'the day the request is received by the Public Information Officer',
    citation: 'Section 7(1)',
    source: RTI_SOURCE,
    checkedOn: '2026-11-30',
    caveats: [
      'A request concerning life or liberty has a 48 hour limit instead.',
      'Time between a further fee notice and payment is not counted.',
      'Transfers and third party notices can change the period.',
    ],
  },
  {
    id: 'rti-first-appeal',
    title: 'File an RTI first appeal',
    days: 30,
    startsOn: 'the day the reply period ends or the decision is received',
    citation: 'Section 19(1)',
    source: RTI_SOURCE,
    checkedOn: '2026-11-30',
    caveats: ['A late appeal may be admitted if there was sufficient cause.'],
  },
  {
    id: 'rti-second-appeal',
    title: 'File an RTI second appeal',
    days: 90,
    startsOn: 'the day the first appeal decision should have been made or was received',
    citation: 'Section 19(3)',
    source: RTI_SOURCE,
    checkedOn: '2026-11-30',
    caveats: ['A late appeal may be admitted if there was sufficient cause.'],
  },
];

export const MAX_GRACE_DAYS = 365;
export const RECHECK_AFTER_DAYS = 365;
const DAY = 86400000;

export function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value) ? null : date;
}

const format = (date) => date.toISOString().slice(0, 10);
const addDays = (date, days) => new Date(date.getTime() + days * DAY);

export function parseHolidays(text = '') {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  return {
    holidays: parts.filter((part) => parseDay(part)),
    invalid: parts.filter((part) => !parseDay(part)),
  };
}

const nextOpenDay = (date, holidays) => {
  let next = date;
  while (next.getUTCDay() === 0 || holidays.includes(format(next))) next = addDays(next, 1);
  return next;
};

/**
 * Counts calendar days, leaving out the start day. The date is never moved silently: when it falls
 * on a Sunday or a listed holiday, a warning and the next open day are returned beside it.
 */
export function calculateDeadline(
  ruleId,
  { startDate, holidays = [], graceDays = 0, today = format(new Date()) } = {}
) {
  const rule = DEADLINE_RULES.find((item) => item.id === ruleId);
  if (!rule) return { ok: false, error: 'Unknown rule.' };
  const start = parseDay(startDate);
  if (!start) return { ok: false, error: 'Enter a real start date.' };
  const grace = Number(graceDays);
  if (!Number.isInteger(grace) || grace < 0 || grace > MAX_GRACE_DAYS) {
    return { ok: false, error: `Grace days must be a whole number from 0 to ${MAX_GRACE_DAYS}.` };
  }

  const due = addDays(start, rule.days + grace);
  const warnings = [...rule.caveats];
  const outdated =
    !rule.checkedOn || parseDay(today) - parseDay(rule.checkedOn) > RECHECK_AFTER_DAYS * DAY;
  if (outdated) {
    warnings.unshift('This rule has not been checked against its source recently. Read the source first.');
  }
  const closed = due.getUTCDay() === 0 || holidays.includes(format(due));
  if (closed) {
    warnings.unshift(
      'The date falls on a Sunday or a listed holiday. Whether it moves depends on the office, so submit earlier.'
    );
  }

  return {
    ok: true,
    rule,
    dueDate: format(due),
    nextOpenDay: closed ? format(nextOpenDay(due, holidays)) : null,
    ambiguous: closed || outdated,
    assumptions: [
      `Start: ${format(start)}, taken to be ${rule.startsOn}.`,
      `${rule.days} calendar days, not counting the start day.`,
      grace ? `${grace} extra grace day(s) added by you; the rule itself does not give them.` : 'No grace days.',
      holidays.length ? `${holidays.length} holiday(s) entered by you.` : 'No local holidays entered.',
    ],
    warnings,
  };
}
