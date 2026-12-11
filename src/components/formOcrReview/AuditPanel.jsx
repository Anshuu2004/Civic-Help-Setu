/**
 * Audit log, value-free analytics and retention for the government-form OCR review (#2755).
 * Auditors see the hash-chained audit log; officers and auditors see counts and correction
 * rates with small groups suppressed, and can delete expired submissions now.
 */
import { useEffect, useState } from 'react';
import { SUBMISSION_STATUSES } from '../../services/formOcrReviewWorkflow.js';
import { errorMessage, fieldLabel, formTitle, formatDateTime, roleName } from './formReviewUi.js';

export default function AuditPanel({ t, language, client, permissions, active, refreshKey, announce }) {
  const canAudit = permissions.includes('audit_log');
  const canAnalytics = permissions.includes('analytics');
  const canPurge = permissions.includes('purge');
  const [audit, setAudit] = useState(null);
  const [stats, setStats] = useState(null);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    if (canAudit) client.auditLog().then((r) => !cancelled && setAudit(r));
    if (canAnalytics) client.analytics().then((r) => !cancelled && setStats(r));
    return () => {
      cancelled = true;
    };
  }, [client, active, refreshKey, reload, canAudit, canAnalytics]);

  async function purge() {
    const r = await client.purge();
    const text = r.ok ? t('retention.purged', { n: r.purged }) : errorMessage(t, r);
    setMessage({ text, tone: r.ok ? 'ok' : 'error' });
    announce(text);
    setReload((n) => n + 1);
  }

  const entries = audit && audit.ok ? [...audit.entries].reverse() : [];
  const rates = stats && stats.ok ? stats.corrections.rows : [];

  return (
    <section className="fr-section" aria-labelledby="fr-audit-heading">
      <h2 id="fr-audit-heading">{canAudit ? t('audit.heading') : t('analytics.heading')}</h2>
      {message ? <p className={message.tone === 'error' ? 'fr-error' : 'fr-note fr-note-ok'} role="status">{message.text}</p> : null}
      {canPurge ? (
        <div className="fr-actions">
          <button type="button" onClick={purge}>{t('retention.purge')}</button>
        </div>
      ) : null}

      {canAnalytics && stats && !stats.ok ? <p className="fr-error" role="alert">{errorMessage(t, stats)}</p> : null}
      {canAnalytics && stats && stats.ok ? (
        <section aria-labelledby="fr-analytics-heading">
          <h3 id="fr-analytics-heading">{t('analytics.heading')}</h3>
          <p>{t('analytics.total', { n: stats.total })}</p>
          <h4>{t('analytics.byStatus')}</h4>
          <ul className="fr-bullets">
            {SUBMISSION_STATUSES.map((s) => <li key={s}>{t(`sub.status.${s}`)}: {stats.byStatus[s] || 0}</li>)}
          </ul>
          <h4>{t('analytics.byMode')}</h4>
          <ul className="fr-bullets">
            <li>{t('queue.mode.ocr')}: {stats.byMode.ocr || 0}</li>
            <li>{t('queue.mode.manual')}: {stats.byMode.manual || 0}</li>
          </ul>
          <p>{t('analytics.handoff', { prepared: stats.byHandoff.prepared || 0, needs: stats.byHandoff.needs_staff || 0 })}</p>
          <h4>{t('analytics.rates')}</h4>
          {rates.length ? (
            <div className="fr-table-wrap">
              <table className="fr-table">
                <caption>{t('analytics.rates')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('analytics.col.field')}</th>
                    <th scope="col">{t('analytics.col.band')}</th>
                    <th scope="col">{t('analytics.col.script')}</th>
                    <th scope="col">{t('analytics.col.shown')}</th>
                    <th scope="col">{t('analytics.col.rate')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rates.map((row) => (
                    <tr key={`${row.schemaId}|${row.engine}|${row.field}|${row.band}|${row.script}`}>
                      <th scope="row">{formTitle(row.schemaId, language)}: {fieldLabel(row.schemaId, row.field, language)}</th>
                      <td>{t(`band.${row.band}`)}</td>
                      <td>{row.script}</td>
                      <td>{row.shown}</td>
                      <td>{`${Math.round(row.correctionRate * 100)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{t('analytics.noRates')}</p>
          )}
          <p className="fr-help">{t('analytics.suppressed', { n: stats.minCount, count: stats.corrections.suppressedGroups })}</p>
        </section>
      ) : null}

      {canAudit && audit && !audit.ok ? <p className="fr-error" role="alert">{errorMessage(t, audit)}</p> : null}
      {canAudit && audit && audit.ok ? (
        <section aria-labelledby="fr-auditlog-heading">
          <h3 id="fr-auditlog-heading">{t('audit.heading')}</h3>
          <p className={audit.chain.ok ? 'fr-note fr-note-ok' : 'fr-error'}>
            {audit.chain.ok ? t('audit.chainOk') : t('audit.chainBroken', { n: audit.chain.brokenAt + 1 })}
          </p>
          {entries.length === 0 ? <p>{t('audit.empty')}</p> : (
            <div className="fr-table-wrap">
              <table className="fr-table">
                <caption>{t('audit.heading')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('audit.col.when')}</th>
                    <th scope="col">{t('audit.col.event')}</th>
                    <th scope="col">{t('audit.col.form')}</th>
                    <th scope="col">{t('audit.col.by')}</th>
                    <th scope="col">{t('audit.col.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.seq}>
                      <td>{formatDateTime(e.atMs, language)}</td>
                      <th scope="row"><code>{e.type}</code></th>
                      <td>{e.formId ? formTitle(e.formId, language) : '-'}</td>
                      <td>{e.actorRole ? roleName(t, e.actorRole) : '-'}</td>
                      <td>{e.status ? t(`sub.status.${e.status}`) : e.fromStatus ? t(`sub.status.${e.fromStatus}`) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}
