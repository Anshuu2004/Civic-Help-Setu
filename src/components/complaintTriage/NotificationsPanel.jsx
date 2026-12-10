/**
 * In-app notifications (#2752). A citizen's notification is shown in the language
 * chosen on the form; staff notifications follow the page language. Nothing is sent
 * by SMS or e-mail.
 */
import { useState } from 'react';
import { Bell } from 'lucide-react';
import { createComplaintTranslator } from '../../data/complaintTriageStrings.js';
import { errorText, formatWhen, labelFor, notificationText } from './complaintTriageUi.js';
import { Notice } from './ComplaintTriageParts.jsx';

export default function NotificationsPanel({ data, loading, error, client, t, language, onChanged, onRetry }) {
  const [message, setMessage] = useState(null);
  const items = data ? data.items : [];

  const markRead = async (id) => {
    try {
      await client.markNotificationRead(id);
      onChanged();
    } catch (err) {
      setMessage(errorText(t, err));
    }
  };

  return (
    <section className="ct-panel" aria-labelledby="ct-notifications-heading">
      <h2 id="ct-notifications-heading" className="ct-h2">
        <Bell size={18} aria-hidden="true" /> {t('section.notifications')}
        {data && data.unread ? <span className="ct-badge ct-badge--count">{t('notifications.unread', { n: data.unread })}</span> : null}
      </h2>
      <p className="ct-help">{t('notifications.inAppOnly')}</p>
      {message ? <Notice tone="error">{message}</Notice> : null}
      {error ? (
        <Notice tone="error">
          <p className="ct-tight">{error}</p>
          <button type="button" className="btn btn-secondary ct-button" onClick={onRetry}>{t('retry')}</button>
        </Notice>
      ) : null}
      {loading && !items.length ? <p role="status">{t('loading')}</p> : null}
      {!loading && !error && !items.length ? <p>{t('notifications.empty')}</p> : null}
      <ul className="ct-notifications">
        {items.map((n) => {
          const lang = n.language || language;
          const tn = n.language && n.language !== language ? createComplaintTranslator(n.language) : t;
          return (
            <li key={n.id} className={n.read ? 'ct-notification' : 'ct-notification ct-notification--unread'}>
              <p className="ct-tight" lang={lang}>{notificationText(tn, n)}</p>
              <p className="ct-help ct-tight">
                <time dateTime={n.createdAt}>{formatWhen(n.createdAt, language)}</time>
                {n.forRole ? ` · ${labelFor(t, 'role', n.forRole)}` : ''}
                {n.read ? ` · ${t('notifications.read')}` : ''}
              </p>
              {!n.read ? (
                <button type="button" className="btn btn-secondary ct-button ct-button--small" onClick={() => markRead(n.id)}>
                  {t('notifications.markRead')}<span className="ct-sr-only"> {n.complaintId}</span>
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
