import { useCallback, useState } from 'react';
import { errorMessage, formatDateTime, useInspectionData } from './inspectionUiHelpers.js';

function notificationText(t, n) {
  const key = `notification.${n.type}`;
  const text = t(key, {
    id: n.subjectId,
    band: n.priorityBand ? t(`band.${n.priorityBand}`) : '',
    status: n.status ? t(`taskStatus.${n.status}`) : '',
  });
  return text === key ? n.type : text;
}

/** In-app notifications only. Nothing is sent by e-mail or SMS. */
export default function NotificationPanel({ client, t, language, refreshKey, onChanged }) {
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');
  const load = useCallback(() => client.listNotifications({ limit: 50 }), [client]);
  const { data, error, loading } = useInspectionData(load, refreshKey);
  const items = data?.items || [];

  async function markRead(id) {
    setActionError('');
    setBusyId(id);
    try {
      await client.markNotificationRead(id);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(t, err));
    } finally {
      setBusyId('');
    }
  }

  return (
    <div>
      <p className="rsi-help">{t('notifications.basic')}</p>
      {loading && !data ? <p role="status">{t('loading')}</p> : null}
      {error ? (
        <div role="alert" className="rsi-alert rsi-alert--error">
          <p>{errorMessage(t, error)}</p>
          <button type="button" className="rsi-button" onClick={() => onChanged()}>
            {t('retry')}
          </button>
        </div>
      ) : null}
      {actionError ? (
        <p role="alert" className="rsi-field-error">
          {actionError}
        </p>
      ) : null}
      {!error && data && items.length === 0 ? <p>{t('notifications.empty')}</p> : null}
      <ul className="rsi-notification-list">
        {items.map((n) => (
          <li key={n.id} className={n.read ? 'rsi-notification' : 'rsi-notification rsi-notification--unread'}>
            <p>
              {!n.read ? <span className="rsi-badge rsi-badge--new">{t('notifications.new')}</span> : null} {notificationText(t, n)}
            </p>
            <p className="rsi-help">
              <time dateTime={n.createdAt}>{formatDateTime(n.createdAt, language)}</time>
            </p>
            {!n.read ? (
              <button type="button" className="rsi-button" disabled={busyId === n.id} onClick={() => markRead(n.id)}>
                {t('notifications.markRead')}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
