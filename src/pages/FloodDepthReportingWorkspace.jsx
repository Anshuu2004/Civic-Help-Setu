/**
 * Flood depth reports and advisories (#2748).
 *
 * Three sections on one page:
 *   - Report flooding: a resident files a structured report (area, optional reference
 *     marker reading, date and time, optional landmark). Receipts are kept on this
 *     device only, so the person can check what happened to the report.
 *   - Flood dashboard: published advisories per area with depth range, uncertainty,
 *     evidence used and left out, validity, report locations and notifications.
 *   - Authority review: duty and emergency officers approve, reject or correct pending
 *     advisories and enter official gauge, rainfall and elevation readings.
 *
 * All decisions are made by the server (api/_lib/handlers/flood-depth-reports.js) using
 * the deterministic estimation service; this page only shows the results. It never
 * shows an evacuation instruction.
 */
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { LanguageContext } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { createFloodDepthReportsClient, floodApiErrorKey, newIdempotencyKey } from '../services/floodDepthReportsApi.js';
import { describeFloodCode, floodText, levelWord, resolveFloodLocale, sourceKindLabel } from '../services/floodReportingI18n.js';

const RECEIPTS_KEY = 'civic.floodDepthReceipts.v1';
const TABS = ['report', 'dashboard', 'review'];
const LEVEL_COLOURS = {
  none: 'var(--border-light, #cbd5e1)',
  info: '#2563eb',
  watch: '#ca8a04',
  warning: '#ea580c',
  emergency_candidate: '#b91c1c',
};

const card = {
  background: 'var(--bg-card, #fff)',
  border: '1px solid var(--border-light, #e2e8f0)',
  borderRadius: '0.75rem',
  padding: '1rem',
};
const grid = { display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))' };
const fieldStyle = { display: 'grid', gap: '0.3rem', marginBottom: '0.9rem' };
const inputStyle = { minHeight: '2.75rem', padding: '0.5rem 0.65rem', borderRadius: '0.45rem', border: '1px solid var(--border-light, #94a3b8)', font: 'inherit', maxWidth: '100%' };
const buttonStyle = { minHeight: '2.75rem', padding: '0.5rem 1rem', borderRadius: '0.45rem', font: 'inherit', cursor: 'pointer', border: '1px solid var(--border-light, #94a3b8)' };
const primaryButton = { ...buttonStyle, background: 'var(--primary, #1d4ed8)', color: '#fff', borderColor: 'transparent' };
const hintStyle = { margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary, #475569)' };
const errorText = { margin: 0, fontSize: '0.85rem', color: '#b91c1c', fontWeight: 600 };

function loadReceipts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECEIPTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.id === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveReceipts(list) {
  try {
    localStorage.setItem(RECEIPTS_KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // storage full or blocked: the receipt is still shown on screen
  }
}

function localDateTimeValue(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatTime(iso, locale) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString(locale === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return d.toISOString();
  }
}

function depthText(t, range) {
  if (!range) return t('depthNone');
  if (range.highCm === null) return t('depthLower', { low: range.lowCm });
  return t('depthRange', { low: range.lowCm, high: range.highCm });
}

function LevelBadge({ level, locale }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.15rem 0.55rem',
        borderRadius: '999px',
        border: `2px solid ${LEVEL_COLOURS[level] || LEVEL_COLOURS.none}`,
        fontWeight: 700,
        fontSize: '0.85rem',
      }}
    >
      {levelWord(locale, level)}
    </span>
  );
}

function StatusLine({ message, tone = 'status' }) {
  if (!message) return null;
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} style={tone === 'error' ? errorText : { ...hintStyle, fontWeight: 600 }}>
      {message}
    </p>
  );
}

/* ------------------------------------------------------------------ report form */

const EMPTY_FORM = { areaId: '', siteId: '', referenceObjectId: '', visibleAboveWaterCm: '', readingToleranceCm: '5', band: '', observedAt: '', landmark: '' };

function fieldForError(field) {
  if (field === 'measurement' || field === 'measurement.type') return 'band';
  if (field.startsWith('measurement.')) return field.slice('measurement.'.length);
  return field;
}

function ReportForm({ api, meta, t, locale, canSubmit, onReceipt }) {
  const uid = useId();
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, observedAt: localDateTimeValue(Date.now()) }));
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ text: '', tone: 'status' });
  const [receipt, setReceipt] = useState(null);
  const summaryRef = useRef(null);
  const keyRef = useRef(null);

  const sites = useMemo(() => meta.sites.filter((s) => s.areaId === form.areaId), [meta.sites, form.areaId]);
  const site = sites.find((s) => s.siteId === form.siteId) || null;
  const useMarker = Boolean(site);

  const update = (name, value) => {
    keyRef.current = null;
    setForm((prev) => {
      const next = { ...prev, [name]: value };
      if (name === 'areaId') {
        next.siteId = '';
        next.referenceObjectId = '';
      }
      if (name === 'siteId') {
        const chosen = meta.sites.find((s) => s.siteId === value);
        next.referenceObjectId = chosen && chosen.referenceObjects.length === 1 ? chosen.referenceObjects[0].id : '';
      }
      return next;
    });
  };

  const validateLocally = () => {
    const e = {};
    if (!form.areaId) e.areaId = 'unknown_area';
    if (!form.observedAt || Number.isNaN(new Date(form.observedAt).getTime())) e.observedAt = 'invalid_time';
    if (useMarker) {
      if (!form.referenceObjectId) e.referenceObjectId = 'unknown_reference_object';
      const v = Number(form.visibleAboveWaterCm);
      if (form.visibleAboveWaterCm === '' || !Number.isFinite(v) || v < 0) e.visibleAboveWaterCm = 'out_of_range';
    } else if (!form.band) {
      e.band = 'invalid_band';
    }
    return e;
  };

  const focusSummary = () => setTimeout(() => summaryRef.current && summaryRef.current.focus(), 0);

  const submit = async (event) => {
    event.preventDefault();
    setMessage({ text: '', tone: 'status' });
    const local = validateLocally();
    setErrors(local);
    if (Object.keys(local).length) {
      focusSummary();
      return;
    }
    const body = {
      areaId: form.areaId,
      observedAt: new Date(form.observedAt).toISOString(),
      ...(form.landmark.trim() ? { landmark: form.landmark.trim() } : {}),
      ...(useMarker
        ? {
            siteId: form.siteId,
            measurement: {
              type: 'reference',
              referenceObjectId: form.referenceObjectId,
              visibleAboveWaterCm: Number(form.visibleAboveWaterCm),
              readingToleranceCm: Number(form.readingToleranceCm),
            },
          }
        : { measurement: { type: 'visual', band: form.band } }),
    };
    if (!keyRef.current) keyRef.current = newIdempotencyKey();
    setSubmitting(true);
    try {
      const result = await api.submitReport(body, { locale, idempotencyKey: keyRef.current });
      keyRef.current = null;
      setReceipt(result.status);
      setErrors({});
      onReceipt({ id: result.report.id, at: result.report.receivedAt, areaLabel: result.status.areaLabel });
      setForm({ ...EMPTY_FORM, observedAt: localDateTimeValue(Date.now()) });
    } catch (err) {
      const fieldErrors = {};
      for (const d of err.details || []) {
        if (d && typeof d.field === 'string') fieldErrors[fieldForError(d.field)] = d.code;
      }
      setErrors(fieldErrors);
      setMessage({ text: floodText(locale, floodApiErrorKey(err)), tone: 'error' });
      if (Object.keys(fieldErrors).length) focusSummary();
    } finally {
      setSubmitting(false);
    }
  };

  const errorId = (name) => `${uid}-${name}-error`;
  const hintId = (name) => `${uid}-${name}-hint`;
  const describedBy = (name, hint = false) => [hint ? hintId(name) : null, errors[name] ? errorId(name) : null].filter(Boolean).join(' ') || undefined;
  const fieldError = (name) => (errors[name] ? <p id={errorId(name)} style={errorText}>{t(`error.${errors[name]}`)}</p> : null);
  const errorEntries = Object.entries(errors);

  return (
    <section aria-labelledby={`${uid}-title`} style={card}>
      <h2 id={`${uid}-title`} style={{ marginTop: 0, fontSize: '1.2rem' }}>{t('formTitle')}</h2>
      <p style={hintStyle}>{t('formIntro')}</p>
      {!canSubmit && <p role="note" style={{ ...hintStyle, fontWeight: 600, marginTop: '0.5rem' }}>{t('signInRequired')}</p>}

      {errorEntries.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} role="alert" style={{ ...card, borderColor: '#b91c1c', margin: '0.75rem 0' }}>
          <p style={{ margin: '0 0 0.35rem', fontWeight: 700 }}>{t('errorSummary')}</p>
          <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
            {errorEntries.map(([name, code]) => (
              <li key={name}>
                <a href={`#${uid}-${name}`}>{t(`error.${code}`)}</a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={submit} noValidate style={{ marginTop: '0.75rem' }}>
        <div style={fieldStyle}>
          <label htmlFor={`${uid}-areaId`}>{t('area')}</label>
          <select id={`${uid}-areaId`} required value={form.areaId} onChange={(e) => update('areaId', e.target.value)} aria-invalid={Boolean(errors.areaId)} aria-describedby={describedBy('areaId')} style={inputStyle}>
            <option value="">{t('areaPlaceholder')}</option>
            {meta.areas.map((a) => <option key={a.areaId} value={a.areaId}>{a.label}</option>)}
          </select>
          {fieldError('areaId')}
        </div>

        <div style={fieldStyle}>
          <label htmlFor={`${uid}-siteId`}>{t('site')}</label>
          <select id={`${uid}-siteId`} value={form.siteId} onChange={(e) => update('siteId', e.target.value)} disabled={!form.areaId} aria-invalid={Boolean(errors.siteId)} aria-describedby={describedBy('siteId', true)} style={inputStyle}>
            <option value="">{t('siteNone')}</option>
            {sites.map((s) => <option key={s.siteId} value={s.siteId}>{s.label}</option>)}
          </select>
          <p id={hintId('siteId')} style={hintStyle}>{t('siteHint')}</p>
          {fieldError('siteId')}
        </div>

        {useMarker ? (
          <fieldset style={{ border: '1px solid var(--border-light, #e2e8f0)', borderRadius: '0.5rem', padding: '0.75rem', marginBottom: '0.9rem' }}>
            <legend>{site.label}</legend>
            <div style={fieldStyle}>
              <label htmlFor={`${uid}-referenceObjectId`}>{t('referenceObject')}</label>
              <select id={`${uid}-referenceObjectId`} value={form.referenceObjectId} onChange={(e) => update('referenceObjectId', e.target.value)} aria-invalid={Boolean(errors.referenceObjectId)} aria-describedby={describedBy('referenceObjectId')} style={inputStyle}>
                <option value="">—</option>
                {site.referenceObjects.map((r) => <option key={r.id} value={r.id}>{`${r.id} (${t('heightCm', { height: r.heightCm })})`}</option>)}
              </select>
              {fieldError('referenceObjectId')}
            </div>
            <div style={fieldStyle}>
              <label htmlFor={`${uid}-visibleAboveWaterCm`}>{t('visibleAbove')}</label>
              <input id={`${uid}-visibleAboveWaterCm`} type="number" inputMode="numeric" min="0" step="1" value={form.visibleAboveWaterCm} onChange={(e) => update('visibleAboveWaterCm', e.target.value)} aria-invalid={Boolean(errors.visibleAboveWaterCm)} aria-describedby={describedBy('visibleAboveWaterCm', true)} style={inputStyle} />
              <p id={hintId('visibleAboveWaterCm')} style={hintStyle}>{t('visibleAboveHint')}</p>
              {fieldError('visibleAboveWaterCm')}
            </div>
            <div style={fieldStyle}>
              <label htmlFor={`${uid}-readingToleranceCm`}>{t('tolerance')}</label>
              <select id={`${uid}-readingToleranceCm`} value={form.readingToleranceCm} onChange={(e) => update('readingToleranceCm', e.target.value)} aria-invalid={Boolean(errors.readingToleranceCm)} aria-describedby={describedBy('readingToleranceCm')} style={inputStyle}>
                {meta.toleranceOptionsCm.map((cm) => <option key={cm} value={String(cm)}>{t('toleranceOption', { cm })}</option>)}
              </select>
              {fieldError('readingToleranceCm')}
            </div>
          </fieldset>
        ) : (
          <fieldset id={`${uid}-band`} aria-describedby={describedBy('band', true)} style={{ border: '1px solid var(--border-light, #e2e8f0)', borderRadius: '0.5rem', padding: '0.75rem', marginBottom: '0.9rem' }}>
            <legend>{t('band')}</legend>
            <p id={hintId('band')} style={hintStyle}>{t('bandHint')}</p>
            {meta.visualBands.map((band) => (
              <label key={band} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minHeight: '2.5rem' }}>
                <input type="radio" name={`${uid}-band`} value={band} checked={form.band === band} onChange={() => update('band', band)} />
                {t(`band.${band}`)}
              </label>
            ))}
            {fieldError('band')}
          </fieldset>
        )}

        <div style={fieldStyle}>
          <label htmlFor={`${uid}-observedAt`}>{t('observedAt')}</label>
          <input id={`${uid}-observedAt`} type="datetime-local" required value={form.observedAt} onChange={(e) => update('observedAt', e.target.value)} aria-invalid={Boolean(errors.observedAt)} aria-describedby={describedBy('observedAt')} style={inputStyle} />
          {fieldError('observedAt')}
        </div>

        <div style={fieldStyle}>
          <label htmlFor={`${uid}-landmark`}>{t('landmark')}</label>
          <input id={`${uid}-landmark`} type="text" maxLength={80} autoComplete="off" value={form.landmark} onChange={(e) => update('landmark', e.target.value)} aria-invalid={Boolean(errors.landmark)} aria-describedby={describedBy('landmark', true)} style={inputStyle} />
          <p id={hintId('landmark')} style={hintStyle}>{t('landmarkHint')}</p>
          {fieldError('landmark')}
        </div>

        <button type="submit" disabled={submitting || !canSubmit} aria-disabled={submitting || !canSubmit} style={primaryButton}>
          {submitting ? t('submitting') : t('submit')}
        </button>
        <StatusLine message={message.text} tone={message.tone} />
      </form>

      {receipt && (
        <div role="status" style={{ ...card, marginTop: '1rem', borderColor: '#15803d' }}>
          <h3 style={{ marginTop: 0, fontSize: '1.05rem' }}>{t('receiptTitle')}</h3>
          <p style={{ margin: '0.25rem 0' }}>
            {t('receiptId')}: <strong>{receipt.reportId}</strong>
          </p>
          <ReportStatusDetails status={receipt} t={t} locale={locale} />
          <p style={hintStyle}>{t('receiptSaved')}</p>
          <p style={hintStyle}>{t('receiptNotOrder')}</p>
        </div>
      )}
    </section>
  );
}

function ReportStatusDetails({ status, t, locale }) {
  const a = status.assessment;
  const usedAs = status.usedAs === 'excluded'
    ? t('usedAs.excluded', { reasons: status.excludedReasons.map((c) => describeFloodCode(locale, c)).join(', ') })
    : t(`usedAs.${status.usedAs}`);
  return (
    <>
      <p style={{ margin: '0.25rem 0' }}>{a ? t(`status.${a.status}`) : t('status.received')}</p>
      {a && a.level && a.level !== 'none' && (
        <p style={{ margin: '0.25rem 0' }}>
          <LevelBadge level={a.level} locale={locale} /> {depthText(t, a.depthRangeCm)}
        </p>
      )}
      <p style={hintStyle}>{usedAs}</p>
    </>
  );
}

function SavedReceipts({ api, t, locale, receipts }) {
  const [statuses, setStatuses] = useState({});
  const [messages, setMessages] = useState({});
  const check = async (id) => {
    setMessages((m) => ({ ...m, [id]: '' }));
    try {
      const result = await api.getReportStatus(id, locale);
      setStatuses((s) => ({ ...s, [id]: result.status }));
    } catch (err) {
      setMessages((m) => ({ ...m, [id]: floodText(locale, floodApiErrorKey(err)) }));
    }
  };
  return (
    <section aria-labelledby="flood-receipts-title" style={card}>
      <h2 id="flood-receipts-title" style={{ marginTop: 0, fontSize: '1.2rem' }}>{t('yourReports')}</h2>
      {receipts.length === 0 ? (
        <p style={hintStyle}>{t('noSavedReports')}</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.75rem' }}>
          {receipts.map((r) => (
            <li key={r.id} style={{ borderTop: '1px solid var(--border-light, #e2e8f0)', paddingTop: '0.5rem' }}>
              <p style={{ margin: 0 }}>
                <strong>{r.id}</strong> · {r.areaLabel} · {formatTime(r.at, locale)}
              </p>
              <button type="button" onClick={() => check(r.id)} style={{ ...buttonStyle, marginTop: '0.35rem' }} aria-label={`${t('checkStatus')} ${r.id}`}>
                {t('checkStatus')}
              </button>
              {statuses[r.id] && (
                <div role="status" aria-label={t('reportStatus', { id: r.id })}>
                  <ReportStatusDetails status={statuses[r.id]} t={t} locale={locale} />
                </div>
              )}
              <StatusLine message={messages[r.id]} tone="error" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* --------------------------------------------------------------------- dashboard */

function EvidenceList({ title, items, t, locale, showIds = false }) {
  return (
    <div>
      <h4 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{title}</h4>
      {items.length === 0 ? (
        <p style={hintStyle}>{t('none')}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
          {items.map((s, i) => (
            <li key={`${s.kind}-${s.id || ''}-${i}`}>
              {sourceKindLabel(locale, s.kind)}
              {showIds && s.id ? ` (${s.id})` : ''}
              {s.observedAt ? `, ${formatTime(s.observedAt, locale)}` : ''}
              {s.reasons ? `: ${s.reasons.map((c) => describeFloodCode(locale, c)).join(', ')}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function UncertaintyBlock({ uncertainty, t, locale }) {
  if (!uncertainty) return null;
  return (
    <div>
      <h4 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{t('uncertainty')}</h4>
      <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
        {uncertainty.rangeWidthCm !== null && <li>{t('rangeWidth', { cm: uncertainty.rangeWidthCm })}</li>}
        {uncertainty.lowerBoundOnly && <li>{describeFloodCode(locale, 'depth_is_a_lower_bound_only')}</li>}
        {uncertainty.possibleLevel && <li>{t('couldReach', { level: levelWord(locale, uncertainty.possibleLevel) })}</li>}
        {uncertainty.sourcesDisagree && <li>{t('sourcesDisagree')}</li>}
      </ul>
    </div>
  );
}

function AreaCard({ area, t, locale }) {
  const c = area.current;
  return (
    <article aria-labelledby={`area-${area.areaId}`} style={{ ...card, borderLeft: `6px solid ${LEVEL_COLOURS[c ? c.level : 'none']}` }}>
      <h3 id={`area-${area.areaId}`} style={{ marginTop: 0, fontSize: '1.05rem' }}>{area.areaLabel}</h3>
      {c ? (
        <>
          <p style={{ margin: '0.25rem 0' }}>
            <LevelBadge level={c.level} locale={locale} /> {depthText(t, c.depthRangeCm)}
          </p>
          {c.corrected && <p style={hintStyle}>{t('corrected')}</p>}
          {c.alert && (
            <div role={c.alert.role} aria-live={c.alert.ariaLive} style={{ background: 'var(--bg-main, #f8fafc)', borderRadius: '0.5rem', padding: '0.6rem', fontSize: '0.9rem' }}>
              {c.alert.text}
            </div>
          )}
          <UncertaintyBlock uncertainty={c.uncertainty} t={t} locale={locale} />
          <EvidenceList title={t('sources')} items={c.sources} t={t} locale={locale} />
          <EvidenceList title={t('excluded')} items={c.excluded} t={t} locale={locale} />
          <p style={hintStyle}>{t('validUntil', { time: formatTime(c.validUntil, locale) })}</p>
        </>
      ) : (
        <p style={{ margin: '0.25rem 0', fontWeight: 600 }}>{t('noAdvisory')}</p>
      )}
      {area.underReview && <p style={{ ...hintStyle, fontWeight: 600 }}>{t('underReview')}</p>}
      <p style={hintStyle}>{area.lastAssessedAt ? t('lastAssessed', { time: formatTime(area.lastAssessedAt, locale) }) : t('notAssessed')}</p>
      <h4 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{t('locations')}</h4>
      {area.reportLocations.length === 0 ? (
        <p style={hintStyle}>{t('noReports')}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
          {area.reportLocations.map((loc) => (
            <li key={loc.siteId || 'area'}>
              {loc.label || t('areaWide')}: {t('locCounts', { readings: loc.markerReadings, observations: loc.observations })}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Dashboard({ api, t, locale }) {
  const [state, setState] = useState({ loading: true, error: '', areas: [], notifications: [] });
  const [watch, setWatch] = useState('');
  const fetchAll = useCallback(async () => {
    try {
      const [adv, notif] = await Promise.all([api.listAdvisories(locale), api.listNotifications(locale)]);
      return { loading: false, error: '', areas: adv.areas, notifications: notif.notifications };
    } catch (err) {
      return { loading: false, error: floodText(locale, floodApiErrorKey(err)), areas: [], notifications: [] };
    }
  }, [api, locale]);
  useEffect(() => {
    let active = true;
    fetchAll().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [fetchAll]);
  const load = () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    fetchAll().then(setState);
  };

  const shown = state.notifications.filter((n) => !watch || n.areaId === watch);
  return (
    <section aria-labelledby="flood-dash-title" aria-busy={state.loading}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 id="flood-dash-title" style={{ margin: 0, fontSize: '1.2rem' }}>{t('dashTitle')}</h2>
          <p style={hintStyle}>{t('dashIntro')}</p>
        </div>
        <button type="button" onClick={load} style={buttonStyle}>{t('refresh')}</button>
      </div>
      {state.loading && <p role="status">{t('loading')}</p>}
      {state.error && (
        <div style={{ margin: '0.75rem 0' }}>
          <StatusLine message={state.error} tone="error" />
          <button type="button" onClick={load} style={buttonStyle}>{t('retry')}</button>
        </div>
      )}
      {!state.loading && !state.error && (
        <div style={{ ...grid, marginTop: '0.75rem' }}>
          {state.areas.map((a) => <AreaCard key={a.areaId} area={a} t={t} locale={locale} />)}
        </div>
      )}
      <section aria-labelledby="flood-notif-title" style={{ ...card, marginTop: '1rem' }}>
        <h3 id="flood-notif-title" style={{ marginTop: 0, fontSize: '1.05rem' }}>{t('notifications')}</h3>
        <div style={fieldStyle}>
          <label htmlFor="flood-watch-area">{t('watchArea')}</label>
          <select id="flood-watch-area" value={watch} onChange={(e) => setWatch(e.target.value)} style={inputStyle}>
            <option value="">{t('allAreas')}</option>
            {state.areas.map((a) => <option key={a.areaId} value={a.areaId}>{a.areaLabel}</option>)}
          </select>
        </div>
        <div aria-live="polite">
          {shown.length === 0 ? (
            <p style={hintStyle}>{t('noNotifications')}</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
              {shown.map((n) => (
                <li key={n.id}>
                  {n.message} · {formatTime(n.at, locale)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </section>
  );
}

/* ------------------------------------------------------------------ officer review */

function AssessmentCard({ item, api, t, locale, onDecided }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [lowCm, setLowCm] = useState('');
  const [highCm, setHighCm] = useState('');
  const [upperUnknown, setUpperUnknown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', tone: 'status' });
  const a = item.advisory;

  const act = async (kind) => {
    setBusy(true);
    setMessage({ text: '', tone: 'status' });
    try {
      const result = kind === 'correct'
        ? await api.correct(item.id, { lowCm: Number(lowCm), highCm: upperUnknown ? null : Number(highCm), note }, locale)
        : await api.decide(item.id, { decision: kind, note }, locale);
      onDecided(result.assessment);
    } catch (err) {
      setMessage({ text: floodText(locale, floodApiErrorKey(err)), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article aria-labelledby={`${uid}-h`} style={{ ...card, borderLeft: `6px solid ${LEVEL_COLOURS[a.level] || LEVEL_COLOURS.none}` }}>
      <h4 id={`${uid}-h`} style={{ marginTop: 0, fontSize: '1rem' }}>
        {item.areaLabel} · <LevelBadge level={a.level} locale={locale} />
      </h4>
      <p style={{ margin: '0.2rem 0' }}>{t(`status.${item.status}`)} · {formatTime(item.createdAt, locale)}</p>
      <p style={{ margin: '0.2rem 0' }}>{depthText(t, a.depthRangeCm)}</p>
      {a.requiredApproverRole && item.decidable && <p style={{ margin: '0.2rem 0', fontWeight: 600 }}>{t('requiredRole', { role: t(`role.${a.requiredApproverRole}`) })}</p>}
      <UncertaintyBlock uncertainty={item.uncertainty} t={t} locale={locale} />
      <h5 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{t('reasons')}</h5>
      <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
        {a.reasons.map((r) => <li key={r}>{describeFloodCode(locale, r)}</li>)}
      </ul>
      {a.reviewFlags.length > 0 && (
        <>
          <h5 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{t('reviewFlags')}</h5>
          <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
            {a.reviewFlags.map((f) => <li key={f}>{describeFloodCode(locale, f)}</li>)}
          </ul>
        </>
      )}
      <EvidenceList title={t('sources')} items={a.sources} t={t} locale={locale} showIds />
      <EvidenceList title={t('excluded')} items={a.excludedSources} t={t} locale={locale} showIds />
      <h5 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>{t('reports')}</h5>
      {item.reports.length === 0 ? (
        <p style={hintStyle}>{t('none')}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.9rem' }}>
          {item.reports.map((r) => (
            <li key={r.id}>
              {r.id} · {formatTime(r.observedAt, locale)} · {r.siteLabel || t('areaWide')} ·{' '}
              {r.measurement.type === 'reference' ? `${r.measurement.visibleAboveWaterCm} cm ± ${r.measurement.readingToleranceCm}` : t(`band.${r.measurement.band}`)}
              {r.landmark ? ` · ${r.landmark}` : ''}
            </li>
          ))}
        </ul>
      )}
      {item.decidable && (
        <div style={{ marginTop: '0.75rem' }}>
          <div style={fieldStyle}>
            <label htmlFor={`${uid}-note`}>{t('note')}</label>
            <textarea id={`${uid}-note`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${uid}-note-hint`} style={inputStyle} />
            <p id={`${uid}-note-hint`} style={hintStyle}>{t('noteHint')}</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="button" disabled={busy} onClick={() => act('approve')} style={primaryButton}>{t('approve')}</button>
            <button type="button" disabled={busy} onClick={() => act('reject')} style={buttonStyle}>{t('reject')}</button>
          </div>
          <details style={{ marginTop: '0.75rem' }}>
            <summary style={{ cursor: 'pointer', minHeight: '2.5rem' }}>{t('correct')}</summary>
            <p style={hintStyle}>{t('correctHint')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.5rem' }}>
              <div style={fieldStyle}>
                <label htmlFor={`${uid}-low`}>{t('correctLow')}</label>
                <input id={`${uid}-low`} type="number" inputMode="numeric" min="0" max="1000" value={lowCm} onChange={(e) => setLowCm(e.target.value)} style={inputStyle} />
              </div>
              <div style={fieldStyle}>
                <label htmlFor={`${uid}-high`}>{t('correctHigh')}</label>
                <input id={`${uid}-high`} type="number" inputMode="numeric" min="0" max="1000" value={highCm} disabled={upperUnknown} onChange={(e) => setHighCm(e.target.value)} style={inputStyle} />
              </div>
            </div>
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minHeight: '2.5rem' }}>
              <input type="checkbox" checked={upperUnknown} onChange={(e) => setUpperUnknown(e.target.checked)} />
              {t('upperUnknown')}
            </label>
            <button type="button" disabled={busy} onClick={() => act('correct')} style={buttonStyle}>{t('correct')}</button>
          </details>
        </div>
      )}
      {item.alert && <p style={{ ...hintStyle, marginTop: '0.5rem' }}>{item.alert.text}</p>}
      <StatusLine message={message.text} tone={message.tone} />
    </article>
  );
}

function ReadingForm({ api, t, locale, areas, onSaved }) {
  const uid = useId();
  const [kind, setKind] = useState('gauge');
  const [areaId, setAreaId] = useState(areas[0] ? areas[0].areaId : '');
  const [values, setValues] = useState({ gaugeId: '', depthCm: '', mmPerHour: '', siteM: '', localMeanM: '' });
  const [observedAt, setObservedAt] = useState(() => localDateTimeValue(Date.now()));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', tone: 'status' });
  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }));

  const run = async (action) => {
    setBusy(true);
    setMessage({ text: '', tone: 'status' });
    try {
      let result;
      if (action === 'reassess') {
        result = await api.reassess(areaId, locale);
      } else {
        const body = { kind, areaId, observedAt: new Date(observedAt).toISOString() };
        if (kind === 'gauge') Object.assign(body, { gaugeId: values.gaugeId.trim(), depthCm: Number(values.depthCm) });
        if (kind === 'rainfall') body.mmPerHour = Number(values.mmPerHour);
        if (kind === 'elevation') Object.assign(body, { siteM: Number(values.siteM), localMeanM: Number(values.localMeanM) });
        result = await api.addReading(body, locale);
      }
      setMessage({ text: t(action === 'reassess' ? 'reassessed' : 'readingSaved'), tone: 'status' });
      onSaved(result.assessment);
    } catch (err) {
      const detail = (err.details || [])[0];
      const text = detail ? `${floodText(locale, floodApiErrorKey(err))} ${t(`error.${detail.code}`)}` : floodText(locale, floodApiErrorKey(err));
      setMessage({ text, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const numberField = (name, labelKey) => (
    <div style={fieldStyle} key={name}>
      <label htmlFor={`${uid}-${name}`}>{t(labelKey)}</label>
      <input id={`${uid}-${name}`} type="number" inputMode="decimal" step="any" value={values[name]} onChange={set(name)} style={inputStyle} />
    </div>
  );

  return (
    <section aria-labelledby={`${uid}-title`} style={card}>
      <h3 id={`${uid}-title`} style={{ marginTop: 0, fontSize: '1.05rem' }}>{t('readingTitle')}</h3>
      <form onSubmit={(e) => { e.preventDefault(); run('reading'); }} noValidate>
        <div style={fieldStyle}>
          <label htmlFor={`${uid}-area`}>{t('area')}</label>
          <select id={`${uid}-area`} value={areaId} onChange={(e) => setAreaId(e.target.value)} style={inputStyle}>
            {areas.map((a) => <option key={a.areaId} value={a.areaId}>{a.label}</option>)}
          </select>
        </div>
        <div style={fieldStyle}>
          <label htmlFor={`${uid}-kind`}>{t('readingKind')}</label>
          <select id={`${uid}-kind`} value={kind} onChange={(e) => setKind(e.target.value)} style={inputStyle}>
            {['gauge', 'rainfall', 'elevation'].map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </select>
        </div>
        {kind === 'gauge' && (
          <>
            <div style={fieldStyle}>
              <label htmlFor={`${uid}-gaugeId`}>{t('gaugeId')}</label>
              <input id={`${uid}-gaugeId`} type="text" autoComplete="off" value={values.gaugeId} onChange={set('gaugeId')} style={inputStyle} />
            </div>
            {numberField('depthCm', 'depthCm')}
          </>
        )}
        {kind === 'rainfall' && numberField('mmPerHour', 'mmPerHour')}
        {kind === 'elevation' && (
          <>
            {numberField('siteM', 'siteM')}
            {numberField('localMeanM', 'localMeanM')}
          </>
        )}
        <div style={fieldStyle}>
          <label htmlFor={`${uid}-observedAt`}>{t('observedAt')}</label>
          <input id={`${uid}-observedAt`} type="datetime-local" value={observedAt} onChange={(e) => setObservedAt(e.target.value)} style={inputStyle} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <button type="submit" disabled={busy || !areaId} style={primaryButton}>{t('saveReading')}</button>
          <button type="button" disabled={busy || !areaId} onClick={() => run('reassess')} style={buttonStyle}>{t('reassess')}</button>
        </div>
        <StatusLine message={message.text} tone={message.tone} />
      </form>
    </section>
  );
}

function ReviewPanel({ api, t, locale, signedIn }) {
  const [state, setState] = useState({ loading: signedIn, error: '', forbidden: false, data: null });
  const [extra, setExtra] = useState({ items: [], cursor: null });
  const [notice, setNotice] = useState('');

  const fetchQueue = useCallback(async () => {
    try {
      const data = await api.getDashboard(locale);
      return { state: { loading: false, error: '', forbidden: false, data }, cursor: data.nextCursor };
    } catch (err) {
      const forbidden = err.status === 403;
      return { state: { loading: false, error: forbidden ? '' : floodText(locale, floodApiErrorKey(err)), forbidden, data: null }, cursor: null };
    }
  }, [api, locale]);

  const apply = useCallback((result) => {
    setState(result.state);
    setExtra({ items: [], cursor: result.cursor });
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    fetchQueue().then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [signedIn, fetchQueue, apply]);

  const load = () => {
    setState((s) => ({ ...s, loading: true, error: '', forbidden: false }));
    fetchQueue().then(apply);
  };

  const loadMore = async () => {
    try {
      const data = await api.getDashboard(locale, { cursor: extra.cursor });
      setExtra((x) => ({ items: [...x.items, ...data.assessments], cursor: data.nextCursor }));
    } catch (err) {
      setState((s) => ({ ...s, error: floodText(locale, floodApiErrorKey(err)) }));
    }
  };

  // The card that was decided disappears from the pending list on reload, so the
  // confirmation is announced at panel level.
  const onDecided = () => {
    setNotice(t('decisionSaved'));
    load();
  };
  const onReadingSaved = () => {
    setNotice('');
    load();
  };

  if (!signedIn) {
    return (
      <section aria-labelledby="flood-review-title" style={card}>
        <h2 id="flood-review-title" style={{ marginTop: 0, fontSize: '1.2rem' }}>{t('reviewTitle')}</h2>
        <p style={hintStyle}>{t('reviewIntro')}</p>
        <p role="note" style={{ fontWeight: 600 }}>{t('reviewSignIn')}</p>
      </section>
    );
  }

  const all = state.data ? [...state.data.assessments, ...extra.items] : [];
  const pending = all.filter((i) => i.decidable);
  const others = all.filter((i) => !i.decidable);
  return (
    <section aria-labelledby="flood-review-title" aria-busy={state.loading}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 id="flood-review-title" style={{ margin: 0, fontSize: '1.2rem' }}>{t('reviewTitle')}</h2>
          <p style={hintStyle}>{t('reviewIntro')}</p>
        </div>
        <button type="button" onClick={load} style={buttonStyle}>{t('refresh')}</button>
      </div>
      {state.loading && <p role="status">{t('loading')}</p>}
      <StatusLine message={notice} />
      {state.forbidden && <p role="alert" style={errorText}>{t('reviewForbidden')}</p>}
      {state.error && (
        <div>
          <StatusLine message={state.error} tone="error" />
          <button type="button" onClick={load} style={buttonStyle}>{t('retry')}</button>
        </div>
      )}
      {state.data && (
        <div style={{ display: 'grid', gap: '1rem', marginTop: '0.75rem' }}>
          <section aria-labelledby="flood-pending-title">
            <h3 id="flood-pending-title" style={{ fontSize: '1.05rem' }}>{t('pending')}</h3>
            {pending.length === 0 ? <p style={hintStyle}>{t('noPending')}</p> : (
              <div style={grid}>
                {pending.map((item) => <AssessmentCard key={`${item.id}-${item.version}`} item={item} api={api} t={t} locale={locale} onDecided={onDecided} />)}
              </div>
            )}
          </section>
          {state.data.notifications.length > 0 && (
            <section aria-labelledby="flood-officer-notif" style={card}>
              <h3 id="flood-officer-notif" style={{ marginTop: 0, fontSize: '1.05rem' }}>{t('notifications')}</h3>
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {state.data.notifications.map((n) => <li key={n.id}>{n.message} · {formatTime(n.at, locale)}</li>)}
              </ul>
            </section>
          )}
          <ReadingForm api={api} t={t} locale={locale} areas={state.data.areas} onSaved={onReadingSaved} />
          <section aria-labelledby="flood-recent-title">
            <h3 id="flood-recent-title" style={{ fontSize: '1.05rem' }}>{t('recent')}</h3>
            <div style={grid}>
              {others.map((item) => <AssessmentCard key={`${item.id}-${item.version}`} item={item} api={api} t={t} locale={locale} onDecided={onDecided} />)}
            </div>
            {extra.cursor && <button type="button" onClick={loadMore} style={{ ...buttonStyle, marginTop: '0.75rem' }}>{t('loadMore')}</button>}
          </section>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------- page */

export default function FloodDepthReportingWorkspace({ client = null }) {
  const languageCtx = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const locale = resolveFloodLocale(languageCtx ? languageCtx.language : localLanguage);
  const t = useCallback((key, vars) => floodText(locale, key, vars), [locale]);
  const { user, getSessionToken } = useAuth();
  const signedIn = Boolean(user && typeof getSessionToken === 'function');
  const api = useMemo(() => client || createFloodDepthReportsClient({ getToken: getSessionToken }), [client, getSessionToken]);

  const [tab, setTab] = useState('report');
  const [meta, setMeta] = useState({ loading: true, error: '', data: null });
  const [receipts, setReceipts] = useState(loadReceipts);
  const tabRefs = useRef({});

  const fetchMeta = useCallback(async () => {
    try {
      const data = await api.getMeta(locale);
      return { loading: false, error: '', data };
    } catch (err) {
      return { loading: false, error: floodText(locale, err && err.status ? floodApiErrorKey(err) : 'loadError'), data: null };
    }
  }, [api, locale]);

  useEffect(() => {
    let active = true;
    fetchMeta().then((next) => {
      if (active) setMeta(next);
    });
    return () => {
      active = false;
    };
  }, [fetchMeta]);

  const loadMeta = () => {
    setMeta((m) => ({ ...m, loading: true, error: '' }));
    fetchMeta().then(setMeta);
  };

  const addReceipt = (r) => {
    setReceipts((prev) => {
      const next = [r, ...prev.filter((x) => x.id !== r.id)].slice(0, 20);
      saveReceipts(next);
      return next;
    });
  };

  const changeLanguage = (value) => {
    if (languageCtx && typeof languageCtx.setLanguage === 'function') languageCtx.setLanguage(value);
    else setLocalLanguage(value);
  };

  const onTabKey = (event, index) => {
    let next = null;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    setTab(TABS[next]);
    const el = tabRefs.current[TABS[next]];
    if (el) el.focus();
  };

  return (
    <main lang={locale} style={{ maxWidth: '1100px', margin: '0 auto', padding: '1.25rem 1rem 2.5rem' }}>
      <header style={{ marginBottom: '1rem', borderBottom: '1px solid var(--border-light, #e2e8f0)', paddingBottom: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 20rem' }}>
            <h1 style={{ margin: '0 0 0.4rem', fontSize: '1.5rem' }}>{t('title')}</h1>
            <p style={{ ...hintStyle, fontSize: '0.95rem' }}>{t('intro')}</p>
          </div>
          <div style={fieldStyle}>
            <label htmlFor="flood-language">{t('language')}</label>
            <select id="flood-language" value={locale} onChange={(e) => changeLanguage(e.target.value)} style={inputStyle}>
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </div>
        </div>
        <p role="note" style={{ margin: '0.75rem 0 0', padding: '0.6rem 0.8rem', borderRadius: '0.5rem', border: '1px solid #b91c1c', fontWeight: 600 }}>
          {t('safety')}
        </p>
        {meta.data && !meta.data.storage.persistent && (
          <p role="note" style={{ ...hintStyle, marginTop: '0.5rem' }}>{t('storageMemory')}</p>
        )}
      </header>

      <div role="tablist" aria-label={t('tabsLabel')} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        {TABS.map((name, index) => (
          <button
            key={name}
            ref={(el) => { tabRefs.current[name] = el; }}
            type="button"
            role="tab"
            id={`flood-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`flood-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={(e) => onTabKey(e, index)}
            style={tab === name ? primaryButton : buttonStyle}
          >
            {t(`tab.${name}`)}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`flood-panel-${tab}`} aria-labelledby={`flood-tab-${tab}`}>
        {tab === 'report' && (
          <>
            {meta.loading && <p role="status">{t('loading')}</p>}
            {meta.error && (
              <div>
                <StatusLine message={meta.error} tone="error" />
                <button type="button" onClick={loadMeta} style={buttonStyle}>{t('retry')}</button>
              </div>
            )}
            {meta.data && (
              <div style={grid}>
                <ReportForm api={api} meta={meta.data} t={t} locale={locale} canSubmit={signedIn} onReceipt={addReceipt} />
                <SavedReceipts api={api} t={t} locale={locale} receipts={receipts} />
              </div>
            )}
          </>
        )}
        {tab === 'dashboard' && <Dashboard api={api} t={t} locale={locale} />}
        {tab === 'review' && <ReviewPanel api={api} t={t} locale={locale} signedIn={signedIn} />}
      </div>
    </main>
  );
}
