/**
 * "My complaints" (#2752): tracking, plain-language explanations, corrections,
 * appeals, confirming a fix and deleting a complaint. Every request that changes a
 * decision goes to a person; nothing here decides anything.
 */
import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { errorText, fieldErrors, formatDay, formatWhen, labelFor, timelineText } from './complaintTriageUi.js';
import { Facts, FieldMessage, Notice } from './ComplaintTriageParts.jsx';

function CorrectionForm({ complaint, config, client, t, onDone }) {
  const actions = complaint.actions;
  const fields = [
    ...(actions.canCorrectCategoryOrWard ? ['category', 'ward'] : []),
    ...(actions.canAddDetails ? ['details'] : []),
  ];
  const [field, setField] = useState(fields[0] || 'details');
  const [category, setCategory] = useState('');
  const [wardId, setWardId] = useState('');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const area = config.areas.find((a) => a.id === complaint.jurisdiction);
  const base = `ct-corr-${complaint.id}`;
  if (!fields.length) return null;

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const found = {};
    if (field === 'category' && !category) found.proposedCategory = t('field.invalid_choice');
    if (field === 'ward' && !wardId) found.proposedWardId = t('field.invalid_ward');
    if (field === 'details' && text.trim().length < 10) found.text = t('field.too_short');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const result = await client.requestCorrection(complaint.id, {
        field,
        ...(field === 'category' ? { proposedCategory: category } : {}),
        ...(field === 'ward' ? { proposedWardId: wardId } : {}),
        ...(text.trim() ? { text: text.trim() } : {}),
        expectedVersion: complaint.version,
      });
      setMessage(null);
      setText('');
      onDone(result.complaint, t('correction.sent'));
    } catch (err) {
      setErrors(fieldErrors(t, err));
      setMessage({ tone: 'error', text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('mine.correct')}</h4>
      <div className="ct-field">
        <label htmlFor={`${base}-field`}>{t('correction.field')}</label>
        <select id={`${base}-field`} value={field} onChange={(e) => setField(e.target.value)}>
          {fields.map((f) => <option key={f} value={f}>{t(`correction.field.${f}`)}</option>)}
        </select>
      </div>
      {field === 'category' ? (
        <div className="ct-field">
          <label htmlFor={`${base}-proposedCategory`}>{t('correction.proposedCategory')}</label>
          <select id={`${base}-proposedCategory`} value={category} onChange={(e) => setCategory(e.target.value)} aria-invalid={errors.proposedCategory ? true : undefined} aria-describedby={errors.proposedCategory ? `${base}-proposedCategory-error` : undefined}>
            <option value="">{t('review.choose')}</option>
            {config.categories.map((c) => <option key={c} value={c}>{labelFor(t, 'category', c)}</option>)}
          </select>
          <FieldMessage id={`${base}-proposedCategory-error`} message={errors.proposedCategory} />
        </div>
      ) : null}
      {field === 'ward' ? (
        <div className="ct-field">
          <label htmlFor={`${base}-proposedWardId`}>{t('correction.proposedWard')}</label>
          <select id={`${base}-proposedWardId`} value={wardId} onChange={(e) => setWardId(e.target.value)} aria-invalid={errors.proposedWardId ? true : undefined} aria-describedby={errors.proposedWardId ? `${base}-proposedWardId-error` : undefined}>
            <option value="">{t('review.choose')}</option>
            {(area ? area.wards : []).map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
          <FieldMessage id={`${base}-proposedWardId-error`} message={errors.proposedWardId} />
        </div>
      ) : null}
      <div className="ct-field">
        <label htmlFor={`${base}-text`}>{t('correction.text')}</label>
        <p id={`${base}-text-help`} className="ct-help">{t('correction.textHelp')}</p>
        <textarea id={`${base}-text`} rows={3} maxLength={500} dir="auto" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={errors.text ? true : undefined} aria-describedby={`${base}-text-help${errors.text ? ` ${base}-text-error` : ''}`} />
        <FieldMessage id={`${base}-text-error`} message={errors.text} />
      </div>
      {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
      <button type="submit" className="btn btn-secondary ct-button" disabled={busy}>{t('correction.send')}</button>
    </form>
  );
}

function AppealForm({ complaint, client, t, language, onDone }) {
  const [grounds, setGrounds] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const base = `ct-appeal-${complaint.id}`;

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (grounds.trim().length < 15) {
      setError(t('field.too_short'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const result = await client.appeal(complaint.id, { grounds: grounds.trim(), expectedVersion: complaint.version });
      setMessage(null);
      setGrounds('');
      onDone(result.complaint, t('appeal.sent'));
    } catch (err) {
      setError(fieldErrors(t, err).grounds || '');
      setMessage({ tone: 'error', text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('mine.appeal')}</h4>
      <p className="ct-help">{t('mine.appealUntil', { date: formatDay(complaint.actions.appealUntil, language) })}</p>
      <div className="ct-field">
        <label htmlFor={`${base}-grounds`}>{t('appeal.grounds')}</label>
        <p id={`${base}-help`} className="ct-help">{t('appeal.groundsHelp')}</p>
        <textarea id={`${base}-grounds`} rows={3} maxLength={1000} dir="auto" value={grounds} onChange={(e) => setGrounds(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={`${base}-help${error ? ` ${base}-error` : ''}`} />
        <FieldMessage id={`${base}-error`} message={error} />
      </div>
      {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
      <button type="submit" className="btn btn-secondary ct-button" disabled={busy}>{t('appeal.send')}</button>
    </form>
  );
}

function ComplaintDetails({ complaint, config, client, t, language, onChanged, onRemoved }) {
  const [message, setMessage] = useState(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = complaint;
  const reasons = [...new Set(c.explanation.reasons)];

  const act = async (work, okText) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await work();
      setMessage({ tone: 'ok', text: okText });
      if (result && result.complaint) onChanged(result.complaint);
      return result;
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(t, err) });
      return null;
    } finally {
      setBusy(false);
    }
  };

  // The sub-forms are remounted or hidden after a change, so this component shows the confirmation.
  const done = (next, text) => {
    setMessage({ tone: 'ok', text });
    onChanged(next);
  };

  const confirm = () => act(() => client.confirmResolution(c.id), t('mine.confirmed'));
  const withdraw = async () => {
    const result = await act(() => client.withdraw(c.id), '');
    if (result) onRemoved(c.id, result.deleted ? t('mine.deleted') : t('mine.withdrawn'));
  };

  return (
    <div className="ct-details">
      <Facts
        items={[
          { label: t('mine.status'), value: labelFor(t, 'status', c.status) },
          { label: t('mine.category'), value: c.category ? labelFor(t, 'category', c.category) : labelFor(t, 'category', c.citizenCategory) },
          { label: t('mine.department'), value: c.department ? labelFor(t, 'dept', c.department) : '' },
          { label: t('form.ward'), value: c.wardId || '' },
          { label: t('mine.urgency'), value: labelFor(t, 'urgency', c.urgency) },
          { label: t('mine.stage'), value: c.stage ? labelFor(t, 'stage', c.stage) : '' },
          { label: t('mine.dueAt'), value: c.dueAt ? formatWhen(c.dueAt, language) : '' },
          { label: t('mine.appealLabel'), value: c.appeal ? labelFor(t, 'appealStatus', c.appeal.status) : '' },
        ]}
      />

      <h4 className="ct-h4">{t('mine.why')}</h4>
      <ul className="ct-list">
        <li>{t('explain.human')}</li>
        {reasons.map((r) => <li key={r}>{labelFor(t, 'reason', r)}</li>)}
        {c.urgencySources.map((s) => <li key={s}>{labelFor(t, 'source', s)}</li>)}
        {c.explanation.rejectReason ? <li>{labelFor(t, 'reasonCode', c.explanation.rejectReason)}</li> : null}
      </ul>

      <h4 className="ct-h4">{t('mine.timeline')}</h4>
      <ol className="ct-timeline">
        {c.timeline.map((entry, i) => (
          <li key={`${entry.at}-${i}`}>
            <time dateTime={entry.at}>{formatWhen(entry.at, language)}</time>
            <span>{timelineText(t, entry)}</span>
          </li>
        ))}
      </ol>

      <h4 className="ct-h4">{t('mine.stored')}</h4>
      {c.description.erased ? <p>{t('mine.erased')}</p> : <p className="ct-quote" dir="auto">{c.description.text}</p>}
      {c.description.additions.length ? (
        <>
          <h4 className="ct-h4">{t('mine.additions')}</h4>
          <ul className="ct-list">
            {c.description.additions.map((a, i) => <li key={`${a.at}-${i}`} dir="auto">{a.text === null ? t('mine.erased') : a.text}</li>)}
          </ul>
        </>
      ) : null}

      {c.corrections.length ? (
        <>
          <h4 className="ct-h4">{t('mine.corrections')}</h4>
          <ul className="ct-list">
            {c.corrections.map((corr) => (
              <li key={corr.id}>
                {t(`correction.field.${corr.field}`)}
                {corr.proposedCategory ? `: ${labelFor(t, 'category', corr.proposedCategory)}` : ''}
                {corr.proposedWardId ? `: ${corr.proposedWardId}` : ''}
                {' '}({labelFor(t, 'correctionStatus', corr.status)})
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <p className="ct-help">
        {c.retention && c.retention.eraseAt
          ? t('mine.retention', { erase: formatDay(c.retention.eraseAt, language), delete: formatDay(c.retention.deleteAt, language) })
          : t('mine.retentionOpen')}
      </p>

      {message && message.text ? <Notice tone={message.tone} live>{message.text}</Notice> : null}

      <div className="ct-actions">
        {c.actions.canConfirmResolution ? (
          <button type="button" className="btn btn-primary ct-button" onClick={confirm} disabled={busy}>{t('mine.confirm')}</button>
        ) : null}
        {c.actions.canWithdraw && !confirmWithdraw ? (
          <button type="button" className="btn btn-secondary ct-button" onClick={() => setConfirmWithdraw(true)} disabled={busy}>{t('mine.withdraw')}</button>
        ) : null}
      </div>
      {confirmWithdraw ? (
        <div className="ct-subform" role="group" aria-labelledby={`ct-withdraw-${c.id}`}>
          <p id={`ct-withdraw-${c.id}`}>{c.actions.withdrawDeletesNow ? t('mine.withdrawNow') : t('mine.withdrawErase', { days: config.policy.retention.withdrawnDeleteDays })}</p>
          <div className="ct-actions">
            <button type="button" className="btn btn-primary ct-button" onClick={withdraw} disabled={busy}>{t('mine.withdrawConfirm')}</button>
            <button type="button" className="btn btn-secondary ct-button" onClick={() => setConfirmWithdraw(false)}>{t('mine.cancel')}</button>
          </div>
        </div>
      ) : null}

      {c.actions.canAppeal ? <AppealForm complaint={c} client={client} t={t} language={language} onDone={done} /> : null}
      <CorrectionForm key={`${c.id}-${c.version}`} complaint={c} config={config} client={client} t={t} onDone={done} />
    </div>
  );
}

export default function MyComplaints({ items, nextCursor, loading, error, config, client, t, language, onChanged, onRemoved, onMore, onRetry }) {
  const [open, setOpen] = useState(null);
  const [removedText, setRemovedText] = useState('');

  const removed = (id, text) => {
    setRemovedText(text);
    setOpen(null);
    onRemoved(id);
  };

  return (
    <section className="ct-panel" aria-labelledby="ct-mine-heading">
      <h2 id="ct-mine-heading" className="ct-h2">{t('section.mine')}</h2>
      {removedText ? <Notice tone="ok" live>{removedText}</Notice> : null}
      {error ? (
        <Notice tone="error">
          <p className="ct-tight">{error}</p>
          <button type="button" className="btn btn-secondary ct-button" onClick={onRetry}>{t('retry')}</button>
        </Notice>
      ) : null}
      {loading && !items.length ? <p role="status">{t('loading')}</p> : null}
      {!loading && !error && !items.length ? <p>{t('mine.empty')}</p> : null}
      <ul className="ct-cards">
        {items.map((c) => {
          const expanded = open === c.id;
          return (
            <li key={c.id} className="ct-card">
              <div className="ct-card__head">
                <div>
                  <p className="ct-strong ct-tight">{t('mine.code')}: <span className="ct-code">{c.trackingCode}</span></p>
                  <p className="ct-tight">
                    <span className={`ct-badge ct-badge--${c.status}`}>{labelFor(t, 'status', c.status)}</span>
                    {c.urgency !== 'normal' ? <span className={`ct-badge ct-badge--${c.urgency}`}>{labelFor(t, 'urgency', c.urgency)}</span> : null}
                  </p>
                  <p className="ct-help ct-tight">{t('mine.filed')}: {formatWhen(c.createdAt, language)}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary ct-button"
                  aria-expanded={expanded}
                  aria-controls={`ct-mine-${c.id}`}
                  onClick={() => setOpen(expanded ? null : c.id)}
                >
                  {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                  {' '}{t('mine.more')}
                  <span className="ct-sr-only"> {c.trackingCode}</span>
                </button>
              </div>
              {expanded ? (
                <div id={`ct-mine-${c.id}`}>
                  <ComplaintDetails complaint={c} config={config} client={client} t={t} language={language} onChanged={onChanged} onRemoved={removed} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {nextCursor ? <button type="button" className="btn btn-secondary ct-button" onClick={onMore} disabled={loading}>{t('dash.loadMore')}</button> : null}
    </section>
  );
}
