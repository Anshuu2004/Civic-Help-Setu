/**
 * Citizen tree-health report form (#2747). Structured choices only: no photo, no free text, so
 * nothing personal can be typed in. The server validates everything again.
 */
import { useRef, useState } from 'react';
import { CheckCircle2, Crosshair, Send, ShieldCheck } from 'lucide-react';
import { OBSERVED_SIGNS, REPORTABLE_ISSUES, REPORT_EXPOSURES } from '../../services/treeHealthReportWorkflow.js';
import { buildTreeReportBody, checkTreeReportForm, errorMessageKey, newReportId } from '../../services/treeHealthReportsApi.js';
import { TreeReportStatusBadge, TreeReportTierBadge } from './TreeHealthReportParts.jsx';

const panelStyle = {
  padding: '1rem 1.1rem',
  border: '1px solid var(--border-main)',
  borderRadius: '0.85rem',
  background: 'var(--surface-raised, var(--glass-bg))',
};
const fieldsetStyle = { ...panelStyle, display: 'grid', gap: '0.5rem', margin: 0, minWidth: 0 };
const legendStyle = { fontWeight: 700, padding: '0 0.3rem' };
const optionStyle = { display: 'flex', gap: '0.55rem', alignItems: 'flex-start', minHeight: '44px', paddingTop: '0.35rem', cursor: 'pointer' };
const labelStyle = { display: 'grid', gap: '0.3rem', fontWeight: 600 };
const errorStyle = { color: 'var(--error, #b91c1c)', fontSize: '0.85rem', margin: 0 };
const controlSize = { width: '1.15rem', height: '1.15rem', marginTop: '0.15rem', flexShrink: 0 };

const EMPTY = { issue: '', exposure: '', treeCode: '', lat: '', lon: '', ward: '', signs: [], safety: false };

export default function TreeHealthReportForm({ t, jurisdiction, trees = [], signedIn, onSubmit, formatDate }) {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState('');
  const [result, setResult] = useState(null);
  const [geoMessage, setGeoMessage] = useState('');
  const reportIdRef = useRef(null);
  const summaryRef = useRef(null);
  const resultRef = useRef(null);

  const set = (field, value) => setValues((prev) => ({ ...prev, [field]: value }));
  const toggleSign = (sign) => setValues((prev) => ({
    ...prev,
    signs: prev.signs.includes(sign) ? prev.signs.filter((s) => s !== sign) : [...prev.signs, sign],
  }));

  const fillMyLocation = () => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
    if (!geo) {
      setGeoMessage(t('form.locationUnavailable'));
      return;
    }
    setGeoMessage(t('form.locating'));
    geo.getCurrentPosition(
      (pos) => {
        setValues((prev) => ({ ...prev, lat: pos.coords.latitude.toFixed(5), lon: pos.coords.longitude.toFixed(5) }));
        setGeoMessage(t('form.located'));
      },
      (err) => setGeoMessage(t(err && err.code === 1 ? 'form.locationDenied' : 'form.locationUnavailable')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setServerError('');
    const found = checkTreeReportForm(values);
    setErrors(found);
    if (Object.keys(found).length) {
      window.setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }
    // Keep one id per report so pressing Send again after a network error is not a second report.
    if (!reportIdRef.current) reportIdRef.current = newReportId();
    setSending(true);
    try {
      const response = await onSubmit(buildTreeReportBody(values, { jurisdictionId: jurisdiction.id, reportId: reportIdRef.current }));
      setResult({ merged: response.created === false && !response.replayed, item: response.case });
      window.setTimeout(() => resultRef.current?.focus(), 0);
    } catch (err) {
      setServerError(t(errorMessageKey(err)));
      if (err && err.status && err.status !== 0 && err.status !== 503) reportIdRef.current = null;
    } finally {
      setSending(false);
    }
  };

  const reset = () => {
    reportIdRef.current = null;
    setValues(EMPTY);
    setErrors({});
    setResult(null);
    setServerError('');
    setGeoMessage('');
  };

  if (result) {
    return (
      <section aria-labelledby="tree-report-done" style={{ ...panelStyle, display: 'grid', gap: '0.6rem' }}>
        <h2 id="tree-report-done" ref={resultRef} tabIndex={-1} style={{ margin: 0, fontSize: '1.15rem', display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <CheckCircle2 size={20} aria-hidden="true" style={{ color: 'var(--success, #047857)' }} />
          {t(result.merged ? 'form.successMerged' : 'form.success', { id: result.item.id })}
        </h2>
        <p role="status" style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
          <TreeReportStatusBadge status={result.item.status} t={t} />
          <TreeReportTierBadge tier={result.item.tier} t={t} />
        </p>
        {result.item.inspection?.dueAt && <p style={{ margin: 0 }}>{t('mine.dueBy', { date: formatDate(result.item.inspection.dueAt) })}</p>}
        <button type="button" className="btn btn-secondary" onClick={reset} style={{ justifySelf: 'start', minHeight: '44px' }}>
          {t('form.another')}
        </button>
      </section>
    );
  }

  const errorKeys = Object.values(errors);
  const wards = jurisdiction?.wards || [];

  return (
    <form onSubmit={handleSubmit} noValidate aria-labelledby="tree-report-form-heading" style={{ display: 'grid', gap: '0.9rem' }}>
      <h2 id="tree-report-form-heading" style={{ margin: 0, fontSize: '1.2rem' }}>{t('form.heading')}</h2>

      {errorKeys.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} role="alert" style={{ ...panelStyle, borderColor: 'rgba(239, 68, 68, 0.45)' }}>
          <p style={{ margin: '0 0 0.3rem', fontWeight: 700 }}>{t('form.errorsTitle')}</p>
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {errorKeys.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
        </div>
      )}

      <fieldset style={fieldsetStyle} aria-describedby={errors.issue ? 'tree-err-issue' : undefined}>
        <legend style={legendStyle}>{t('form.issueLegend')} *</legend>
        {REPORTABLE_ISSUES.map((issue) => (
          <label key={issue} style={optionStyle}>
            <input type="radio" name="tree-issue" value={issue} checked={values.issue === issue} onChange={() => set('issue', issue)} style={controlSize} aria-invalid={errors.issue ? 'true' : undefined} />
            <span>{t(`issue.${issue}`)}</span>
          </label>
        ))}
        {errors.issue && <p id="tree-err-issue" style={errorStyle}>{t(errors.issue)}</p>}
      </fieldset>

      <fieldset style={fieldsetStyle} aria-describedby={errors.exposure ? 'tree-err-exposure' : undefined}>
        <legend style={legendStyle}>{t('form.exposureLegend')} *</legend>
        {REPORT_EXPOSURES.map((exposure) => (
          <label key={exposure} style={optionStyle}>
            <input type="radio" name="tree-exposure" value={exposure} checked={values.exposure === exposure} onChange={() => set('exposure', exposure)} style={controlSize} aria-invalid={errors.exposure ? 'true' : undefined} />
            <span>{t(`exposure.${exposure}`)}</span>
          </label>
        ))}
        {errors.exposure && <p id="tree-err-exposure" style={errorStyle}>{t(errors.exposure)}</p>}
      </fieldset>

      <fieldset style={fieldsetStyle}>
        <legend style={legendStyle}>{t('form.treeLegend')}</legend>
        <label style={labelStyle}>
          {t('form.treeCode')}
          <select className="form-select" value={values.treeCode} onChange={(e) => set('treeCode', e.target.value)} aria-describedby="tree-code-hint">
            <option value="">{t('form.treeCodeNone')}</option>
            {trees.map((tree) => (
              <option key={tree.treeCode} value={tree.treeCode}>
                {[tree.treeCode, tree.species, tree.locality].filter(Boolean).join(' - ')}
              </option>
            ))}
          </select>
        </label>
        <p id="tree-code-hint" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('form.treeCodeHint')}</p>
      </fieldset>

      <fieldset style={fieldsetStyle} aria-describedby={errors.location ? 'tree-err-location' : undefined}>
        <legend style={legendStyle}>{t('form.locationLegend')}</legend>
        <button type="button" className="btn btn-secondary" onClick={fillMyLocation} style={{ justifySelf: 'start', minHeight: '44px' }}>
          <Crosshair size={16} aria-hidden="true" /> {t('form.useLocation')}
        </button>
        <p role="status" aria-live="polite" style={{ margin: 0, fontSize: '0.88rem', minHeight: '1.2em' }}>{geoMessage}</p>
        <div style={{ display: 'grid', gap: '0.6rem', gridTemplateColumns: 'repeat(auto-fit, minmax(10rem, 1fr))' }}>
          <label style={labelStyle}>
            {t('form.latitude')}
            <input className="form-input" type="text" inputMode="decimal" autoComplete="off" value={values.lat} onChange={(e) => set('lat', e.target.value)} aria-invalid={errors.location ? 'true' : undefined} />
          </label>
          <label style={labelStyle}>
            {t('form.longitude')}
            <input className="form-input" type="text" inputMode="decimal" autoComplete="off" value={values.lon} onChange={(e) => set('lon', e.target.value)} aria-invalid={errors.location ? 'true' : undefined} />
          </label>
        </div>
        {errors.location && <p id="tree-err-location" style={errorStyle}>{t(errors.location)}</p>}
        <label style={labelStyle}>
          {t('form.ward')}
          <select className="form-select" value={values.ward} onChange={(e) => set('ward', e.target.value)}>
            <option value="">{t('form.wardNone')}</option>
            {wards.map((ward) => <option key={ward} value={ward}>{ward}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset style={fieldsetStyle}>
        <legend style={legendStyle}>{t('form.signsLegend')}</legend>
        {OBSERVED_SIGNS.map((sign) => (
          <label key={sign} style={optionStyle}>
            <input type="checkbox" checked={values.signs.includes(sign)} onChange={() => toggleSign(sign)} style={controlSize} />
            <span>{t(`sign.${sign}`)}</span>
          </label>
        ))}
      </fieldset>

      <label style={{ ...optionStyle, ...panelStyle }}>
        <input type="checkbox" checked={values.safety} onChange={(e) => set('safety', e.target.checked)} style={controlSize} aria-invalid={errors.safety ? 'true' : undefined} aria-describedby={errors.safety ? 'tree-err-safety' : undefined} />
        <span>
          <ShieldCheck size={16} aria-hidden="true" style={{ verticalAlign: 'text-bottom' }} /> {t('form.safety')} *
          {errors.safety && <span id="tree-err-safety" style={{ ...errorStyle, display: 'block' }}>{t(errors.safety)}</span>}
        </span>
      </label>

      {!signedIn && (
        <p id="tree-report-signin" role="note" style={{ ...panelStyle, margin: 0 }}>
          {t('form.signInFirst')} <a href="/login">{t('form.signIn')}</a>
        </p>
      )}
      {serverError && <p role="alert" style={{ ...panelStyle, ...errorStyle, fontSize: '0.95rem' }}>{serverError}</p>}

      <button type="submit" className="btn btn-primary" disabled={sending || !signedIn} aria-describedby={!signedIn ? 'tree-report-signin' : undefined} style={{ justifySelf: 'start', minHeight: '44px' }}>
        <Send size={16} aria-hidden="true" /> {sending ? t('form.sending') : t('form.submit')}
      </button>
    </form>
  );
}
