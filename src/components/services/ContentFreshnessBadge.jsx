import { evaluateContentFreshness } from '../../services/contentFreshnessBadgeService';

const STATUS_STYLE_MAP = {
  FRESH: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  DUE_SOON: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  OVERDUE_REVIEW: 'border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-700 dark:bg-orange-950/40 dark:text-orange-200',
  CONFIRMED_INACCURATE: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200',
  MISSING_DATE: 'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
};

export default function ContentFreshnessBadge({ service, policy, now }) {
  if (!service) return null;

  const { status, lastReviewedDate } = evaluateContentFreshness(service, { policy, now });
  const styleClass = STATUS_STYLE_MAP[status.id] || STATUS_STYLE_MAP.MISSING_DATE;

  return (
    <div
      role="status"
      aria-label={`Content freshness: ${status.label}. Last reviewed: ${lastReviewedDate || 'not recorded'}.`}
      title={status.description}
      className={`inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${styleClass}`}
    >
      <span className="font-semibold">{status.label}</span>
      <span aria-hidden="true">·</span>
      <span>
        Last reviewed:{' '}
        <time dateTime={lastReviewedDate || undefined}>
          {lastReviewedDate || 'Not recorded'}
        </time>
      </span>
    </div>
  );
}
