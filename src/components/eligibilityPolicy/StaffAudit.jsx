/**
 * Audit log and retention for approvers (#2754). The log is the hash chain checked
 * with the engine's verifyAuditLog on the server; the page shows the result. Entries
 * hold step names, roles, pseudonymous references and ids only, never answers.
 */
import { useCallback, useState } from 'react';
import { errorMessage, formatDateTime, usePolicyData } from './policyUiHelpers.js';

export default function StaffAudit({ client, t, language, refreshKey, onChanged }) {
  const load = useCallback(() => client.audit(200), [client]);
  const state = usePolicyData(load, refreshKey);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const entries = state.data?.entries || [];
  const check = state.data?.verification;

  async function runRetention() {
    setBusy(true);
    setError(null);
    try {
      const res = await client.runRetention();
      onChanged(t('retention.done', { cases: res.deletedCases, notifications: res.deletedNotifications }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h3 id="epw-audit-title">{t('audit.title')}</h3>
      {state.error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, state.error)}
        </p>
      ) : null}
      {state.loading && !state.data ? <p role="status">{t('loading')}</p> : null}
      {check ? (
        <p className={check.ok ? 'epw-badge epw-badge--ok' : 'epw-alert epw-alert--error'}>
          {check.ok ? t('audit.ok', { count: entries.length }) : t('audit.broken', { index: check.brokenAt })}
        </p>
      ) : null}
      {entries.length ? (
        <div className="epw-table-wrap">
          <table className="epw-table" aria-labelledby="epw-audit-title">
            <thead>
              <tr>
                <th scope="col">{t('audit.seq')}</th>
                <th scope="col">{t('audit.at')}</th>
                <th scope="col">{t('audit.type')}</th>
                <th scope="col">{t('audit.role')}</th>
                <th scope="col">{t('audit.subject')}</th>
              </tr>
            </thead>
            <tbody>
              {entries
                .slice()
                .reverse()
                .map((e) => (
                  <tr key={e.seq}>
                    <th scope="row">{e.seq}</th>
                    <td>{formatDateTime(e.at, language)}</td>
                    <td>
                      <code>{e.type}</code>
                    </td>
                    <td>{e.actorRole}</td>
                    <td>
                      {[e.service, e.ruleVersion !== undefined && e.ruleVersion !== null ? `v${e.ruleVersion}` : '', e.caseId || e.applicantRef || ''].filter(Boolean).join(' · ')}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <h3>{t('retention.title')}</h3>
      <p>{t('retention.help')}</p>
      {error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, error)}
        </p>
      ) : null}
      <button type="button" className="epw-button" disabled={busy} onClick={runRetention}>
        {t('retention.run')}
      </button>
    </div>
  );
}
