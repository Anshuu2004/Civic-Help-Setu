/**
 * Status and deletion of a help-desk (assisted) submission by its receipt code (#2755).
 * The code is the only key: the server stores a keyed hash of it, never the code itself.
 */
import { useState } from 'react';
import { errorMessage, fieldLabel, formTitle, formatDateTime } from './formReviewUi.js';

export default function ReceiptPanel({ t, language, client, announce }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState(null);
  const [message, setMessage] = useState(null);
  const [confirming, setConfirming] = useState(false);

  const report = (text, tone) => {
    setMessage({ text, tone });
    announce(text);
  };

  async function check(event) {
    event.preventDefault();
    setConfirming(false);
    const r = await client.receiptStatus(code);
    if (!r.ok) {
      setFound(null);
      report(errorMessage(t, r), 'error');
      return;
    }
    setMessage(null);
    setFound(r.submission);
    announce(t('mine.status', { status: t(`sub.status.${r.submission.status}`) }));
  }

  async function remove() {
    const r = await client.receiptDelete(code);
    setConfirming(false);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    setFound(null);
    setCode('');
    report(t('receipt.deleted'), 'ok');
    return undefined;
  }

  return (
    <section className="fr-section" aria-labelledby="fr-receipt-heading">
      <h2 id="fr-receipt-heading">{t('receipt.heading')}</h2>
      <form onSubmit={check} className="fr-control">
        <label htmlFor="fr-receipt-code">{t('receipt.code')}</label>
        <p id="fr-receipt-help" className="fr-help">{t('receipt.help')}</p>
        <div className="fr-correct-row">
          <input id="fr-receipt-code" type="text" autoComplete="off" spellCheck={false} maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} aria-describedby="fr-receipt-help" />
          <button type="submit">{t('receipt.check')}</button>
        </div>
      </form>
      {message ? <p className={message.tone === 'error' ? 'fr-error' : 'fr-note fr-note-ok'} role="status">{message.text}</p> : null}
      {found ? (
        <div className="fr-card">
          <h3>{formTitle(found.formId, language)}</h3>
          <p className="fr-reference">{t('result.reference', { ref: found.reference })}</p>
          <p>
            <span className={`fr-badge fr-sub fr-sub-${found.status}`}>{t('mine.status', { status: t(`sub.status.${found.status}`) })}</span>
          </p>
          {found.actionRequest ? (
            <p className="fr-note fr-note-warn">
              {t('mine.request', { fields: found.actionRequest.fields.map((k) => fieldLabel(found.formId, k, language)).join(', '), reason: t(`reason.${found.actionRequest.reasonCode}`) })}
            </p>
          ) : null}
          <p className="fr-help">{t('mine.kept', { date: formatDateTime(found.expiresAtMs, language, { time: false }) })}</p>
          {found.valuesErased ? <p className="fr-help">{t('mine.erased')}</p> : null}
          <div className="fr-actions">
            {confirming ? (
              <span className="fr-confirm-delete" role="group" aria-labelledby="fr-receipt-del">
                <span id="fr-receipt-del">{t('mine.deleteConfirm')}</span>{' '}
                <button type="button" className="fr-danger" onClick={remove}>{t('mine.deleteYes')}</button>{' '}
                <button type="button" autoFocus onClick={() => setConfirming(false)}>{t('mine.deleteNo')}</button>
              </span>
            ) : (
              <button type="button" className="fr-danger" onClick={() => setConfirming(true)}>{t('receipt.delete')}</button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
