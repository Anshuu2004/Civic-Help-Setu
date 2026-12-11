/**
 * Audit log with its hash-chain check, and the retention run (#2752). Audit entries
 * hold no personal data: references, event types and filtered details only.
 */
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { errorText, formatWhen, labelFor } from './complaintTriageUi.js';
import { Notice } from './ComplaintTriageParts.jsx';

function RetentionRun({ config, client, t, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const r = config.policy.retention;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await client.runRetention();
      setMessage({ tone: 'ok', text: t('retention.done', { erased: result.erased, deleted: result.deleted, notifications: result.notificationsDeleted }) });
      if (onChanged) onChanged();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ct-subform" role="group" aria-labelledby="ct-retention-heading">
      <h3 id="ct-retention-heading" className="ct-h3">{t('retention.title')}</h3>
      <p>{t('retention.policy', { erase: r.eraseTextDaysAfterFinal, delete: r.deleteRecordDaysAfterFinal, withdrawn: r.withdrawnDeleteDays, notifications: r.notificationDays })}</p>
      {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
      <button type="button" className="btn btn-secondary ct-button" onClick={run} disabled={busy}>{t('retention.run')}</button>
    </div>
  );
}

export default function AuditPanel({ config, client, me, t, language, canAudit, canRetention, onChanged }) {
  const areas = me.jurisdiction === '*' ? config.areas.map((a) => a.id) : config.areas.filter((a) => a.id === me.jurisdiction).map((a) => a.id);
  const [area, setArea] = useState(areas[0] || '');
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ loading: canAudit, error: '', data: null });

  useEffect(() => {
    if (!canAudit || !area) return undefined;
    let cancelled = false;
    client.auditLog({ jurisdiction: area })
      .then((data) => {
        if (!cancelled) setState({ loading: false, error: '', data });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: errorText(t, err), data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [client, area, reloadKey, canAudit, t]);

  const reload = () => {
    setState((prev) => ({ ...prev, loading: true }));
    setReloadKey((k) => k + 1);
  };
  const entries = state.data ? state.data.entries : [];
  const verification = state.data ? state.data.verification : null;

  return (
    <section className="ct-panel" aria-labelledby="ct-audit-heading">
      <h2 id="ct-audit-heading" className="ct-h2"><ShieldCheck size={18} aria-hidden="true" /> {t('section.audit')}</h2>
      {canAudit ? (
        <>
          {areas.length > 1 ? (
            <div className="ct-field ct-field--inline">
              <label htmlFor="ct-audit-area">{t('dash.area')}</label>
              <select id="ct-audit-area" value={area} onChange={(e) => { setArea(e.target.value); reload(); }}>
                {areas.map((a) => <option key={a} value={a}>{labelFor(t, 'area', a)}</option>)}
              </select>
            </div>
          ) : null}
          {state.error ? (
            <Notice tone="error">
              <p className="ct-tight">{state.error}</p>
              <button type="button" className="btn btn-secondary ct-button" onClick={reload}>{t('retry')}</button>
            </Notice>
          ) : null}
          {state.loading ? <p role="status">{t('loading')}</p> : null}
          {verification && entries.length ? (
            <Notice tone={verification.ok ? 'ok' : 'error'}>
              {verification.ok ? t('audit.ok', { n: verification.checked }) : t('audit.broken', { seq: verification.brokenAt })}
            </Notice>
          ) : null}
          {!state.loading && !state.error && !entries.length ? <p>{t('audit.empty')}</p> : null}
          {entries.length ? (
            <div className="ct-table-wrap" role="region" aria-labelledby="ct-audit-caption" tabIndex={0}>
              <table className="ct-table">
                <caption id="ct-audit-caption">{t('audit.title')} – {labelFor(t, 'area', area)}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('audit.col.seq')}</th>
                    <th scope="col">{t('audit.col.time')}</th>
                    <th scope="col">{t('audit.col.event')}</th>
                    <th scope="col">{t('audit.col.actor')}</th>
                    <th scope="col">{t('col.code')}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.seq}>
                      <th scope="row">{e.seq}</th>
                      <td>{formatWhen(e.at, language)}</td>
                      <td><code>{e.type}</code></td>
                      <td>{t(`audit.actor.${e.actor}`)}</td>
                      <td><span className="ct-code">{e.subjectId}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
      {canRetention ? <RetentionRun config={config} client={client} t={t} onChanged={() => { reload(); if (onChanged) onChanged(); }} /> : null}
    </section>
  );
}
