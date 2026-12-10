import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { SIGN_CLASSES } from '../../services/roadSignInventoryService.js';
import {
  DAMAGE_TYPES,
  FACE_CONDITIONS,
  INSPECTION_CONDITIONS,
  OBSTRUCTION_CAUSES,
  assessInspection,
  validateInspectionInput,
} from '../../services/roadSignInspectionWorkflowService.js';
import {
  errorMessage,
  fieldErrors,
  fieldMessage,
  formatDate,
  formatDateTime,
  fromLocalInputValue,
  newRequestId,
  TILT_OPTIONS,
  toLocalInputValue,
  useInspectionData,
} from './inspectionUiHelpers.js';

function emptyObservation(openedAt) {
  return {
    condition: 'readable',
    obstructionPercent: '0',
    faceCondition: 'clear',
    tiltDeg: '0',
    damageType: 'none',
    obstructionCause: 'none',
    observedAt: toLocalInputValue(openedAt),
    note: '',
  };
}

function toPayload(obs, assetId) {
  const base = { assetId, condition: obs.condition, observedAt: fromLocalInputValue(obs.observedAt) };
  if (obs.note.trim()) base.note = obs.note.trim();
  if (obs.condition === 'possibly_missing') return base;
  return {
    ...base,
    obstructionPercent: obs.obstructionPercent === '' ? 0 : Number(obs.obstructionPercent),
    faceCondition: obs.faceCondition,
    tiltDeg: Number(obs.tiltDeg),
    damageType: obs.damageType,
    obstructionCause: obs.obstructionCause,
  };
}

function errorsByField(list) {
  const out = {};
  for (const e of list || []) if (!out[e.field]) out[e.field] = e.code;
  return out;
}

/** Form for recording one manual inspection of a sign from the inventory. */
export default function InspectionForm({ client, t, language, refreshKey, onChanged }) {
  const uid = useId();
  const id = (name) => `${uid}-${name}`;
  const summaryRef = useRef(null);
  const [openedAt] = useState(() => Date.now());
  const [segmentId, setSegmentId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [obs, setObs] = useState(() => emptyObservation(openedAt));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [locate, setLocate] = useState({ lat: '', lng: '', headingDeg: '', signClass: SIGN_CLASSES[0] });
  const [locateResult, setLocateResult] = useState(null);
  // Kept until the report is accepted, so a retry after a network failure cannot create a second report.
  const [requestId, setRequestId] = useState(newRequestId);

  const loadSegments = useCallback(() => client.listSegments(), [client]);
  const segments = useInspectionData(loadSegments, refreshKey);
  const loadAssets = useCallback(() => client.listAssets({}), [client]);
  const assets = useInspectionData(loadAssets, refreshKey);
  const loadHistory = useCallback(() => client.listReports({ assetId, limit: 10 }), [client, assetId]);
  const history = useInspectionData(assetId ? loadHistory : null, refreshKey);

  const allAssets = useMemo(() => assets.data?.items || [], [assets.data]);
  const segmentAssets = useMemo(() => allAssets.filter((a) => a.segmentId === segmentId), [allAssets, segmentId]);
  const asset = allAssets.find((a) => a.assetId === assetId) || null;
  const missing = obs.condition === 'possibly_missing';
  const inventoryError = segments.error || assets.error;

  const preview = useMemo(() => {
    if (!asset) return null;
    // The preview uses the time the form was opened so it stays a pure calculation.
    const openedIso = new Date(openedAt).toISOString();
    const check = validateInspectionInput({ ...toPayload(obs, asset.assetId), observedAt: openedIso }, { now: openedIso });
    return check.ok ? assessInspection(check.value, asset, openedIso) : null;
  }, [asset, obs, openedAt]);

  const update = (name, value) => setObs((prev) => ({ ...prev, [name]: value }));

  const describedBy = (name, extra) => [errors[name] ? id(`${name}-error`) : null, extra || null].filter(Boolean).join(' ') || undefined;
  const fieldError = (name) =>
    errors[name] ? (
      <p id={id(`${name}-error`)} className="rsi-field-error">
        {fieldMessage(t, errors[name])}
      </p>
    ) : null;

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    const payload = { ...toPayload(obs, assetId), clientRequestId: requestId };
    const local = validateInspectionInput(payload, { now: new Date().toISOString() });
    if (!local.ok) {
      setErrors(errorsByField(local.errors));
      setFormError(t('form.fixErrors'));
      summaryRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const result = await client.submitReport(payload);
      setErrors({});
      setRequestId(newRequestId());
      setObs(emptyObservation(Date.now()));
      onChanged(t('form.sent', { id: result.report.id }));
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(t, err));
      summaryRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLocate(event) {
    event.preventDefault();
    setLocateResult(null);
    const missing = {};
    for (const field of ['lat', 'lng']) {
      const value = String(locate[field]).trim();
      if (!value) missing[field] = 'required';
      else if (!Number.isFinite(Number(value))) missing[field] = 'out_of_range';
    }
    if (Object.keys(missing).length) {
      setLocateResult({ error: t('form.fixErrors'), fields: missing });
      return;
    }
    try {
      const result = await client.locateSign(locate);
      setLocateResult({ result });
      if (result.state === 'matched') {
        const found = allAssets.find((a) => a.assetId === result.best.assetId);
        if (found) {
          setSegmentId(found.segmentId);
          setAssetId(found.assetId);
        }
      }
    } catch (err) {
      setLocateResult({ error: errorMessage(t, err), fields: fieldErrors(err) });
    }
  }

  function locateMessage() {
    const r = locateResult?.result;
    if (!r) return '';
    if (r.state === 'matched') return t('match.matched', { assetId: r.best.assetId, distance: r.best.distanceM });
    if (r.state === 'ambiguous') return t('match.ambiguous', { list: r.candidates.map((c) => c.assetId).join(', ') });
    return t('match.unmatched_detection');
  }

  if (inventoryError) {
    return (
      <div role="alert" className="rsi-alert rsi-alert--error">
        <p>{errorMessage(t, inventoryError)}</p>
        <button type="button" className="rsi-button" onClick={() => onChanged()}>
          {t('retry')}
        </button>
      </div>
    );
  }

  return (
    <div className="rsi-form-wrap">
      <details className="rsi-details">
        <summary>{t('form.locate')}</summary>
        <form className="rsi-form rsi-form--inline" onSubmit={handleLocate} noValidate>
          <p className="rsi-help">{t('form.locateHelp')}</p>
          <div className="rsi-grid">
            <label className="rsi-label" htmlFor={id('loc-lat')}>
              {t('form.lat')}
              <input id={id('loc-lat')} className="rsi-input" inputMode="decimal" value={locate.lat} onChange={(e) => setLocate({ ...locate, lat: e.target.value })} aria-invalid={Boolean(locateResult?.fields?.lat)} />
            </label>
            <label className="rsi-label" htmlFor={id('loc-lng')}>
              {t('form.lng')}
              <input id={id('loc-lng')} className="rsi-input" inputMode="decimal" value={locate.lng} onChange={(e) => setLocate({ ...locate, lng: e.target.value })} aria-invalid={Boolean(locateResult?.fields?.lng)} />
            </label>
            <label className="rsi-label" htmlFor={id('loc-class')}>
              {t('form.signClass')}
              <select id={id('loc-class')} className="rsi-input" value={locate.signClass} onChange={(e) => setLocate({ ...locate, signClass: e.target.value })}>
                {SIGN_CLASSES.map((c) => (
                  <option key={c} value={c}>
                    {t(`signClass.${c}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="rsi-label" htmlFor={id('loc-heading')}>
              {t('form.heading')}
              <input id={id('loc-heading')} className="rsi-input" inputMode="numeric" value={locate.headingDeg} onChange={(e) => setLocate({ ...locate, headingDeg: e.target.value })} />
            </label>
          </div>
          <button type="submit" className="rsi-button">
            {t('form.find')}
          </button>
          {locateResult?.error ? (
            <p role="alert" className="rsi-field-error">
              {locateResult.error}
            </p>
          ) : null}
          {locateResult?.result ? <p role="status">{locateMessage()}</p> : null}
        </form>
      </details>

      <form className="rsi-form" onSubmit={handleSubmit} noValidate>
        <div ref={summaryRef} tabIndex={-1} className="rsi-form-summary">
          {formError ? (
            <p role="alert" className="rsi-alert rsi-alert--error">
              {formError}
            </p>
          ) : null}
        </div>

        <div className="rsi-grid">
          <label className="rsi-label" htmlFor={id('segment')}>
            {t('form.segment')}
            <select
              id={id('segment')}
              className="rsi-input"
              value={segmentId}
              onChange={(e) => {
                setSegmentId(e.target.value);
                setAssetId('');
              }}
            >
              <option value="">{segments.loading && !segments.data ? t('loading') : t('form.chooseSegment')}</option>
              {(segments.data?.items || []).map((s) => (
                <option key={s.segmentId} value={s.segmentId}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </label>

          <div>
            <label className="rsi-label" htmlFor={id('assetId')}>
              {t('form.sign')}
              <select
                id={id('assetId')}
                className="rsi-input"
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                aria-invalid={Boolean(errors.assetId)}
                aria-describedby={describedBy('assetId')}
              >
                <option value="">{t('form.chooseSign')}</option>
                {segmentAssets.map((a) => (
                  <option key={a.assetId} value={a.assetId}>
                    {a.assetId}: {t('form.signOption', { signClass: t(`signClass.${a.signClass}`), chainage: a.chainageM ?? '?', zone: t(`zone.${a.zone}`) })}
                  </option>
                ))}
              </select>
            </label>
            {fieldError('assetId')}
          </div>
        </div>

        {asset ? (
          <div className="rsi-sign-facts" aria-live="polite">
            <p>
              <span className={`rsi-badge rsi-badge--zone-${asset.zone}`}>{t(`zone.${asset.zone}`)}</span>{' '}
              {asset.overdue ? <span className="rsi-badge rsi-badge--warn">{t('form.overdue')}</span> : null}
            </p>
            <p>
              {t('form.signFacts', {
                date: asset.lastInspectedAt ? formatDate(asset.lastInspectedAt, language) : t('form.never'),
                status: t(`assetStatus.${asset.status || 'active'}`),
              })}
            </p>
            <details className="rsi-details">
              <summary>{t('form.history')}</summary>
              {history.loading ? (
                <p role="status">{t('loading')}</p>
              ) : (history.data?.items || []).length === 0 ? (
                <p>{t('form.noHistory')}</p>
              ) : (
                <ul className="rsi-plain-list">
                  {history.data.items.map((r) => (
                    <li key={r.id}>
                      {t('form.historyItem', {
                        date: formatDateTime(r.observation?.observedAt || r.createdAt, language),
                        condition: t(`condition.${r.observation?.condition}`),
                        status: t(`reportStatus.${r.status}`),
                      })}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </div>
        ) : null}

        <fieldset className="rsi-fieldset" aria-describedby={describedBy('condition')}>
          <legend>{t('form.condition')}</legend>
          <div className="rsi-choice-row">
            {INSPECTION_CONDITIONS.map((c) => (
              <label key={c} className="rsi-choice">
                <input type="radio" name={id('condition')} value={c} checked={obs.condition === c} onChange={() => update('condition', c)} />
                <span>{t(`condition.${c}`)}</span>
              </label>
            ))}
          </div>
          {fieldError('condition')}
        </fieldset>

        {missing ? (
          <p className="rsi-help rsi-help--notice">{t('form.missingHint')}</p>
        ) : (
          <div className="rsi-grid">
            <div>
              <label className="rsi-label" htmlFor={id('obstructionPercent')}>
                {t('form.obstruction')}
                <input
                  id={id('obstructionPercent')}
                  className="rsi-input"
                  type="number"
                  min="0"
                  max="100"
                  step="5"
                  inputMode="numeric"
                  value={obs.obstructionPercent}
                  onChange={(e) => update('obstructionPercent', e.target.value)}
                  aria-invalid={Boolean(errors.obstructionPercent)}
                  aria-describedby={describedBy('obstructionPercent')}
                />
              </label>
              {fieldError('obstructionPercent')}
            </div>
            <div>
              <label className="rsi-label" htmlFor={id('faceCondition')}>
                {t('form.face')}
                <select id={id('faceCondition')} className="rsi-input" value={obs.faceCondition} onChange={(e) => update('faceCondition', e.target.value)} aria-invalid={Boolean(errors.faceCondition)} aria-describedby={describedBy('faceCondition')}>
                  {FACE_CONDITIONS.map((f) => (
                    <option key={f} value={f}>
                      {t(`face.${f}`)}
                    </option>
                  ))}
                </select>
              </label>
              {fieldError('faceCondition')}
            </div>
            <div>
              <label className="rsi-label" htmlFor={id('tiltDeg')}>
                {t('form.tilt')}
                <select id={id('tiltDeg')} className="rsi-input" value={obs.tiltDeg} onChange={(e) => update('tiltDeg', e.target.value)}>
                  {TILT_OPTIONS.map((deg) => (
                    <option key={deg} value={String(deg)}>
                      {t(`tilt.${deg}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <label className="rsi-label" htmlFor={id('damageType')}>
                {t('form.damage')}
                <select id={id('damageType')} className="rsi-input" value={obs.damageType} onChange={(e) => update('damageType', e.target.value)} aria-invalid={Boolean(errors.damageType)} aria-describedby={describedBy('damageType')}>
                  {DAMAGE_TYPES.map((d) => (
                    <option key={d} value={d}>
                      {t(`damage.${d}`)}
                    </option>
                  ))}
                </select>
              </label>
              {fieldError('damageType')}
            </div>
            <div>
              <label className="rsi-label" htmlFor={id('obstructionCause')}>
                {t('form.cause')}
                <select id={id('obstructionCause')} className="rsi-input" value={obs.obstructionCause} onChange={(e) => update('obstructionCause', e.target.value)} aria-invalid={Boolean(errors.obstructionCause)} aria-describedby={describedBy('obstructionCause')}>
                  {OBSTRUCTION_CAUSES.map((c) => (
                    <option key={c} value={c}>
                      {t(`cause.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              {fieldError('obstructionCause')}
            </div>
          </div>
        )}

        <div className="rsi-grid">
          <div>
            <label className="rsi-label" htmlFor={id('observedAt')}>
              {t('form.observedAt')}
              <input id={id('observedAt')} className="rsi-input" type="datetime-local" value={obs.observedAt} onChange={(e) => update('observedAt', e.target.value)} aria-invalid={Boolean(errors.observedAt)} aria-describedby={describedBy('observedAt')} />
            </label>
            {fieldError('observedAt')}
          </div>
          <div>
            <label className="rsi-label" htmlFor={id('note')}>
              {t('form.note')}
              <textarea id={id('note')} className="rsi-input" rows={2} maxLength={280} value={obs.note} onChange={(e) => update('note', e.target.value)} aria-invalid={Boolean(errors.note)} aria-describedby={describedBy('note', id('note-help'))} />
            </label>
            {fieldError('note')}
          </div>
        </div>
        <p id={id('note-help')} className="rsi-help">
          {t('form.noteHelp')}
        </p>

        {preview ? (
          <div className="rsi-preview" aria-live="polite">
            <p>
              <strong>
                {t('form.preview', { finding: t(`finding.${preview.finding}`), band: t(`band.${preview.priority.band}`), score: preview.priority.score })}
              </strong>
            </p>
            <p className="rsi-help">{t('form.previewNote')}</p>
          </div>
        ) : null}

        <button type="submit" className="rsi-button rsi-button--primary" disabled={submitting} aria-busy={submitting}>
          {submitting ? t('form.sending') : t('form.submit')}
        </button>
      </form>
    </div>
  );
}
