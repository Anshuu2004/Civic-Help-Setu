import { useCallback, useId, useMemo, useState } from 'react';
import { SIGN_CLASSES, ZONES } from '../../services/roadSignInventoryService.js';
import { ASSET_STATUSES, CHANGE_STATUSES, CHANGE_TYPES } from '../../services/roadSignInspectionWorkflowService.js';
import { errorMessage, fieldErrors, fieldMessage, formatDateTime, isConflict, noteError, useInspectionData, whoLabel } from './inspectionUiHelpers.js';

/** A number from a text input, or undefined when blank (so the server reports it as missing). */
function numberOrUndefined(value) {
  const text = String(value).trim();
  return text === '' ? undefined : Number(text);
}

/** Same rules as the server, checked first so field messages show in live mode too. */
function localChangeErrors({ type, assetId, segmentId, lat, lng, facingDeg, reason }) {
  const errors = { ...noteError(reason, 'reason') };
  const numberIn = (value, field, lo, hi, integer = false) => {
    const n = numberOrUndefined(value);
    if (n === undefined) errors[field] = 'required';
    else if (!Number.isFinite(n) || n < lo || n > hi || (integer && !Number.isInteger(n))) errors[field] = 'out_of_range';
  };
  if (type !== 'add_sign' && !assetId) errors.assetId = 'required';
  if (type === 'add_sign') {
    if (!segmentId) errors['changes.segmentId'] = 'required';
    numberIn(lat, 'changes.lat', -90, 90);
    numberIn(lng, 'changes.lng', -180, 180);
    numberIn(facingDeg, 'changes.facingDeg', 0, 359, true);
  } else if (type === 'update_details' && String(facingDeg).trim() !== '') {
    numberIn(facingDeg, 'changes.facingDeg', 0, 359, true);
  }
  return errors;
}

function describeValues(t, values) {
  if (!values) return '-';
  return Object.entries(values)
    .map(([key, value]) => {
      if (value === null || value === undefined) return '-';
      if (key === 'status') return t(`assetStatus.${value}`);
      if (key === 'zone') return t(`zone.${value}`);
      if (key === 'signClass') return t(`signClass.${value}`);
      if (key === 'facingDeg') return `${value}°`;
      return String(value);
    })
    .join(', ');
}

function ChangeForm({ client, t, refreshKey, onChanged, draft }) {
  const uid = useId();
  const id = (name) => `${uid}-${name}`;
  const [type, setType] = useState(draft?.type || CHANGE_TYPES[0]);
  const [assetId, setAssetId] = useState(draft?.assetId || '');
  const [status, setStatus] = useState(draft?.changes?.status || 'missing');
  const [facingDeg, setFacingDeg] = useState('');
  const [zone, setZone] = useState(ZONES[0]);
  const [segmentId, setSegmentId] = useState('');
  const [signClass, setSignClass] = useState(SIGN_CLASSES[0]);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});

  const loadAssets = useCallback(() => client.listAssets({}), [client]);
  const assets = useInspectionData(loadAssets, refreshKey);
  const loadSegments = useCallback(() => client.listSegments(), [client]);
  const segments = useInspectionData(loadSegments, refreshKey);

  function body() {
    const base = { type, reason: reason.trim() };
    if (draft?.taskId) base.taskId = draft.taskId;
    if (type === 'set_status') return { ...base, assetId, changes: { status } };
    if (type === 'update_details') {
      const changes = { zone };
      const facing = numberOrUndefined(facingDeg);
      if (facing !== undefined) changes.facingDeg = facing;
      return { ...base, assetId, changes };
    }
    return { ...base, changes: { segmentId, signClass, lat: numberOrUndefined(lat), lng: numberOrUndefined(lng), facingDeg: numberOrUndefined(facingDeg), zone } };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const local = localChangeErrors({ type, assetId, segmentId, lat, lng, facingDeg, reason });
    setErrors(local);
    if (Object.keys(local).length) {
      setError(t('form.fixErrors'));
      return;
    }
    setBusy(true);
    try {
      const result = await client.proposeChange(body());
      setReason('');
      onChanged(t('changes.sent', { id: result.change.id }));
    } catch (err) {
      setError(errorMessage(t, err));
      setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  const err = (field) =>
    errors[field] ? (
      <p id={id(`${field}-error`)} className="rsi-field-error">
        {fieldMessage(t, errors[field])}
      </p>
    ) : null;
  const invalid = (field) => ({ 'aria-invalid': Boolean(errors[field]), 'aria-describedby': errors[field] ? id(`${field}-error`) : undefined });

  return (
    <form className="rsi-form" onSubmit={handleSubmit} noValidate>
      <h3 className="rsi-card-title">{t('changes.propose')}</h3>
      <p className="rsi-help">{t('changes.approvalNote')}</p>
      <div className="rsi-grid">
        <label className="rsi-label" htmlFor={id('type')}>
          {t('changes.type')}
          <select id={id('type')} className="rsi-input" value={type} onChange={(e) => setType(e.target.value)}>
            {CHANGE_TYPES.map((c) => (
              <option key={c} value={c}>
                {t(`changeType.${c}`)}
              </option>
            ))}
          </select>
        </label>

        {type !== 'add_sign' ? (
          <div>
            <label className="rsi-label" htmlFor={id('asset')}>
              {t('changes.sign')}
              <select id={id('asset')} className="rsi-input" value={assetId} onChange={(e) => setAssetId(e.target.value)} {...invalid('assetId')}>
                <option value="">{t('form.chooseSign')}</option>
                {(assets.data?.items || []).map((a) => (
                  <option key={a.assetId} value={a.assetId}>
                    {a.assetId}: {t(`signClass.${a.signClass}`)} ({t(`assetStatus.${a.status || 'active'}`)})
                  </option>
                ))}
              </select>
            </label>
            {err('assetId')}
          </div>
        ) : (
          <div>
            <label className="rsi-label" htmlFor={id('segment')}>
              {t('changes.segment')}
              <select id={id('segment')} className="rsi-input" value={segmentId} onChange={(e) => setSegmentId(e.target.value)} {...invalid('changes.segmentId')}>
                <option value="">{t('form.chooseSegment')}</option>
                {(segments.data?.items || []).map((s) => (
                  <option key={s.segmentId} value={s.segmentId}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            {err('changes.segmentId')}
          </div>
        )}

        {type === 'set_status' ? (
          <label className="rsi-label" htmlFor={id('status')}>
            {t('changes.newStatus')}
            <select id={id('status')} className="rsi-input" value={status} onChange={(e) => setStatus(e.target.value)}>
              {ASSET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`assetStatus.${s}`)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {type === 'add_sign' ? (
          <>
            <label className="rsi-label" htmlFor={id('signClass')}>
              {t('changes.signClass')}
              <select id={id('signClass')} className="rsi-input" value={signClass} onChange={(e) => setSignClass(e.target.value)}>
                {SIGN_CLASSES.map((c) => (
                  <option key={c} value={c}>
                    {t(`signClass.${c}`)}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <label className="rsi-label" htmlFor={id('lat')}>
                {t('changes.lat')}
                <input id={id('lat')} className="rsi-input" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} {...invalid('changes.lat')} />
              </label>
              {err('changes.lat')}
            </div>
            <div>
              <label className="rsi-label" htmlFor={id('lng')}>
                {t('changes.lng')}
                <input id={id('lng')} className="rsi-input" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} {...invalid('changes.lng')} />
              </label>
              {err('changes.lng')}
            </div>
          </>
        ) : null}

        {type !== 'set_status' ? (
          <>
            <div>
              <label className="rsi-label" htmlFor={id('facing')}>
                {t('changes.facing')}
                <input id={id('facing')} className="rsi-input" inputMode="numeric" value={facingDeg} onChange={(e) => setFacingDeg(e.target.value)} {...invalid('changes.facingDeg')} />
              </label>
              {err('changes.facingDeg')}
            </div>
            <label className="rsi-label" htmlFor={id('zone')}>
              {t('changes.zone')}
              <select id={id('zone')} className="rsi-input" value={zone} onChange={(e) => setZone(e.target.value)}>
                {ZONES.map((z) => (
                  <option key={z} value={z}>
                    {t(`zone.${z}`)}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
      </div>
      <label className="rsi-label" htmlFor={id('reason')}>
        {t('changes.reason')}
        <textarea id={id('reason')} className="rsi-input" rows={2} maxLength={280} value={reason} onChange={(e) => setReason(e.target.value)} {...invalid('reason')} />
      </label>
      {err('reason')}
      <button type="submit" className="rsi-button rsi-button--primary" disabled={busy}>
        {t('changes.submit')}
      </button>
      {error ? (
        <p role="alert" className="rsi-field-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function ChangeCard({ change, client, t, language, actor, onChanged }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const pending = change.status === 'pending_approval';
  const isSupervisor = actor?.role === 'supervisor';
  const own = Boolean(actor) && change.proposedBy === actor.ref;
  const canDecide = pending && isSupervisor && !own && change.auditCheck?.ok !== false;

  async function decide(decision) {
    setError('');
    const local = noteError(note, 'note') || {};
    setErrors(local);
    if (Object.keys(local).length) {
      setError(t('form.fixErrors'));
      return;
    }
    setBusy(true);
    try {
      await client.reviewChange(change.id, { decision, note, expectedVersion: change.version });
      onChanged(t('changes.decided'));
    } catch (err) {
      setError(errorMessage(t, err));
      setErrors(fieldErrors(err));
      if (isConflict(err)) onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rsi-card" aria-labelledby={`${uid}-title`}>
      <header className="rsi-card-header">
        <h3 id={`${uid}-title`} className="rsi-card-title">
          {t('changes.heading', { type: t(`changeType.${change.type}`), assetId: change.assetId })}
        </h3>
        <p className="rsi-badges">
          <span className="rsi-badge">{t(`changeStatus.${change.status}`)}</span>
        </p>
      </header>
      <p>{t('changes.detail', { after: describeValues(t, change.changes), before: describeValues(t, change.before) })}</p>
      <p className="rsi-quote">{change.reason}</p>
      <p className="rsi-help">
        {t('history.entry', { date: formatDateTime(change.createdAt, language), action: t('action.proposed'), who: whoLabel(t, change.proposedBy, change.proposedRole, actor) })}
      </p>
      {change.decision?.note ? <p className="rsi-quote">{change.decision.note}</p> : null}
      {pending ? (
        <div className="rsi-actions">
          <label className="rsi-label" htmlFor={`${uid}-note`}>
            {t('queue.reason')}
            <textarea
              id={`${uid}-note`}
              className="rsi-input"
              rows={2}
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={Boolean(errors.note)}
              aria-describedby={errors.note ? `${uid}-note-error` : undefined}
            />
          </label>
          {errors.note ? (
            <p id={`${uid}-note-error`} className="rsi-field-error">
              {fieldMessage(t, errors.note)}
            </p>
          ) : null}
          {!isSupervisor ? <p className="rsi-help">{t('changes.supervisorOnly')}</p> : own ? <p className="rsi-help">{t('changes.ownChange')}</p> : null}
          <div className="rsi-button-row">
            <button type="button" className="rsi-button rsi-button--primary" disabled={busy || !canDecide} onClick={() => decide('approve')}>
              {t('queue.approve')}
            </button>
            <button type="button" className="rsi-button rsi-button--danger" disabled={busy || !canDecide} onClick={() => decide('reject')}>
              {t('queue.reject')}
            </button>
          </div>
          {error ? (
            <p role="alert" className="rsi-field-error">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/** Propose inventory changes and decide them. The inventory changes only after a different supervisor approves. */
export default function InventoryChangePanel({ client, t, language, actor, refreshKey, onChanged, draft, draftKey }) {
  const uid = useId();
  const [status, setStatus] = useState('pending_approval');
  const load = useCallback(() => client.listChanges({ status: status === 'all' ? undefined : status, limit: 100 }), [client, status]);
  const { data, error, loading } = useInspectionData(load, refreshKey);
  const items = useMemo(() => data?.items || [], [data]);

  return (
    <div>
      <ChangeForm key={draftKey} client={client} t={t} refreshKey={refreshKey} onChanged={onChanged} draft={draft} />
      <div className="rsi-toolbar">
        <label className="rsi-label rsi-label--inline" htmlFor={`${uid}-status`}>
          {t('queue.show')}
          <select id={`${uid}-status`} className="rsi-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {CHANGE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`changeStatus.${s}`)}
              </option>
            ))}
            <option value="all">{t('filter.all')}</option>
          </select>
        </label>
      </div>
      {loading && !data ? <p role="status">{t('loading')}</p> : null}
      {error ? (
        <div role="alert" className="rsi-alert rsi-alert--error">
          <p>{errorMessage(t, error)}</p>
          <button type="button" className="rsi-button" onClick={() => onChanged()}>
            {t('retry')}
          </button>
        </div>
      ) : null}
      {!error && data && items.length === 0 ? <p>{t('changes.empty')}</p> : null}
      <ul className="rsi-card-list">
        {items.map((change) => (
          <li key={`${change.id}:${change.version}`}>
            <ChangeCard change={change} client={client} t={t} language={language} actor={actor} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </div>
  );
}
