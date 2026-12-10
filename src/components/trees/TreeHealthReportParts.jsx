/**
 * Small presentational pieces shared by the tree-health reporting page (#2747): status and
 * priority badges, list states and a case card. No business rules: the server decides.
 */
import { AlertTriangle, Inbox, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { osmLink } from '../../services/treeHealthReportsApi.js';

const treeReportPanelStyle = {
  padding: '1rem 1.1rem',
  border: '1px solid var(--border-main)',
  borderRadius: '0.85rem',
  background: 'var(--surface-raised, var(--glass-bg))',
};

const TIER_COLORS = {
  urgent: { bg: 'rgba(239, 68, 68, 0.14)', text: 'var(--error, #b91c1c)' },
  priority: { bg: 'rgba(245, 158, 11, 0.16)', text: 'var(--warning, #92400e)' },
  routine: { bg: 'rgba(56, 189, 248, 0.14)', text: 'var(--text-primary)' },
  none: { bg: 'var(--glass-bg)', text: 'var(--text-secondary)' },
};

const badgeStyle = (colors) => ({
  display: 'inline-block',
  padding: '0.15rem 0.55rem',
  borderRadius: '999px',
  fontSize: '0.78rem',
  fontWeight: 700,
  background: colors.bg,
  color: colors.text,
  border: '1px solid var(--border-light, transparent)',
});

export function TreeReportTierBadge({ tier, t }) {
  return <span style={badgeStyle(TIER_COLORS[tier] || TIER_COLORS.none)}>{t(`tier.${tier || 'none'}`)}</span>;
}

export function TreeReportStatusBadge({ status, t }) {
  return <span style={badgeStyle({ bg: 'var(--glass-bg)', text: 'var(--text-primary)' })}>{t(`status.${status}`)}</span>;
}

/** Loading, error (with retry) and empty states. Loading and empty are polite status messages. */
export function TreeReportListState({ state, message, onRetry, t }) {
  if (state === 'loading') {
    return (
      <div role="status" aria-live="polite" style={{ ...treeReportPanelStyle, display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <Loader2 size={18} className="animate-spin" aria-hidden="true" />
        <span>{t('list.loading')}</span>
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div role="alert" style={{ ...treeReportPanelStyle, borderColor: 'rgba(239, 68, 68, 0.4)', display: 'grid', gap: '0.6rem' }}>
        <p style={{ margin: 0, display: 'flex', gap: '0.45rem', alignItems: 'flex-start' }}>
          <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{message}</span>
        </p>
        {onRetry && (
          <button type="button" className="btn btn-secondary" onClick={onRetry} style={{ justifySelf: 'start' }}>
            <RefreshCw size={15} aria-hidden="true" /> {t('list.retry')}
          </button>
        )}
      </div>
    );
  }
  return (
    <div role="status" style={{ ...treeReportPanelStyle, display: 'flex', gap: '0.5rem', alignItems: 'center', color: 'var(--text-secondary)' }}>
      <Inbox size={18} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function TreeReportMapLink({ location, t }) {
  const href = osmLink(location);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
      <MapPin size={15} aria-hidden="true" />
      {location.lat.toFixed(4)}, {location.lon.toFixed(4)}
      <span className="sr-only"> {t('list.map')}</span>
    </a>
  );
}

/** One reported tree. `children` holds extra content (updates for the reporter). */
export function TreeReportCaseCard({ item, t, formatDate, headingLevel = 3, children }) {
  const Heading = `h${headingLevel}`;
  return (
    <article style={{ ...treeReportPanelStyle, display: 'grid', gap: '0.45rem' }} aria-labelledby={`tree-case-${item.id}`}>
      <Heading id={`tree-case-${item.id}`} style={{ margin: 0, fontSize: '1.02rem' }}>
        {t(`issue.${item.issue}`)}
      </Heading>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        <TreeReportStatusBadge status={item.status} t={t} />
        <TreeReportTierBadge tier={item.tier} t={t} />
      </div>
      <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.2rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
        <li>{item.treeCode ? t('list.tree', { code: item.treeCode }) : t('list.unregistered')}</li>
        {item.ward && <li>{t('list.ward', { ward: item.ward })}</li>}
        <li>{t('list.firstReported', { date: formatDate(item.firstReportedAt) })}</li>
        <li>{t('list.reports', { count: item.distinctReports })}</li>
        {!item.checkedByArborist && <li>{t('list.unchecked')}</li>}
        <li><TreeReportMapLink location={item.location} t={t} /></li>
      </ul>
      {children}
    </article>
  );
}
