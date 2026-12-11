/**
 * In-app notifications for the eligibility rules pages (#2754). Notifications are
 * shown here only; nothing is sent by SMS or email.
 */
import { useCallback, useState } from 'react';
import { errorMessage, formatDateTime, usePolicyData } from './policyUiHelpers.js';

export default function NotificationList({ client, t, language, refreshKey, onChanged, serviceName = (s) => s, headingId }) {
  const load = useCallback(() => client.listNotifications(), [client]);
  const state = usePolicyData(load, refreshKey);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  async function markRead(id) {
    setBusy(id);
    setError(null);
    try {
      await client.markNotificationRead(id);
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  const list = state.data?.notifications || [];
  return (
    <div>
      {state.error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, state.error)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, error)}
        </p>
      ) : null}
      {state.loading && !state.data ? <p role="status">{t('loading')}</p> : null}
      {state.data && !list.length ? <p>{t('notifications.none')}</p> : null}
      {list.length ? (
        <ul className="epw-list" aria-labelledby={headingId}>
          {list.map((n) => (
            <li key={n.id} className={`epw-card${n.read ? '' : ' epw-card--unread'}`}>
              <p>{t(`notif.${n.type}`, { service: serviceName(n.service), version: n.ruleVersion ?? '' })}</p>
              <p className="epw-help">{formatDateTime(n.createdAtMs, language)}</p>
              {n.read ? (
                <p className="epw-help">{t('notifications.read')}</p>
              ) : (
                <button type="button" className="epw-button" disabled={busy === n.id} onClick={() => markRead(n.id)}>
                  {t('notifications.markRead')}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
