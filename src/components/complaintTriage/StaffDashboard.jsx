/**
 * Staff review dashboard (#2752): queue counts, the queues, one complaint at a time
 * with its suggestion, urgency, explanation and routing, and the suggestion-quality
 * summary for supervisors and auditors.
 */
import { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { errorText, formatWhen, labelFor } from './complaintTriageUi.js';
import { Notice } from './ComplaintTriageParts.jsx';
import StaffComplaintDetail from './StaffComplaintDetail.jsx';

const QUEUES = ['review', 'corrections', 'department', 'appeals', 'decided', 'closed'];

function QualitySummary({ quality, t }) {
  if (!quality) return null;
  const rate = quality.feedback && quality.feedback.overrideRate !== undefined && quality.feedback.overrideRate !== null
    ? `${Math.round(quality.feedback.overrideRate * 100)}%`
    : '-';
  const status = quality.drift && quality.drift.status ? quality.drift.status : 'insufficient_data';
  return (
    <div className="ct-subform" role="group" aria-labelledby="ct-quality-heading">
      <h3 id="ct-quality-heading" className="ct-h3">{t('quality.title')}</h3>
      <p className="ct-tight">{t('quality.reviewed', { n: quality.reviewed })}</p>
      {quality.reviewed ? <p className="ct-tight">{t('quality.override', { rate })}</p> : null}
      <p className="ct-tight">{t('quality.drift', { status: labelFor(t, 'drift', status) })}</p>
      <p className="ct-help">{t('quality.note')}</p>
    </div>
  );
}

export default function StaffDashboard({ config, client, me, t, language, onChanged }) {
  const areas = me.jurisdiction === '*' ? config.areas.map((a) => a.id) : config.areas.filter((a) => a.id === me.jurisdiction).map((a) => a.id);
  const [area, setArea] = useState(areas[0] || '');
  const [queue, setQueue] = useState('review');
  const [reloadKey, setReloadKey] = useState(0);
  const [summary, setSummary] = useState(null);
  const [list, setList] = useState({ items: [], nextCursor: null, loading: true, error: '' });
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    if (!area) return undefined;
    let cancelled = false;
    Promise.all([client.summary({ jurisdiction: area }), client.listQueue({ queue, jurisdiction: area })])
      .then(([s, page]) => {
        if (cancelled) return;
        setSummary(s);
        setList({ items: page.items, nextCursor: page.nextCursor, loading: false, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setList({ items: [], nextCursor: null, loading: false, error: errorText(t, err) });
      });
    return () => {
      cancelled = true;
    };
  }, [client, area, queue, reloadKey, t]);

  if (!areas.length) return <Notice tone="error">{t('error.jurisdiction_forbidden')}</Notice>;

  const reload = () => {
    setList((prev) => ({ ...prev, loading: true }));
    setReloadKey((k) => k + 1);
  };

  const more = async () => {
    setList((prev) => ({ ...prev, loading: true }));
    try {
      const page = await client.listQueue({ queue, jurisdiction: area, cursor: list.nextCursor });
      setList((prev) => ({ items: [...prev.items, ...page.items], nextCursor: page.nextCursor, loading: false, error: '' }));
    } catch (err) {
      setList((prev) => ({ ...prev, loading: false, error: errorText(t, err) }));
    }
  };

  const open = async (id) => {
    setDetailError('');
    try {
      const result = await client.getComplaint(id);
      setDetail(result.complaint);
    } catch (err) {
      setDetail(null);
      setDetailError(errorText(t, err));
    }
  };

  const updated = (complaint) => {
    setDetail(complaint);
    reload();
    if (onChanged) onChanged();
  };

  const counts = summary && summary.counts ? summary.counts : {};

  return (
    <section className="ct-panel" aria-labelledby="ct-dashboard-heading">
      <h2 id="ct-dashboard-heading" className="ct-h2"><ClipboardList size={18} aria-hidden="true" /> {t('section.dashboard')}</h2>
      <p className="ct-help">{t('explain.human')}</p>

      <div className="ct-toolbar">
        {areas.length > 1 ? (
          <div className="ct-field ct-field--inline">
            <label htmlFor="ct-dash-area">{t('dash.area')}</label>
            <select id="ct-dash-area" value={area} onChange={(e) => { setArea(e.target.value); setDetail(null); reload(); }}>
              {areas.map((a) => <option key={a} value={a}>{labelFor(t, 'area', a)}</option>)}
            </select>
          </div>
        ) : <p className="ct-tight"><span className="ct-strong">{t('dash.area')}:</span> {labelFor(t, 'area', area)}</p>}
        {summary ? (
          <p className="ct-tight" role="status">
            {t('dash.urgentWaiting')}: <span className="ct-strong">{summary.urgentWaiting}</span> · {t('dash.overdue')}: <span className="ct-strong">{summary.overdue}</span>
          </p>
        ) : null}
      </div>

      <div className="ct-queues" role="group" aria-label={t('dash.queue')}>
        {QUEUES.map((q) => {
          const c = counts[q];
          const n = c ? (c.more ? t('dash.more', { n: c.count }) : String(c.count)) : '';
          return (
            <button
              key={q}
              type="button"
              className={queue === q ? 'btn btn-primary ct-button' : 'btn btn-secondary ct-button'}
              aria-pressed={queue === q}
              onClick={() => { setQueue(q); setDetail(null); reload(); }}
            >
              {t(`queue.${q}`)}{n ? ` (${n})` : ''}
            </button>
          );
        })}
      </div>

      {list.error ? (
        <Notice tone="error">
          <p className="ct-tight">{list.error}</p>
          <button type="button" className="btn btn-secondary ct-button" onClick={reload}>{t('retry')}</button>
        </Notice>
      ) : null}
      {list.loading && !list.items.length ? <p role="status">{t('loading')}</p> : null}
      {!list.loading && !list.error && !list.items.length ? <p>{t('dash.empty')}</p> : null}

      {list.items.length ? (
        <div className="ct-table-wrap" role="region" aria-labelledby="ct-queue-caption" tabIndex={0}>
          <table className="ct-table">
            <caption id="ct-queue-caption">{t(`queue.${queue}`)} – {labelFor(t, 'area', area)}</caption>
            <thead>
              <tr>
                <th scope="col">{t('col.code')}</th>
                <th scope="col">{t('col.status')}</th>
                <th scope="col">{t('col.urgency')}</th>
                <th scope="col">{t('col.suggestion')}</th>
                <th scope="col">{t('col.ward')}</th>
                <th scope="col">{t('col.filed')}</th>
                <th scope="col">{t('col.notes')}</th>
                <th scope="col"><span className="ct-sr-only">{t('dash.open')}</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((item) => {
                const s = item.suggestion;
                const notes = [
                  item.requiredRole === 'supervisor' && item.status === 'awaiting_review' ? t('dash.needsRole', { role: labelFor(t, 'role', 'supervisor') }) : '',
                  item.overdue ? t('dash.overdueTag') : '',
                  item.openCorrections ? t('dash.correctionsTag', { n: item.openCorrections }) : '',
                  item.stage ? labelFor(t, 'stage', item.stage) : '',
                ].filter(Boolean);
                return (
                  <tr key={item.id} className={detail && detail.id === item.id ? 'ct-row--selected' : undefined}>
                    <th scope="row"><span className="ct-code">{item.id}</span></th>
                    <td>{labelFor(t, 'status', item.status)}</td>
                    <td><span className={`ct-badge ct-badge--${item.urgency}`}>{labelFor(t, 'urgency', item.urgency)}</span></td>
                    <td>
                      {item.category ? `${labelFor(t, 'category', item.category)} ✓` : s && s.confidence > 0 ? `${labelFor(t, 'category', s.category)} (${s.confidence.toFixed(2)}${s.calibrated ? '' : '*'})` : '-'}
                    </td>
                    <td>{item.wardId || '-'}</td>
                    <td>{formatWhen(item.createdAt, language)}</td>
                    <td>{notes.join(', ')}</td>
                    <td>
                      <button type="button" className="btn btn-secondary ct-button ct-button--small" onClick={() => open(item.id)}>
                        {t('dash.open')}<span className="ct-sr-only"> {item.id}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="ct-help">* {t('detail.notCalibrated')}</p>
        </div>
      ) : null}
      {list.nextCursor ? <button type="button" className="btn btn-secondary ct-button" onClick={more} disabled={list.loading}>{t('dash.loadMore')}</button> : null}

      {detailError ? <Notice tone="error">{detailError}</Notice> : null}
      {detail ? (
        <StaffComplaintDetail complaint={detail} config={config} client={client} t={t} language={language} onUpdated={updated} onClose={() => setDetail(null)} />
      ) : null}

      <QualitySummary quality={summary ? summary.quality : null} t={t} />
    </section>
  );
}
