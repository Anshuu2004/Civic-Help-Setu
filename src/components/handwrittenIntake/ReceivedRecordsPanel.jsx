/**
 * Supervisor view of records the office received (#2756): status, dates and retention only,
 * never the values. A supervisor can delete the values of one record with a reason, or apply
 * the retention limit now. The server keeps a value-free tombstone and an audit entry.
 */
import { useState } from 'react';
import { DELETE_REASONS } from '../../services/handwrittenIntakeWorkflow';
import { formatIntakeTime as formatUtc } from '../../data/handwrittenIntakeStrings';

export default function ReceivedRecordsPanel({ t, items, busy, onDelete, onRunRetention }) {
  const [reasons, setReasons] = useState({});
  return (
    <>
      <p className="hci-sub">{t('receivedHint')}</p>
      <div className="hci-actions">
        <button type="button" className="hci-btn" onClick={onRunRetention} disabled={busy}>{t('runRetention')}</button>
      </div>
      {items.length === 0 ? (
        <p className="hci-empty">{t('receivedEmpty')}</p>
      ) : (
        <ul className="hci-queue">
          {items.map((item) => {
            const reasonId = `hci-reason-${item.intakeId}`;
            const reason = reasons[item.intakeId] || DELETE_REASONS[0];
            return (
              <li key={item.intakeId} className="hci-queue-item">
                <p className="hci-queue-head">
                  <strong>{t(`received_status_${item.status}`)}</strong>
                  <span className="hci-sub">{t('recordId')} {item.intakeId.slice(-8)} · {t(`form_${item.schemaId}`)}</span>
                </p>
                <p className="hci-sub">{formatUtc(item.receivedAtMs)} · {t('retainUntil', { time: formatUtc(item.retainUntilMs) })}</p>
                {item.status === 'received' && (
                  <div className="hci-actions">
                    <label htmlFor={reasonId} className="hci-label">{t('deleteReason')}</label>
                    <select id={reasonId} className="hci-input hci-input--inline" value={reason} onChange={(e) => setReasons((r) => ({ ...r, [item.intakeId]: e.target.value }))}>
                      {DELETE_REASONS.map((r) => <option key={r} value={r}>{t(`reason_${r}`)}</option>)}
                    </select>
                    <button type="button" className="hci-btn hci-btn--danger" onClick={() => onDelete(item.intakeId, reason)} disabled={busy}>
                      {t('deleteRecord')}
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
