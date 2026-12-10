/**
 * Offline queue status for handwritten counter intake (#2756): what is waiting, what failed
 * and why, when the next try is, when an unsent record will be deleted from the device, and
 * the staff actions (send now, retry, delete one item). Status is always written out in
 * words, never shown by colour alone.
 */
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { PERMANENT_SUBMIT_CODES } from '../../services/handwrittenIntakeWorkflow';
import { formatIntakeTime as formatUtc } from '../../data/handwrittenIntakeStrings';

const STATUS_ICON = { pending: Clock, failed: RefreshCw, needs_attention: AlertTriangle, synced: CheckCircle2 };

export default function IntakeQueuePanel({ t, items, stats, online, syncing, busy, staleDays, retentionDays, onSendNow, onRetry, onDiscard }) {
  const waiting = items.filter((i) => i.status !== 'synced');
  const errorText = (code) => (t(`error_${code}`) === `error_${code}` ? t('error_unknown') : t(`error_${code}`));
  return (
    <>
      <dl className="hci-stats">
        {['pending', 'failed', 'needs_attention', 'synced'].map((s) => (
          <div key={s}>
            <dt>{t(`status_${s}`)}</dt>
            <dd>{stats[s] || 0}</dd>
          </div>
        ))}
      </dl>
      <p className="hci-sub">{t('retentionNote', { stale: staleDays, days: retentionDays })}</p>
      <div className="hci-actions">
        <button type="button" className="hci-btn hci-btn--primary" onClick={onSendNow} disabled={busy || syncing || !online || waiting.length === 0}>
          {syncing ? t('sending') : t('sendNow')}
        </button>
        {!online && <p className="hci-sub">{t('sendOffline')}</p>}
      </div>
      {items.length === 0 ? (
        <p className="hci-empty">{t('queueEmpty')}</p>
      ) : (
        <ul className="hci-queue">
          {items.map((item) => {
            const Icon = STATUS_ICON[item.status] || Clock;
            const permanent = item.lastError && PERMANENT_SUBMIT_CODES.includes(item.lastError);
            return (
              <li key={item.id} className={`hci-queue-item hci-queue-item--${item.status}`}>
                <p className="hci-queue-head">
                  <Icon size={18} aria-hidden="true" />
                  <strong>{t(`status_${item.status}`)}</strong>
                  <span className="hci-sub">{t('recordId')} {item.id.slice(-8)} · {formatUtc(item.createdAt)}</span>
                </p>
                {item.attempts > 0 && <p className="hci-sub">{t('attempts', { count: item.attempts })}</p>}
                {item.status === 'failed' && <p className="hci-sub">{t('nextAttempt', { time: formatUtc(item.nextAttemptAt) })}</p>}
                {item.lastError && item.status !== 'synced' && <p>{t('lastError', { reason: errorText(item.lastError) })}</p>}
                {item.status === 'needs_attention' && item.stale && <p className="hci-warn">{t('staleHelp', { days: staleDays })}</p>}
                {item.status === 'needs_attention' && !item.stale && permanent && <p className="hci-warn">{t('permanentHelp')}</p>}
                {item.status !== 'synced' && <p className="hci-sub">{t('deleteAfter', { time: formatUtc(item.deleteAfter) })}</p>}
                {item.status === 'needs_attention' && (
                  <div className="hci-actions">
                    {!item.stale && (
                      <button type="button" className="hci-btn" onClick={() => onRetry(item.id)} disabled={busy || syncing}>
                        {t('retry')}
                      </button>
                    )}
                    <button type="button" className="hci-btn hci-btn--danger" onClick={() => onDiscard(item.id)} disabled={busy || syncing}>
                      {t('discard')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
