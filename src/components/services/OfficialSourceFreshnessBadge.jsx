import React from 'react';
import {
  ShieldCheck,
  Clock,
  AlertTriangle,
  ExternalLink,
  CalendarCheck2,
  RefreshCw
} from 'lucide-react';
import './OfficialSourceFreshnessBadge.css';

export const FRESHNESS_TIER = Object.freeze({
  CURRENT: 'CURRENT', // Verified within 30 days
  STALE: 'STALE', // 30-90 days old
  EXPIRED: 'EXPIRED', // > 90 days old
  UNVERIFIED: 'UNVERIFIED'
});

export function computeFreshnessStatus(lastVerifiedDate) {
  if (!lastVerifiedDate) {
    return {
      tier: FRESHNESS_TIER.UNVERIFIED,
      label: 'Unverified Source',
      cssClass: 'osfb-unverified',
      daysOld: null
    };
  }

  const verifiedTime = new Date(lastVerifiedDate).getTime();
  if (isNaN(verifiedTime)) {
    return {
      tier: FRESHNESS_TIER.UNVERIFIED,
      label: 'Invalid Date',
      cssClass: 'osfb-unverified',
      daysOld: null
    };
  }

  const daysOld = Math.floor((Date.now() - verifiedTime) / (1000 * 60 * 60 * 24));

  if (daysOld <= 30) {
    return {
      tier: FRESHNESS_TIER.CURRENT,
      label: 'Fresh / Recently Verified',
      cssClass: 'osfb-current',
      daysOld
    };
  }

  if (daysOld <= 90) {
    return {
      tier: FRESHNESS_TIER.STALE,
      label: 'Needs Verification',
      cssClass: 'osfb-stale',
      daysOld
    };
  }

  return {
    tier: FRESHNESS_TIER.EXPIRED,
    label: 'Outdated Rules',
    cssClass: 'osfb-expired',
    daysOld
  };
}

export default function OfficialSourceFreshnessBadge({
  sourceUrl,
  sourceName = 'Official Government Portal',
  lastVerifiedDate,
  onReportOutdated
}) {
  const status = computeFreshnessStatus(lastVerifiedDate);

  return (
    <div className={`osfb-wrapper ${status.cssClass}`} aria-label={`Source freshness: ${status.label}`}>
      <div className="osfb-content">
        <div className="osfb-header-row">
          <div className="osfb-indicator">
            {status.tier === FRESHNESS_TIER.CURRENT && <ShieldCheck size={14} className="osfb-icon" aria-hidden="true" />}
            {status.tier === FRESHNESS_TIER.STALE && <Clock size={14} className="osfb-icon" aria-hidden="true" />}
            {(status.tier === FRESHNESS_TIER.EXPIRED || status.tier === FRESHNESS_TIER.UNVERIFIED) && (
              <AlertTriangle size={14} className="osfb-icon" aria-hidden="true" />
            )}
            <span className="osfb-status-label">{status.label}</span>
          </div>

          {status.daysOld !== null && (
            <span className="osfb-days-count">
              {status.daysOld === 0 ? 'Today' : `${status.daysOld}d ago`}
            </span>
          )}
        </div>

        <div className="osfb-source-details">
          {sourceUrl ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="osfb-link"
              title={`Visit source: ${sourceName}`}
            >
              <span>{sourceName}</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          ) : (
            <span className="osfb-no-link">{sourceName}</span>
          )}
        </div>
      </div>

      {status.tier !== FRESHNESS_TIER.CURRENT && onReportOutdated && (
        <button
          type="button"
          className="osfb-action-btn"
          onClick={onReportOutdated}
          aria-label="Flag or report outdated information for this service"
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>Flag for Review</span>
        </button>
      )}
    </div>
  );
}
