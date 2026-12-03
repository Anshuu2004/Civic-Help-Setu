export const DEFAULT_FRESHNESS_POLICY = Object.freeze({
  freshMaxDays: 30,
  agingMaxDays: 90
});

export const FRESHNESS_STATUSES = Object.freeze({
  FRESH: {
    id: 'FRESH',
    label: 'Recently reviewed',
    isOverdue: false,
    isInaccurate: false,
    description: 'Reviewed within the configured freshness window.'
  },
  DUE_SOON: {
    id: 'DUE_SOON',
    label: 'Review due soon',
    isOverdue: false,
    isInaccurate: false,
    description: 'Approaching the scheduled review threshold.'
  },
  OVERDUE_REVIEW: {
    id: 'OVERDUE_REVIEW',
    label: 'Review overdue',
    isOverdue: true,
    isInaccurate: false,
    description: 'Scheduled review window has passed; this does not mean the guidance is confirmed inaccurate.'
  },
  CONFIRMED_INACCURATE: {
    id: 'CONFIRMED_INACCURATE',
    label: 'Confirmed inaccuracy',
    isOverdue: false,
    isInaccurate: true,
    description: 'Maintainers confirmed an inaccuracy in this record; check the official source.'
  },
  MISSING_DATE: {
    id: 'MISSING_DATE',
    label: 'Review date not recorded',
    isOverdue: false,
    isInaccurate: false,
    description: 'No review date is recorded for this entry.'
  }
});

const MS_PER_DAY = 86_400_000;

/**
 * Parses a YYYY-MM-DD string or ISO timestamp into a UTC midnight epoch (ms)
 * so boundary comparisons are deterministic across local timezones.
 */
export function parseUtcDateOnly(input) {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcMs = Date.UTC(year, month - 1, day);
    const check = new Date(utcMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utcMs;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

export function formatUtcDateIso(utcMs) {
  if (typeof utcMs !== 'number' || Number.isNaN(utcMs)) return null;
  return new Date(utcMs).toISOString().slice(0, 10);
}

/**
 * Reads recorded review metadata without mutating the service or
 * inventing a review date on page visits.
 */
export function resolveRecordedReviewDate(service) {
  if (!service || typeof service !== 'object') return null;

  const candidates = [];
  if (typeof service.lastReviewedAt === 'string' && service.lastReviewedAt.trim()) {
    candidates.push(service.lastReviewedAt.trim());
  }
  if (typeof service.reviewDate === 'string' && service.reviewDate.trim()) {
    candidates.push(service.reviewDate.trim());
  }
  if (typeof service.lastVerified === 'string' && service.lastVerified.trim()) {
    candidates.push(service.lastVerified.trim());
  }
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src.lastVerified === 'string' && src.lastVerified.trim()) {
        candidates.push(src.lastVerified.trim());
      }
    }
  }

  let latestMs = null;
  for (const raw of candidates) {
    const utcMs = parseUtcDateOnly(raw);
    if (utcMs !== null && (latestMs === null || utcMs > latestMs)) {
      latestMs = utcMs;
    }
  }
  return latestMs !== null ? formatUtcDateIso(latestMs) : null;
}

export function evaluateContentFreshness(service, options = {}) {
  const policy = {
    freshMaxDays: Number.isFinite(options.policy?.freshMaxDays)
      ? options.policy.freshMaxDays
      : DEFAULT_FRESHNESS_POLICY.freshMaxDays,
    agingMaxDays: Number.isFinite(options.policy?.agingMaxDays)
      ? options.policy.agingMaxDays
      : DEFAULT_FRESHNESS_POLICY.agingMaxDays
  };

  const nowMs = parseUtcDateOnly(options.now ?? new Date());
  const lastReviewedDate = resolveRecordedReviewDate(service);
  const reviewedMs = lastReviewedDate ? parseUtcDateOnly(lastReviewedDate) : null;
  const ageDays =
    reviewedMs !== null && nowMs !== null
      ? Math.floor((nowMs - reviewedMs) / MS_PER_DAY)
      : null;

  const isConfirmedInaccurate =
    service?.confirmedInaccurate === true ||
    service?.accuracyStatus === 'confirmed_inaccurate';

  if (isConfirmedInaccurate) {
    return {
      status: FRESHNESS_STATUSES.CONFIRMED_INACCURATE,
      lastReviewedDate,
      ageDays,
      policy
    };
  }

  if (reviewedMs === null || ageDays === null) {
    return {
      status: FRESHNESS_STATUSES.MISSING_DATE,
      lastReviewedDate: null,
      ageDays: null,
      policy
    };
  }

  if (ageDays <= policy.freshMaxDays) {
    return {
      status: FRESHNESS_STATUSES.FRESH,
      lastReviewedDate,
      ageDays,
      policy
    };
  }

  if (ageDays <= policy.agingMaxDays) {
    return {
      status: FRESHNESS_STATUSES.DUE_SOON,
      lastReviewedDate,
      ageDays,
      policy
    };
  }

  return {
    status: FRESHNESS_STATUSES.OVERDUE_REVIEW,
    lastReviewedDate,
    ageDays,
    policy
  };
}
