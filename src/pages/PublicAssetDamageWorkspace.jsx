/**
 * src/pages/PublicAssetDamageWorkspace.jsx
 *
 * Public-asset damage reporting and repair tracking (#2749).
 *
 *  - Citizens pick the asset type by hand, tick the visible damage, and point to the
 *    asset (from the registry list or with their location). No photos, names, phone
 *    numbers or free text are collected.
 *  - "My reports" shows the status, repair progress and in-app updates, and lets the
 *    citizen reopen a repaired report or ask for review of a rejection.
 *  - The staff dashboard (Clerk admin accounts) lists the queue for the staff
 *    jurisdiction, with approve, correct, reject, assign, progress, resolve, close and
 *    merge actions. Every rule is checked again on the server.
 *
 * Text is in English and Hindi (src/services/publicAssetDamageI18n.js).
 */

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { LanguageContext } from '../context/LanguageContext';
import { useOptionalAuth } from '../context/AuthContext';
import { ASSET_CLASSES } from '../services/publicAssetDamageService.js';
import { ASSET_TYPE_DEFECTS, OWNER_BODIES, PROGRESS_STAGES, REPAIR_CREWS } from '../services/publicAssetDamageWorkflow.js';
import { PAD_UI_LOCALES, padStatusText, padText, resolvePadLocale } from '../services/publicAssetDamageI18n.js';
import { PublicAssetApiError, errorTextKey, newClientRequestId, publicAssetDamageApi as api } from '../services/publicAssetDamageApi.js';
import './PublicAssetDamageWorkspace.css';

const STATUS_FILTERS = ['triage', 'validated', 'assigned', 'in_repair', 'resolved', 'closed', 'rejected', 'reopened', 'duplicate_merged'];
const REASON_ACTIONS = ['reject', 'retriage', 'unassign', 'reopen'];
const OPEN_STATUSES = ['triage', 'validated', 'assigned', 'in_repair', 'reopened'];

function currentLocalInput() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatDate(value, lang) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return d.toISOString();
  }
}

function errorMessage(t, err) {
  const key = errorTextKey(err);
  if (key === 'errInvalid') return t('errInvalid', { fields: err instanceof PublicAssetApiError && err.details.length ? err.details.join(', ') : '-' });
  return t(key);
}

function noticeText(t, lang, n) {
  return t(`notice.${n.type}`, { ref: n.reportId, status: padStatusText(lang, n.status) });
}

/* ------------------------------------------------------------------ page */

export default function PublicAssetDamageWorkspace() {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const appLanguage = languageContext?.language || 'en';
  const [lang, setLang] = useState(() => resolvePadLocale(appLanguage));
  const t = useCallback((key, vars) => padText(lang, key, vars), [lang]);
  const user = auth?.user || null;
  const getToken = auth?.getSessionToken || null;
  const signedIn = Boolean(user && getToken);
  const isStaff = Boolean(user && user.role === 'admin');
  const [tab, setTab] = useState('report');
  const [sentCount, setSentCount] = useState(0);
  const showFallback = lang === 'en' && !PAD_UI_LOCALES.some((l) => l.code === appLanguage);

  const tabs = [
    ['report', 'tabReport'],
    ['mine', 'tabMine'],
    ...(isStaff ? [['staff', 'tabStaff']] : []),
  ];

  return (
    <main className="section pad-workspace" lang={lang} aria-labelledby="pad-heading">
      <div className="container">
        <header className="pad-panel">
          <h1 id="pad-heading">{t('title')}</h1>
          <p>{t('intro')}</p>
          <p id="pad-privacy" className="pad-note">{t('privacy')}</p>
          <div className="pad-field pad-lang">
            <label htmlFor="pad-lang">{t('language')}</label>
            <select id="pad-lang" value={lang} onChange={(e) => setLang(resolvePadLocale(e.target.value))}>
              {PAD_UI_LOCALES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          {showFallback && <p className="pad-hint">{t('langFallback')}</p>}
        </header>

        <div className="pad-tabs" role="group" aria-label={t('title')}>
          {tabs.map(([id, label]) => (
            <button key={id} type="button" className="pad-tab" aria-pressed={tab === id} onClick={() => setTab(id)}>
              {t(label)}
            </button>
          ))}
        </div>

        {tab === 'report' && (
          <ReportForm t={t} lang={lang} getToken={getToken} signedIn={signedIn} onSent={() => setSentCount((n) => n + 1)} />
        )}
        {tab === 'mine' && <MyReports t={t} lang={lang} getToken={getToken} signedIn={signedIn} refreshKey={sentCount} />}
        {tab === 'staff' && isStaff && <StaffDashboard t={t} lang={lang} getToken={getToken} />}
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ citizen form */

function ReportForm({ t, lang, getToken, signedIn, onSent }) {
  const [assetClass, setAssetClass] = useState('');
  const [defects, setDefects] = useState([]);
  const [placeMode, setPlaceMode] = useState('registry');
  const [area, setArea] = useState('');
  const [search, setSearch] = useState('');
  const [assetId, setAssetId] = useState('');
  const [gps, setGps] = useState(null);
  const [gpsState, setGpsState] = useState('idle');
  const [seenAt, setSeenAt] = useState(currentLocalInput);
  const [registryNonce, setRegistryNonce] = useState(0);
  const [registry, setRegistry] = useState({ key: null, status: 'loading', jurisdictions: [], assets: [] });
  const [errors, setErrors] = useState({});
  const [submitState, setSubmitState] = useState({ status: 'idle', message: '' });
  const requestId = useRef(null);
  const resultRef = useRef(null);

  const registryKey = `${assetClass}|${area}|${registryNonce}`;
  useEffect(() => {
    const controller = new AbortController();
    api
      .registry({ assetClass: assetClass || undefined, jurisdiction: area || undefined }, { signal: controller.signal })
      .then((data) => setRegistry({ key: registryKey, status: 'ready', jurisdictions: data.jurisdictions || [], assets: data.assets || [] }))
      .catch((err) => {
        if (err && err.name === 'AbortError') return;
        setRegistry((prev) => ({ ...prev, key: registryKey, status: 'error' }));
      });
    return () => controller.abort();
  }, [assetClass, area, registryKey]);
  const registryLoading = registry.key !== registryKey;

  useEffect(() => {
    if (submitState.status === 'done' || submitState.status === 'error') resultRef.current?.focus();
  }, [submitState]);

  const text = search.trim().toLowerCase();
  const assets = registry.assets.filter((a) => !text || a.label.toLowerCase().includes(text) || a.assetId.toLowerCase().includes(text));

  const changeClass = (value) => {
    setAssetClass(value);
    const allowed = ASSET_TYPE_DEFECTS[value] || [];
    setDefects((prev) => prev.filter((d) => allowed.includes(d)));
    setAssetId('');
  };

  const toggleDefect = (code) => {
    setDefects((prev) => (prev.includes(code) ? prev.filter((d) => d !== code) : prev.length >= 6 ? prev : [...prev, code]));
  };

  const locate = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsState('failed');
      return;
    }
    setGpsState('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!Number.isFinite(pos.coords.accuracy) || pos.coords.accuracy > 1000) {
          setGpsState('failed');
          return;
        }
        setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setGpsState('done');
      },
      () => setGpsState('failed'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  };

  const validate = () => {
    const e = {};
    if (!assetClass) e.assetClass = t('chooseType');
    if (!defects.length) e.defects = t('defectsHint');
    if (placeMode === 'registry' && !assetId) e.assetId = t('chooseAsset');
    if (placeMode === 'gps' && !gps) e.gps = t('locate');
    if (placeMode === 'gps' && !area) e.area = t('chooseArea');
    const seen = new Date(seenAt).getTime();
    if (!Number.isFinite(seen) || seen > Date.now() + 60000) e.seenAt = t('seenAt');
    return e;
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      setSubmitState({ status: 'error', message: t('errInvalid', { fields: Object.values(found).join('; ') }) });
      return;
    }
    if (!signedIn) {
      setSubmitState({ status: 'error', message: t('signInNeeded') });
      return;
    }
    if (!requestId.current) requestId.current = newClientRequestId();
    const payload = {
      clientRequestId: requestId.current,
      assetClass,
      defects,
      capturedAt: new Date(seenAt).toISOString(),
      locale: lang,
      ...(placeMode === 'registry'
        ? { assetId }
        : { location: { lat: gps.lat, lng: gps.lng }, locationAccuracyM: Math.round(gps.accuracy), jurisdiction: area }),
    };
    setSubmitState({ status: 'sending', message: t('sending') });
    try {
      const data = await api.submit(payload, { getToken });
      requestId.current = null;
      setDefects([]);
      setAssetId('');
      setGps(null);
      setGpsState('idle');
      setSubmitState({ status: 'done', message: t('sent', { ref: data.report.reportRef }) });
      onSent?.(data.report);
    } catch (err) {
      setSubmitState({ status: 'error', message: errorMessage(t, err) });
    }
  };

  const describedBy = (id) => (errors[id] ? `pad-err-${id}` : undefined);

  return (
    <form className="pad-panel pad-form" onSubmit={submit} noValidate aria-describedby="pad-privacy">
      <h2>{t('tabReport')}</h2>
      {!signedIn && (
        <p className="pad-note">
          {t('signInNeeded')} <a href="/login">{t('signIn')}</a>
        </p>
      )}

      <div className="pad-field">
        <label htmlFor="pad-asset-class">{t('assetType')}</label>
        <select
          id="pad-asset-class"
          value={assetClass}
          onChange={(e) => changeClass(e.target.value)}
          aria-invalid={Boolean(errors.assetClass)}
          aria-describedby={describedBy('assetClass')}
        >
          <option value="">{t('chooseType')}</option>
          {ASSET_CLASSES.map((c) => (
            <option key={c} value={c}>
              {t(`class.${c}`)}
            </option>
          ))}
        </select>
        {errors.assetClass && <p id="pad-err-assetClass" className="pad-error">{errors.assetClass}</p>}
      </div>

      <fieldset className="pad-fieldset" aria-describedby={['pad-defects-hint', describedBy('defects')].filter(Boolean).join(' ')}>
        <legend>{t('defects')}</legend>
        <p id="pad-defects-hint" className="pad-hint">
          {t('defectsHint')}
        </p>
        {assetClass ? (
          <div className="pad-checks">
            {ASSET_TYPE_DEFECTS[assetClass].map((code) => (
              <label key={code} className="pad-check">
                <input type="checkbox" checked={defects.includes(code)} onChange={() => toggleDefect(code)} />
                <span>{t(`defect.${code}`)}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="pad-hint">{t('chooseType')}</p>
        )}
        {errors.defects && <p id="pad-err-defects" className="pad-error">{errors.defects}</p>}
      </fieldset>

      <fieldset className="pad-fieldset">
        <legend>{t('place')}</legend>
        <div className="pad-checks">
          <label className="pad-check">
            <input type="radio" name="pad-place" value="registry" checked={placeMode === 'registry'} onChange={() => setPlaceMode('registry')} />
            <span>{t('placeRegistry')}</span>
          </label>
          <label className="pad-check">
            <input type="radio" name="pad-place" value="gps" checked={placeMode === 'gps'} onChange={() => setPlaceMode('gps')} />
            <span>{t('placeGps')}</span>
          </label>
        </div>

        <div className="pad-field">
          <label htmlFor="pad-area">{t('area')}</label>
          <select id="pad-area" value={area} onChange={(e) => { setArea(e.target.value); setAssetId(''); }} aria-invalid={Boolean(errors.area)} aria-describedby={describedBy('area')}>
            <option value="">{t('chooseArea')}</option>
            {registry.jurisdictions.map((j) => (
              <option key={j} value={j}>
                {j}
              </option>
            ))}
          </select>
          {errors.area && <p id="pad-err-area" className="pad-error">{errors.area}</p>}
        </div>

        {placeMode === 'registry' ? (
          <>
            <div className="pad-field">
              <label htmlFor="pad-search">{t('search')}</label>
              <input id="pad-search" type="search" value={search} maxLength={60} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {registryLoading && <p role="status" className="pad-hint">{t('registryLoading')}</p>}
            {!registryLoading && registry.status === 'error' && (
              <div role="alert" className="pad-error-box">
                <p>{t('registryFailed')}</p>
                <button type="button" className="btn btn-outline pad-button" onClick={() => setRegistryNonce((n) => n + 1)}>
                  {t('retry')}
                </button>
              </div>
            )}
            {!registryLoading && registry.status === 'ready' && assets.length === 0 && <p className="pad-hint">{t('noAssets')}</p>}
            <div className="pad-field">
              <label htmlFor="pad-asset">{t('asset')}</label>
              <select id="pad-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)} aria-invalid={Boolean(errors.assetId)} aria-describedby={describedBy('assetId')}>
                <option value="">{t('chooseAsset')}</option>
                {assets.map((a) => (
                  <option key={a.assetId} value={a.assetId}>
                    {`${a.label} (${a.assetId}, ${a.jurisdiction})`}
                  </option>
                ))}
              </select>
              {errors.assetId && <p id="pad-err-assetId" className="pad-error">{errors.assetId}</p>}
            </div>
          </>
        ) : (
          <div className="pad-field">
            <button type="button" className="btn btn-outline pad-button" onClick={locate} aria-describedby={describedBy('gps')} disabled={gpsState === 'locating'}>
              {t('locate')}
            </button>
            <p role="status" className="pad-hint">
              {gpsState === 'locating' && t('locating')}
              {gpsState === 'done' && gps && t('located', { m: Math.round(gps.accuracy) })}
              {gpsState === 'failed' && t('locateFailed')}
            </p>
            {errors.gps && <p id="pad-err-gps" className="pad-error">{errors.gps}</p>}
          </div>
        )}
      </fieldset>

      <div className="pad-field">
        <label htmlFor="pad-seen">{t('seenAt')}</label>
        <input id="pad-seen" type="datetime-local" value={seenAt} onChange={(e) => setSeenAt(e.target.value)} aria-invalid={Boolean(errors.seenAt)} aria-describedby={describedBy('seenAt')} />
        {errors.seenAt && <p id="pad-err-seenAt" className="pad-error">{errors.seenAt}</p>}
      </div>

      <button type="submit" className="btn btn-primary pad-button" disabled={submitState.status === 'sending'}>
        {submitState.status === 'sending' ? t('sending') : t('submit')}
      </button>

      <p role="status" className="pad-result" ref={submitState.status === 'done' ? resultRef : undefined} tabIndex={-1}>
        {submitState.status === 'done' || submitState.status === 'sending' ? submitState.message : ''}
      </p>
      <p role="alert" className="pad-error" ref={submitState.status === 'error' ? resultRef : undefined} tabIndex={-1}>
        {submitState.status === 'error' ? submitState.message : ''}
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ my reports */

function MyReports({ t, lang, getToken, signedIn, refreshKey }) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ key: null, status: 'idle', reports: [], notifications: [], error: null });
  const key = `${refreshKey}|${nonce}`;

  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    api
      .myReports({ getToken })
      .then((data) => active && setState({ key, status: 'ready', reports: data.reports || [], notifications: data.notifications || [], error: null }))
      .catch((err) => active && setState({ key, status: 'error', reports: [], notifications: [], error: err }));
    return () => {
      active = false;
    };
  }, [key, signedIn, getToken]);

  if (!signedIn) {
    return (
      <section className="pad-panel" aria-labelledby="pad-mine-heading">
        <h2 id="pad-mine-heading">{t('tabMine')}</h2>
        <p className="pad-note">
          {t('signInNeeded')} <a href="/login">{t('signIn')}</a>
        </p>
      </section>
    );
  }

  const loading = state.key !== key;
  return (
    <section className="pad-panel" aria-labelledby="pad-mine-heading" aria-busy={loading}>
      <div className="pad-row">
        <h2 id="pad-mine-heading">{t('tabMine')}</h2>
        <button type="button" className="btn btn-outline pad-button" onClick={() => setNonce((n) => n + 1)}>
          {t('refresh')}
        </button>
      </div>
      {loading && <p role="status">{t('loading')}</p>}
      {!loading && state.status === 'error' && (
        <div role="alert" className="pad-error-box">
          <p>{errorMessage(t, state.error)}</p>
          <button type="button" className="btn btn-outline pad-button" onClick={() => setNonce((n) => n + 1)}>
            {t('retry')}
          </button>
        </div>
      )}
      {!loading && state.status === 'ready' && (
        <>
          {state.reports.length === 0 ? (
            <p className="pad-hint">{t('mineEmpty')}</p>
          ) : (
            <ul className="pad-list">
              {state.reports.map((r) => (
                <li key={r.reportRef}>
                  <CitizenReportCard report={r} t={t} lang={lang} getToken={getToken} onChanged={() => setNonce((n) => n + 1)} />
                </li>
              ))}
            </ul>
          )}
          <h3>{t('notifications')}</h3>
          {state.notifications.length === 0 ? (
            <p className="pad-hint">{t('notificationsEmpty')}</p>
          ) : (
            <ul className="pad-notices">
              {state.notifications.map((n) => (
                <li key={n.notificationId}>
                  <time dateTime={n.at}>{formatDate(n.at, lang)}</time> {noticeText(t, lang, n)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function CitizenReportCard({ report, t, lang, getToken, onChanged }) {
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('');
  const [state, setState] = useState({ status: 'idle', message: '' });
  const id = `pad-mine-${report.reportRef}`;

  const send = async (event) => {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setState({ status: 'error', message: t('reason') });
      return;
    }
    setState({ status: 'sending', message: t('sending') });
    try {
      await api.citizenAction(report.reportRef, mode, { reason }, { getToken });
      setMode(null);
      setReason('');
      setState({ status: 'idle', message: '' });
      onChanged();
    } catch (err) {
      setState({ status: 'error', message: errorMessage(t, err) });
    }
  };

  const appealText = report.appealStatus === 'open' ? t('appealOpen') : report.appealStatus === 'upheld' ? t('appealUpheld') : report.appealStatus === 'overturned' ? t('appealOverturned') : '';

  return (
    <article className="pad-card" aria-labelledby={id}>
      <h3 id={id}>
        {t(`class.${report.assetClass}`)} <span className="pad-ref">{report.reportRef}</span>
      </h3>
      <p role="status">{padStatusText(lang, report.status)}</p>
      <dl className="pad-meta">
        <div>
          <dt>{t('defects')}</dt>
          <dd>{(report.defects || []).map((d) => t(`defect.${d}`)).join(', ')}</dd>
        </div>
        <div>
          <dt>{t('area')}</dt>
          <dd>{report.jurisdiction}</dd>
        </div>
        {report.urgency && (
          <div>
            <dt>{t('urgency')}</dt>
            <dd>{t(`urgency.${report.urgency}`)}</dd>
          </div>
        )}
      </dl>
      {report.dueAt && !['resolved', 'closed', 'rejected', 'duplicate_merged'].includes(report.status) && (
        <p>
          {t('due', { date: formatDate(report.dueAt, lang) })} {report.overdue && <strong className="pad-badge pad-overdue">{t('overdue')}</strong>}
        </p>
      )}
      {report.progress && <p>{t('progress', { stage: t(`stage.${report.progress.stage}`), p: report.progress.percent })}</p>}
      {appealText && <p>{appealText}</p>}
      {!mode && (report.canReopen || report.canAppeal) && (
        <button type="button" className="btn btn-outline pad-button" onClick={() => setMode(report.canReopen ? 'reopen' : 'appeal')}>
          {report.canReopen ? t('reopen') : t('appeal')}
        </button>
      )}
      {mode && (
        <form onSubmit={send} className="pad-inline-form">
          <div className="pad-field">
            <label htmlFor={`${id}-reason`}>{t('reason')}</label>
            <textarea id={`${id}-reason`} value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="pad-row">
            <button type="submit" className="btn btn-primary pad-button" disabled={state.status === 'sending'}>
              {t('sendReason')}
            </button>
            <button type="button" className="btn btn-outline pad-button" onClick={() => setMode(null)}>
              {t('cancel')}
            </button>
          </div>
        </form>
      )}
      {state.status === 'error' && <p role="alert" className="pad-error">{state.message}</p>}
    </article>
  );
}

/* ------------------------------------------------------------------ staff dashboard */

function StaffDashboard({ t, lang, getToken }) {
  const [statusFilter, setStatusFilter] = useState('triage');
  const [nonce, setNonce] = useState(0);
  const [queue, setQueue] = useState({ key: null, status: 'idle', items: [], nextCursor: null, error: null, staffRole: '', storage: '' });
  const [notices, setNotices] = useState([]);
  const [moreState, setMoreState] = useState('idle');
  const key = `${statusFilter}|${nonce}`;

  useEffect(() => {
    let active = true;
    api
      .staffQueue({ status: statusFilter || undefined }, { getToken })
      .then((data) => active && setQueue({ key, status: 'ready', items: data.items || [], nextCursor: data.nextCursor || null, error: null, staffRole: data.staffRole || '', storage: data.storage || '' }))
      .catch((err) => active && setQueue({ key, status: 'error', items: [], nextCursor: null, error: err, staffRole: '', storage: '' }));
    api
      .staffNotifications({ getToken })
      .then((data) => active && setNotices(data.notifications || []))
      .catch(() => active && setNotices([]));
    return () => {
      active = false;
    };
  }, [key, statusFilter, getToken]);

  const loading = queue.key !== key;

  const loadMore = async () => {
    setMoreState('loading');
    try {
      const data = await api.staffQueue({ status: statusFilter || undefined, cursor: queue.nextCursor }, { getToken });
      setQueue((q) => ({ ...q, items: [...q.items, ...(data.items || []).filter((i) => !q.items.some((o) => o.reportId === i.reportId))], nextCursor: data.nextCursor || null }));
      setMoreState('idle');
    } catch {
      setMoreState('error');
    }
  };

  const replaceItem = (item) => setQueue((q) => ({ ...q, items: q.items.map((i) => (i.reportId === item.reportId ? item : i)) }));

  return (
    <section className="pad-panel" aria-labelledby="pad-staff-heading" aria-busy={loading}>
      <div className="pad-row">
        <h2 id="pad-staff-heading">{t('tabStaff')}</h2>
        <button type="button" className="btn btn-outline pad-button" onClick={() => setNonce((n) => n + 1)}>
          {t('refresh')}
        </button>
      </div>
      {queue.staffRole && <p className="pad-hint">{t('role', { role: t(`role.${queue.staffRole}`) })}</p>}
      {queue.storage === 'memory' && <p className="pad-note">{t('storageMemory')}</p>}
      <div className="pad-field">
        <label htmlFor="pad-status-filter">{t('filterStatus')}</label>
        <select id="pad-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">{t('allStatuses')}</option>
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {t(`st.${s}`)}
            </option>
          ))}
        </select>
      </div>

      {notices.length > 0 && (
        <details className="pad-details">
          <summary>
            {t('notifications')} ({notices.length})
          </summary>
          <ul className="pad-notices">
            {notices.map((n) => (
              <li key={n.notificationId}>
                <time dateTime={n.at}>{formatDate(n.at, lang)}</time> {noticeText(t, lang, n)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {loading && <p role="status">{t('loading')}</p>}
      {!loading && queue.status === 'error' && (
        <div role="alert" className="pad-error-box">
          <p>{errorMessage(t, queue.error)}</p>
          <button type="button" className="btn btn-outline pad-button" onClick={() => setNonce((n) => n + 1)}>
            {t('retry')}
          </button>
        </div>
      )}
      {!loading && queue.status === 'ready' && queue.items.length === 0 && <p className="pad-hint">{t('queueEmpty')}</p>}
      {!loading && queue.status === 'ready' && queue.items.length > 0 && (
        <ul className="pad-list">
          {queue.items.map((item) => (
            <li key={item.reportId}>
              <StaffReportCard item={item} t={t} lang={lang} getToken={getToken} onUpdated={replaceItem} onMerged={() => setNonce((n) => n + 1)} />
            </li>
          ))}
        </ul>
      )}
      {!loading && queue.nextCursor && (
        <button type="button" className="btn btn-outline pad-button" onClick={loadMore} disabled={moreState === 'loading'}>
          {moreState === 'loading' ? t('loading') : t('loadMore')}
        </button>
      )}
      {moreState === 'error' && <p role="alert" className="pad-error">{t('error')}</p>}
    </section>
  );
}

function initialFields(item) {
  const last = item.repair && item.repair.progress.length ? item.repair.progress[item.repair.progress.length - 1] : null;
  return {
    note: '',
    reason: '',
    assetClass: item.assetClass || '',
    defects: [...(item.defects || [])],
    assetId: '',
    ownerBody: '',
    crewId: '',
    stage: PROGRESS_STAGES[0],
    percent: last ? last.percent : 0,
    evidenceRef: '',
    outcome: 'uphold',
  };
}

function buildPayload(action, fields, item) {
  const payload = { action, expectedVersion: item.version };
  if (action === 'approve') payload.note = fields.note;
  if (action === 'correct') {
    payload.note = fields.note;
    if (fields.assetClass && fields.assetClass !== item.assetClass) payload.assetClass = fields.assetClass;
    if ([...fields.defects].sort().join(',') !== [...(item.defects || [])].sort().join(',')) payload.defects = fields.defects;
    if (fields.assetId === '__none') payload.assetId = null;
    else if (fields.assetId) payload.assetId = fields.assetId;
    if (fields.ownerBody) payload.ownerBody = fields.ownerBody;
  }
  if (REASON_ACTIONS.includes(action)) payload.reason = fields.reason;
  if (action === 'assign') payload.crewId = fields.crewId;
  if (action === 'progress') {
    payload.stage = fields.stage;
    payload.percent = Number.parseInt(fields.percent, 10);
  }
  if (action === 'resolve') payload.evidenceRef = fields.evidenceRef;
  if (action === 'resolve_appeal') payload.outcome = fields.outcome;
  return payload;
}

function StaffReportCard({ item, t, lang, getToken, onUpdated, onMerged }) {
  const [action, setAction] = useState(item.allowedActions[0] || '');
  const [fields, setFields] = useState(() => initialFields(item));
  const [state, setState] = useState({ status: 'idle', message: '' });
  const id = `pad-staff-${item.reportId}`;
  const set = (name, value) => setFields((f) => ({ ...f, [name]: value }));
  const fieldClass = fields.assetClass || item.assetClass;
  const crews = REPAIR_CREWS.filter((c) => c.ownerBody === (item.routing && item.routing.ownerBody));

  const afterSave = (report, message) => {
    onUpdated(report);
    setAction(report.allowedActions[0] || '');
    setFields(initialFields(report));
    setState({ status: 'done', message });
  };

  const apply = async (event) => {
    event.preventDefault();
    if (!action) return;
    setState({ status: 'sending', message: t('sending') });
    try {
      const data = await api.staffAction(item.reportId, buildPayload(action, fields, item), { getToken });
      afterSave(data.report, t('saved', { ref: item.reportId, status: t(`st.${data.report.status}`) }));
    } catch (err) {
      if (err instanceof PublicAssetApiError && err.code === 'ERR_VERSION_CONFLICT') {
        try {
          const fresh = await api.staffReport(item.reportId, { getToken });
          onUpdated(fresh.report);
          setAction(fresh.report.allowedActions[0] || '');
        } catch {
          // keep the old copy; the message tells staff to reload
        }
        setState({ status: 'error', message: t('conflict') });
        return;
      }
      setState({ status: 'error', message: err instanceof PublicAssetApiError ? `${errorMessage(t, err)} (${err.message})` : t('error') });
    }
  };

  const merge = async (primaryId) => {
    setState({ status: 'sending', message: t('sending') });
    try {
      const primary = await api.staffReport(primaryId, { getToken });
      await api.merge(item.reportId, { primaryReportId: primaryId, expectedVersion: item.version, primaryExpectedVersion: primary.report.version }, { getToken });
      setState({ status: 'done', message: t('saved', { ref: item.reportId, status: t('st.duplicate_merged') }) });
      onMerged();
    } catch (err) {
      setState({ status: 'error', message: err instanceof PublicAssetApiError ? `${errorMessage(t, err)} (${err.message})` : t('error') });
    }
  };

  const lastProgress = item.repair.progress.length ? item.repair.progress[item.repair.progress.length - 1] : null;

  return (
    <article className="pad-card" aria-labelledby={id}>
      <div className="pad-card-head">
        <h3 id={id}>
          {t(`class.${item.assetClass}`)} <span className="pad-ref">{item.reportId}</span>
        </h3>
        <span className={`pad-badge pad-urgency-${item.urgency}`}>
          {t('urgency')}: {t(`urgency.${item.urgency}`)}
        </span>
        <span className="pad-badge">
          {t('status')}: {t(`st.${item.status}`)}
        </span>
        {item.repair.overdue && <span className="pad-badge pad-overdue">{t('overdue')}</span>}
      </div>
      <dl className="pad-meta">
        <div>
          <dt>{t('defects')}</dt>
          <dd>{item.defects.map((d) => t(`defect.${d}`)).join(', ')}</dd>
        </div>
        <div>
          <dt>{t('area')}</dt>
          <dd>{item.jurisdiction}</dd>
        </div>
        <div>
          <dt>{t('location')}</dt>
          <dd>
            {item.location.lat}, {item.location.lng} (±{item.locationAccuracyM} m)
          </dd>
        </div>
        <div>
          <dt>{t('matchState')}</dt>
          <dd>
            {t(`match.${item.match.state}`)}
            {item.assetId ? ` (${item.assetId})` : ''}
          </dd>
        </div>
        <div>
          <dt>{t('owner')}</dt>
          <dd>{item.routing.ownerBody ? t(`owner.${item.routing.ownerBody}`) : '-'}</dd>
        </div>
        <div>
          <dt>{t('flags')}</dt>
          <dd>{item.flags.length ? item.flags.map((f) => <code key={f}>{f} </code>) : '-'}</dd>
        </div>
        {item.repair.crewId && (
          <div>
            <dt>{t('crew')}</dt>
            <dd>{(REPAIR_CREWS.find((c) => c.crewId === item.repair.crewId) || { label: item.repair.crewId }).label}</dd>
          </div>
        )}
        {item.repair.dueAt && (
          <div>
            <dt>{t('due', { date: '' }).trim()}</dt>
            <dd>{formatDate(item.repair.dueAt, lang)}</dd>
          </div>
        )}
      </dl>
      {lastProgress && <p>{t('progress', { stage: t(`stage.${lastProgress.stage}`), p: lastProgress.percent })}</p>}
      {item.match.candidates.length > 1 && (
        <p>
          {t('candidates')}: {item.match.candidates.map((c) => `${c.assetId} (${c.distanceM} m)`).join(', ')}
        </p>
      )}
      {item.duplicates.length > 0 && OPEN_STATUSES.includes(item.status) && (
        <div>
          <p>{t('duplicates')}:</p>
          <div className="pad-row">
            {item.duplicates.map((d) => (
              <button key={d.reportId} type="button" className="btn btn-outline pad-button" onClick={() => merge(d.reportId)}>
                {t('mergeInto', { ref: d.reportId })}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="pad-hint">{t('media')}</p>
      <p className="pad-hint">{item.auditChainIntact ? t('auditOk', { n: item.auditEvents }) : t('auditBroken')}</p>

      {item.allowedActions.length > 0 && (
        <form className="pad-inline-form" onSubmit={apply}>
          <div className="pad-field">
            <label htmlFor={`${id}-action`}>{t('action')}</label>
            <select id={`${id}-action`} value={action} onChange={(e) => setAction(e.target.value)}>
              {item.allowedActions.map((a) => (
                <option key={a} value={a}>
                  {t(`action.${a}`)}
                </option>
              ))}
            </select>
          </div>

          {action === 'correct' && (
            <>
              <div className="pad-field">
                <label htmlFor={`${id}-class`}>{t('assetType')}</label>
                <select id={`${id}-class`} value={fields.assetClass} onChange={(e) => { set('assetClass', e.target.value); set('defects', fields.defects.filter((d) => (ASSET_TYPE_DEFECTS[e.target.value] || []).includes(d))); }}>
                  {ASSET_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {t(`class.${c}`)}
                    </option>
                  ))}
                </select>
              </div>
              <fieldset className="pad-fieldset">
                <legend>{t('defects')}</legend>
                <div className="pad-checks">
                  {(ASSET_TYPE_DEFECTS[fieldClass] || []).map((code) => (
                    <label key={code} className="pad-check">
                      <input
                        type="checkbox"
                        checked={fields.defects.includes(code)}
                        onChange={() => set('defects', fields.defects.includes(code) ? fields.defects.filter((d) => d !== code) : [...fields.defects, code])}
                      />
                      <span>{t(`defect.${code}`)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="pad-field">
                <label htmlFor={`${id}-asset`}>{t('asset')}</label>
                <select id={`${id}-asset`} value={fields.assetId} onChange={(e) => set('assetId', e.target.value)}>
                  <option value="">{t('keepCurrent')}</option>
                  {item.match.candidates.map((c) => (
                    <option key={c.assetId} value={c.assetId}>
                      {`${c.assetId} (${t(`class.${c.assetClass}`)}, ${c.distanceM} m)`}
                    </option>
                  ))}
                  <option value="__none">{t('noneRegistry')}</option>
                </select>
              </div>
              <div className="pad-field">
                <label htmlFor={`${id}-owner`}>{t('owner')}</label>
                <select id={`${id}-owner`} value={fields.ownerBody} onChange={(e) => set('ownerBody', e.target.value)}>
                  <option value="">{t('keepCurrent')}</option>
                  {OWNER_BODIES.map((o) => (
                    <option key={o} value={o}>
                      {t(`owner.${o}`)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {(action === 'approve' || action === 'correct') && (
            <div className="pad-field">
              <label htmlFor={`${id}-note`}>{t('note')}</label>
              <textarea id={`${id}-note`} rows={2} maxLength={500} value={fields.note} onChange={(e) => set('note', e.target.value)} />
            </div>
          )}

          {REASON_ACTIONS.includes(action) && (
            <div className="pad-field">
              <label htmlFor={`${id}-reason`}>{t('reason')}</label>
              <textarea id={`${id}-reason`} rows={2} maxLength={500} value={fields.reason} onChange={(e) => set('reason', e.target.value)} />
            </div>
          )}

          {action === 'assign' && (
            <div className="pad-field">
              <label htmlFor={`${id}-crew`}>{t('crew')}</label>
              <select id={`${id}-crew`} value={fields.crewId} onChange={(e) => set('crewId', e.target.value)}>
                <option value="">{t('chooseCrew')}</option>
                {crews.map((c) => (
                  <option key={c.crewId} value={c.crewId}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {action === 'progress' && (
            <>
              <div className="pad-field">
                <label htmlFor={`${id}-stage`}>{t('stage')}</label>
                <select id={`${id}-stage`} value={fields.stage} onChange={(e) => set('stage', e.target.value)}>
                  {PROGRESS_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {t(`stage.${s}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pad-field">
                <label htmlFor={`${id}-percent`}>{t('percent')}</label>
                <input id={`${id}-percent`} type="number" min={0} max={100} step={5} value={fields.percent} onChange={(e) => set('percent', e.target.value)} />
              </div>
            </>
          )}

          {action === 'resolve' && (
            <div className="pad-field">
              <label htmlFor={`${id}-evidence`}>{t('evidenceRef')}</label>
              <input id={`${id}-evidence`} type="text" maxLength={80} value={fields.evidenceRef} onChange={(e) => set('evidenceRef', e.target.value)} />
            </div>
          )}

          {action === 'resolve_appeal' && (
            <div className="pad-field">
              <label htmlFor={`${id}-outcome`}>{t('outcome')}</label>
              <select id={`${id}-outcome`} value={fields.outcome} onChange={(e) => set('outcome', e.target.value)}>
                <option value="uphold">{t('outcome.uphold')}</option>
                <option value="overturn">{t('outcome.overturn')}</option>
              </select>
            </div>
          )}

          <button type="submit" className="btn btn-primary pad-button" disabled={state.status === 'sending'}>
            {t('apply')}
          </button>
        </form>
      )}
      {state.status === 'done' && <p role="status">{state.message}</p>}
      {state.status === 'error' && <p role="alert" className="pad-error">{state.message}</p>}
    </article>
  );
}
