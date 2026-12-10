import { useCallback } from 'react';
import { checkLabel, downloadText, errorText, formatDate, shortRef, useAuditData } from './auditUiHelpers.js';

/**
 * Remediation report of one audit, built by the core buildRemediationReport() on the
 * server (or in the demo). The page shows it translated; the downloads are the core text
 * and HTML exports in English. Every view says the report is not a certificate.
 */
export default function AuditReport({ client, t, language, locale, auditId, standard, refreshKey }) {
  const load = useCallback(() => client.report(auditId), [client, auditId]);
  const { data, error, loading } = useAuditData(load, refreshKey);
  const checks = new Map((standard?.checks || []).map((c) => [c.id, c]));
  const remediationLang = language === 'en' ? undefined : 'en';

  if (loading && !data) return <p role="status">{t('loading')}</p>;
  if (error) return <p role="alert" className="baa-alert baa-alert--error">{errorText(t, error)}</p>;
  if (!data) return null;
  const report = data.report;
  const fileBase = `accessibility-audit-${report.auditId}`;

  return (
    <section className="baa-report" aria-labelledby="baa-report-title">
      <h3 id="baa-report-title">{t('report.heading')}</h3>
      <p className="baa-alert baa-alert--warn">{t('notCertificate')}</p>
      <p>
        {report.status === 'signed_off'
          ? t('report.status.signed_off', { date: formatDate(report.signOff.at, locale), ref: shortRef(report.signOff.by) })
          : t('report.status.unsigned')}
      </p>
      {report.integrity === 'mismatch' ? <p role="alert" className="baa-alert baa-alert--error">{t('detail.integrity.mismatch')}</p> : null}
      <p className={`baa-alert ${report.standardStatus === 'reviewed' ? 'baa-alert--info' : 'baa-alert--warn'}`}>{report.standardStatus === 'reviewed' ? t('packStatus.reviewed') : t(`pack.${report.standardStatus}`)}</p>

      <h4>{t('report.priorities')}</h4>
      {report.actions.length ? (
        <div className="baa-table-wrap" role="region" aria-label={t('report.prioritiesCaption')} tabIndex={0}>
          <table className="baa-table">
            <caption>{t('report.prioritiesCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('report.priority')}</th>
                <th scope="col">{t('eval.check')}</th>
                <th scope="col">{t('report.impact')}</th>
                <th scope="col">{t('eval.observed')}</th>
                <th scope="col">{t('report.action')}</th>
                <th scope="col">{t('report.source')}</th>
              </tr>
            </thead>
            <tbody>
              {report.actions.map((a) => (
                <tr key={a.checkId}>
                  <td>{a.priority}</td>
                  <th scope="row">
                    {checkLabel(t, checks.get(a.checkId) || { id: a.checkId, label: a.label })}
                    <span className="baa-muted"> ({t(`element.${a.element}`)})</span>
                  </th>
                  <td>{t(`impact.${a.impact}`)}</td>
                  <td>{a.observed === undefined || a.observed === null ? '—' : typeof a.observed === 'boolean' ? t(a.observed ? 'answer.yes' : 'answer.no') : `${a.observed} ${t(`unit.${a.unit}`)}`}</td>
                  <td lang={remediationLang}>{a.action}</td>
                  <td>{a.citation ? `${a.citation.source}, ${t('standards.citation', { clause: a.citation.clause })}` : t('report.noSource')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p>{t('report.noActions')}</p>}

      <h4>{t('report.openItems')}</h4>
      {report.openItems.length ? (
        <ul>
          {report.openItems.map((o) => (
            <li key={o.checkId}>{checkLabel(t, checks.get(o.checkId) || { id: o.checkId })}: {t(`result.${o.result}`)}</li>
          ))}
        </ul>
      ) : <p>{t('report.none')}</p>}

      <h4>{t('report.observations')}</h4>
      {report.confirmedObservations.length ? (
        <ul>
          {report.confirmedObservations.map((o) => <li key={o.observationId}>{t(`element.${o.element}`)}: {t(`kind.${o.kind}`)}</li>)}
        </ul>
      ) : <p>{t('report.none')}</p>}

      <p className="baa-hint">{t('report.englishOnly')}</p>
      <div className="baa-button-row">
        <button type="button" className="baa-button" onClick={() => downloadText(`${fileBase}.txt`, data.text, 'text/plain;charset=utf-8')}>
          {t('report.downloadText')}
        </button>
        <button type="button" className="baa-button" onClick={() => downloadText(`${fileBase}.html`, data.html, 'text/html;charset=utf-8')}>
          {t('report.downloadHtml')}
        </button>
      </div>
    </section>
  );
}
