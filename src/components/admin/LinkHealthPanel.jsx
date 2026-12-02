import { useState } from 'react';
import { safeHttpUrl } from '../../utils/safeContent';
import { MOCK_SERVICES } from '../../data/services';
import {
  LINK_STATUS,
  LINK_REVIEW_STATUS,
  checkLinkWithRetry,
  getApplicationLinks,
  getLinkHealthRecords,
  getLinkRecord,
  linkRecordKey,
  markLinkReviewStatus,
  needsAttention,
  recordManualCheck,
  reviewRedirect,
  saveLinkCheck,
} from '../../services/linkHealthService';

const formatTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};

const OUTCOME_LABELS = {
  reachable: 'Opened expected official page',
  redirected: 'Redirected to another address',
  unavailable: 'Did not work / page unavailable',
};

export const StatusBadge = ({ status }) => {
  const info = LINK_STATUS[status];
  if (!info) return null;
  return (
    <span className={`lhp-badge lhp-badge--${info.tone}`}>
      <span className="lhp-dot" aria-hidden="true" />
      {info.label}
    </span>
  );
};

export const ReviewStatusBadge = ({ reviewStatus }) => {
  const info = LINK_REVIEW_STATUS[reviewStatus] || LINK_REVIEW_STATUS.unreviewed;
  return (
    <span className={`lhp-badge lhp-review-badge lhp-badge--${info.tone}`}>
      <span className="lhp-dot" aria-hidden="true" />
      {info.label}
    </span>
  );
};

const LinkRow = ({ service, link, index, record, onChanged }) => {
  const key = linkRecordKey(service.id, link);
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [outcome, setOutcome] = useState('reachable');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await checkLinkWithRetry(link.raw);
      saveLinkCheck(key, result);
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveManual = (e) => {
    e.preventDefault();
    setError('');
    try {
      recordManualCheck(key, link.url, outcome, { destination, note });
      setManualOpen(false);
      setDestination('');
      setNote('');
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const markStatus = (nextStatus) => {
    setError('');
    try {
      markLinkReviewStatus(key, link.raw, nextStatus, { note });
      setNote('');
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const review = () => {
    setError('');
    try {
      reviewRedirect(key);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const info = record ? LINK_STATUS[record.status] : null;
  const reviewStatus = record?.reviewStatus || (link.url ? 'unreviewed' : 'needs-review');
  const history = record?.reviewHistory || [];
  const lastChecked = formatTime(record?.lastCheckedAt || record?.checkedAt);
  const lastReviewed = formatTime(record?.lastReviewedAt || record?.reviewedAt);
  const originalUrl = record?.originalUrl || link.raw;
  const canVerify = Boolean(link.url) && record?.status !== 'unavailable' && record?.manualOutcome !== 'unavailable';
  const inputId = `lhp-dest-${service.id}-${index}`;
  const noteId = `lhp-note-${service.id}-${index}`;

  return (
    <li className="lhp-link">
      <div className="lhp-link__head">
        <div className="lhp-link__main">
          <div className="lhp-link__name">{link.name}</div>
          <div className="lhp-link__url">
            <span className="lhp-link__url-label">Original source URL:</span> {originalUrl}
          </div>
        </div>
        <div className="lhp-link__badges">
          <ReviewStatusBadge reviewStatus={reviewStatus} />
          {record ? <StatusBadge status={record.status} /> : <span className="lhp-badge lhp-badge--none">Not checked yet</span>}
        </div>
      </div>

      {record && (
        <div className="lhp-link__detail">
          <p className="lhp-link__detail-line">
            {info?.note}
            {lastChecked && (
              <>
                {' '}
                Last checked {lastChecked}
                {record.method === 'manual' ? ' by hand' : ''}.
              </>
            )}
            {lastReviewed && (
              <>
                {' '}
                Last reviewed {lastReviewed}
                {record.reviewedBy ? ` by ${record.reviewedBy}` : ''}.
              </>
            )}
          </p>
          {record.manualOutcome && (
            <p className="lhp-link__detail-line">
              Manual verification outcome: <strong>{OUTCOME_LABELS[record.manualOutcome] || record.manualOutcome}</strong>
              {record.reviewNote ? ` — ${record.reviewNote}` : ''}
            </p>
          )}
          {!record.manualOutcome && record.reviewNote && (
            <p className="lhp-link__detail-line">Review note: {record.reviewNote}</p>
          )}
          {record.status === 'redirected' && record.redirectedTo && (
            <p className="lhp-link__detail-line">
              Observed redirect: <strong className="lhp-link__dest">{record.redirectedTo}</strong>. Original source URL preserved in the guide.{' '}
              {record.reviewed ? `Reviewed by ${record.reviewedBy || 'an admin'}.` : 'Not reviewed yet.'}
            </p>
          )}
        </div>
      )}

      <div className="lhp-link__actions">
        {link.url ? (
          <>
            <button type="button" className="btn btn-primary lhp-btn" onClick={run} disabled={busy}>
              {busy ? 'Checking...' : record ? 'Check again' : 'Check link'}
            </button>
            <a className="btn btn-secondary lhp-btn" href={safeHttpUrl(link.url)} target="_blank" rel="noopener noreferrer">
              Open portal (new tab)
            </a>
            <button type="button" className="btn btn-secondary lhp-btn" onClick={() => setManualOpen((v) => !v)} aria-expanded={manualOpen}>
              Record what I saw
            </button>
            {canVerify && reviewStatus !== 'verified' && (
              <button type="button" className="btn btn-secondary lhp-btn" onClick={() => markStatus('verified')}>
                Mark verified
              </button>
            )}
            {reviewStatus !== 'needs-review' && (
              <button type="button" className="btn btn-secondary lhp-btn" onClick={() => markStatus('needs-review')}>
                Mark needs-review
              </button>
            )}
          </>
        ) : (
          <>
            <StatusBadge status="invalid" />
            <button type="button" className="btn btn-secondary lhp-btn" onClick={() => markStatus('needs-review')}>
              Mark needs-review
            </button>
          </>
        )}
        {record && record.status === 'redirected' && !record.reviewed && (
          <button type="button" className="btn btn-primary lhp-btn" onClick={review}>
            I have reviewed this redirect
          </button>
        )}
      </div>

      {manualOpen && (
        <form className="lhp-manual" onSubmit={saveManual}>
          <fieldset>
            <legend>After opening the link, what happened?</legend>
            {[
              ['reachable', 'It opened the expected page'],
              ['redirected', 'It sent me to a different address'],
              ['unavailable', 'It did not work or the page was gone'],
            ].map(([value, text]) => (
              <label key={value} className="lhp-radio">
                <input type="radio" name={`lhp-outcome-${key}`} value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
                {text}
              </label>
            ))}
          </fieldset>
          {outcome === 'redirected' && (
            <div className="lhp-field">
              <label htmlFor={inputId}>Address you ended up on</label>
              <input id={inputId} type="url" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="https://" required />
            </div>
          )}
          <div className="lhp-field">
            <label htmlFor={noteId}>Verification note (optional, no personal data)</label>
            <input
              id={noteId}
              type="text"
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Confirmed official application form loads"
            />
          </div>
          <div className="lhp-link__actions">
            <button type="submit" className="btn btn-primary lhp-btn">Save result</button>
            <button type="button" className="btn btn-secondary lhp-btn" onClick={() => setManualOpen(false)}>Cancel</button>
          </div>
        </form>
      )}

      {history.length > 0 && (
        <details className="lhp-history">
          <summary>Review history ({history.length})</summary>
          <ul className="lhp-history__list">
            {[...history].reverse().map((item, idx) => (
              <li key={`${item.timestamp}-${idx}`} className="lhp-history__item">
                <span className="lhp-history__time">{formatTime(item.timestamp)}</span>
                {' · '}
                <strong>{LINK_REVIEW_STATUS[item.reviewStatus]?.label || item.reviewStatus}</strong>
                {item.linkStatus ? ` (${LINK_STATUS[item.linkStatus]?.label || item.linkStatus})` : ''}
                {item.actor ? ` by ${item.actor}` : ''}
                {item.manualOutcome ? ` · Outcome: ${item.manualOutcome}` : ''}
                {item.note ? ` — ${item.note}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && (
        <p role="alert" className="lhp-error">
          {error}
        </p>
      )}
    </li>
  );
};

const LinkHealthPanel = ({ services = MOCK_SERVICES, onRecordsChange = null }) => {
  const [records, setRecords] = useState(() => getLinkHealthRecords());
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  const refresh = () => {
    const next = getLinkHealthRecords();
    setRecords(next);
    onRecordsChange?.(next);
  };

  const matchesFilter = (serviceId, link) => {
    const rec = getLinkRecord(records, serviceId, link);
    if (onlyAttention && !needsAttention(rec)) return false;
    if (statusFilter === 'all') return true;
    const effectiveReviewStatus = rec?.reviewStatus || (link.url ? 'unreviewed' : 'needs-review');
    return effectiveReviewStatus === statusFilter;
  };

  const rows = services
    .map((service) => ({
      service,
      links: getApplicationLinks(service).filter((l) => matchesFilter(service.id, l)),
    }))
    .filter((r) => r.links.length > 0);

  const withLinks = services.filter((s) => getApplicationLinks(s).length > 0);
  const allLinks = withLinks.flatMap((s) => getApplicationLinks(s).map((l) => ({ serviceId: s.id, link: l, rec: getLinkRecord(records, s.id, l) })));
  const total = allLinks.length;
  const attention = allLinks.filter(({ rec }) => needsAttention(rec)).length;
  const verifiedCount = allLinks.filter(({ rec }) => rec?.reviewStatus === 'verified').length;
  const needsReviewCount = allLinks.filter(({ link, rec }) => (rec?.reviewStatus === 'needs-review') || (!rec && !link.url)).length;

  return (
    <section className="lhp" aria-labelledby="lhp-title">
      <h2 id="lhp-title" className="lhp__title">Official Link Health</h2>
      <p className="lhp__intro">
        Check that each official application link still works. A check sends one credential-free GET request on demand; it never probes in bulk,
        never signs in, and never submits anything. Many government portals do not let a browser read their reply, so those show as &quot;Unable to verify&quot; rather than down.
        A &quot;Reachable&quot; reply alone does not prove official authority—open the portal yourself, record what you saw, and mark it Verified or Needs review.
        Original source URLs are always preserved and all review transitions are recorded in history.
      </p>
      <p className="lhp__summary" role="status">
        {total} links across {withLinks.length} guides. {verifiedCount} verified, {needsReviewCount} needs-review, {attention} need attention.
      </p>
      <div className="lhp-filters">
        <label className="lhp-radio">
          <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} />
          Show only links that need attention
        </label>
        <label className="lhp-filter-select">
          <span>Review status:</span>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by review status">
            <option value="all">All</option>
            <option value="needs-review">Needs review</option>
            <option value="verified">Verified</option>
            <option value="unreviewed">Unreviewed</option>
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="lhp__empty">{onlyAttention || statusFilter !== 'all' ? 'No links match the selected filter.' : 'No guides have official links to check.'}</p>
      ) : (
        <ul className="lhp__list">
          {rows.map(({ service, links }) => (
            <li key={service.id} className="lhp-service">
              <h3 className="lhp-service__name">{service.name || service.title || service.id}</h3>
              <ul className="lhp-links">
                {links.map((link, i) => (
                  <LinkRow key={linkRecordKey(service.id, link)} service={service} link={link} index={i} record={getLinkRecord(records, service.id, link)} onChanged={refresh} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default LinkHealthPanel;
