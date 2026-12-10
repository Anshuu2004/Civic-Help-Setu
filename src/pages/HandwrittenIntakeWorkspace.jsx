/**
 * src/pages/HandwrittenIntakeWorkspace.jsx
 *
 * Staff page for handwritten applications at offline civic counters (#2756).
 *
 * It makes the counter intake core merged in #2901
 * (src/services/handwrittenCounterIntakeService.js) usable at a counter:
 *  - a paper form layout is chosen from the counter journey (#843) of the staff member's
 *    office, with the script the form is written in;
 *  - the core's record opens from the recogniser output, or empty for typing when there is
 *    no recogniser (none is bundled), and staff save corrections and check every field
 *    one by one (no "check all");
 *  - a completed record goes into the core's offline queue, sealed with AES-GCM under a
 *    non-extractable device key and kept in IndexedDB (handwrittenIntakeSecureQueue.js);
 *  - the queue is sent to /api/handwritten-intake when the counter is online, with status,
 *    failure reasons, retry and delete for staff, and retention on the device.
 *
 * Live mode (staff sign-in configured): role and office come from the API. They are cached in
 * the device queue so the counter keeps working when the server cannot be reached.
 * Demo mode (no sign-in configured): the same workflow and server checks run in this tab
 * with synthetic data in a separate demo database. Nothing is sent anywhere.
 *
 * Digitised records never decide eligibility; the disclaimer is shown and travels with every
 * record.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Info, ShieldCheck, WifiOff } from 'lucide-react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { DEFAULT_CONFIG, SUPPORTED_SCRIPTS, createCounterRecord } from '../services/handwrittenCounterIntakeService';
import {
  buildCounterSchema,
  buildIntakePayload,
  canIntake,
  findIdentityNumberFields,
  listIntakeForms,
  validateIntakeRecord,
} from '../services/handwrittenIntakeWorkflow';
import {
  INTAKE_DB_NAME,
  INTAKE_DEMO_DB_NAME,
  deleteIntakeDatabase,
  localStaffRef,
  openSecureIntakeQueue,
  secureStorageSupport,
} from '../services/handwrittenIntakeSecureQueue';
import {
  createDemoIntakeClient,
  createHttpIntakeClient,
  createSyntheticDemoRecogniser,
  newIntakeId,
  runRecogniser,
  toQueueSender,
} from '../services/handwrittenIntakeClient';
import { INTAKE_LANGUAGES, intakeText, normaliseIntakeLanguage } from '../data/handwrittenIntakeStrings';
import IntakeRecordReview from '../components/handwrittenIntake/IntakeRecordReview';
import IntakeQueuePanel from '../components/handwrittenIntake/IntakeQueuePanel';
import ReceivedRecordsPanel from '../components/handwrittenIntake/ReceivedRecordsPanel';
import './HandwrittenIntakeWorkspace.css';

const AUTO_SYNC_MS = 60 * 1000;
const STALE_DAYS = Math.round(DEFAULT_CONFIG.maxAgeMs / (24 * 3600 * 1000));
const DEMO_STAFF = { counter_staff: 'demo-counter-staff', supervisor: 'demo-supervisor' };
const EMPTY_QUEUE = { mode: null, items: [], stats: { pending: 0, failed: 0, synced: 0, needs_attention: 0 }, retentionDays: 30, rejected: 0 };

const browserOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

function initialJourney() {
  try {
    const value = new URLSearchParams(globalThis.location?.search || '').get('journey');
    return value && /^[a-z0-9-]{1,80}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

function Notice({ tone = 'info', live = false, children }) {
  const Icon = tone === 'error' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : tone === 'warn' ? WifiOff : Info;
  return (
    <div className={`hci-notice hci-notice--${tone}`} role={tone === 'error' ? 'alert' : live ? 'status' : undefined}>
      <Icon size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export default function HandwrittenIntakeWorkspace({ recogniser = null, indexedDBImpl, cryptoImpl } = {}) {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const live = Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  const accountId = live ? auth.user?.id || null : 'demo';
  const dbName = live ? INTAKE_DB_NAME : INTAKE_DEMO_DB_NAME;

  // The page follows the app language unless staff pick another one here.
  const [langChoice, setLang] = useState(null);
  const lang = langChoice || normaliseIntakeLanguage(languageContext?.language);
  const t = useCallback((key, vars) => intakeText(lang, key, vars), [lang]);
  const [client] = useState(() => (live ? createHttpIntakeClient({ getToken: auth.getSessionToken }) : createDemoIntakeClient()));
  const sender = useMemo(() => toQueueSender(client), [client]);

  const [phase, setPhase] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [profile, setProfile] = useState(null);
  const [staffRef, setStaffRef] = useState(null);
  const [storageError, setStorageError] = useState('');
  const [ownerUnsent, setOwnerUnsent] = useState(0);
  const [queueView, setQueueView] = useState(EMPTY_QUEUE);
  const [online, setOnline] = useState(browserOnline);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [demoRole, setDemoRole] = useState('counter_staff');
  const [demoOffline, setDemoOffline] = useState(false);
  const [received, setReceived] = useState([]);

  const [formId, setFormId] = useState('');
  const [formScript, setFormScript] = useState('unknown');
  const [useDemoSample, setUseDemoSample] = useState(false);
  const [record, setRecord] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [unsaved, setUnsaved] = useState(null);

  const queueRef = useRef(null);
  const recordRef = useRef(null);
  const syncingRef = useRef(false);
  const closedRef = useRef(null);
  const focusRef = useRef(null);
  const reviewHeadingRef = useRef(null);

  const forms = useMemo(() => (profile && profile.officeId ? listIntakeForms({ officeId: profile.officeId }) : []), [profile]);
  const staff = useMemo(() => {
    if (!profile) return null;
    if (!live) return { id: DEMO_STAFF[demoRole], role: demoRole };
    return staffRef ? { id: staffRef, role: profile.role } : null;
  }, [profile, live, demoRole, staffRef]);

  const refreshQueue = useCallback(() => {
    const q = queueRef.current;
    if (!q || !q.isOpen()) return;
    setQueueView({ mode: q.mode, items: q.list(), stats: q.stats(), retentionDays: Math.round(q.retentionMs / (24 * 3600 * 1000)), rejected: q.restoreReport.rejected });
  }, []);

  // Open the device queue and find out who is signed in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPhase('loading');
      setLoadError('');
      setStorageError('');
      setOwnerUnsent(0);
      if (live && !accountId) {
        const previous = closedRef.current;
        closedRef.current = null;
        // Sign-out: the queue was locked when the account went away. With nothing unsent, the
        // device data (key included) is deleted as well.
        if (previous && previous.unsent === 0) await deleteIntakeDatabase(indexedDBImpl, previous.dbName).catch(() => {});
        if (!cancelled) setPhase(previous ? 'locked' : 'signed_out');
        return;
      }
      const support = secureStorageSupport({ cryptoImpl, indexedDBImpl });
      let ref = live ? null : 'demo-device';
      let queue = null;
      let unsentOther = 0;
      let storageCode = '';
      if (!support.crypto) storageCode = 'crypto_unavailable';
      else {
        if (live) ref = await localStaffRef(accountId, cryptoImpl);
        try {
          queue = await openSecureIntakeQueue({ ownerRef: ref, indexedDBImpl, cryptoImpl, dbName });
        } catch (err) {
          if (err && err.code === 'owner_mismatch') unsentOther = err.unsent;
          else storageCode = (err && err.code) || 'storage_failed';
        }
      }
      const me = await client.whoami();
      let prof = null;
      if (me && me.ok) {
        prof = { role: me.actor.role, officeId: me.actor.officeId, fromCache: false };
        if (queue && prof.officeId) await queue.saveProfile(prof).catch(() => {});
      } else if (me && me.code === 'network_error' && queue) {
        const cached = await queue.getProfile().catch(() => null);
        if (cached) prof = { role: cached.role, officeId: cached.officeId, fromCache: true };
      }
      if (cancelled) {
        if (queue) queue.lock();
        return;
      }
      queueRef.current = queue;
      setStaffRef(ref);
      setStorageError(storageCode);
      setOwnerUnsent(unsentOther);
      setProfile(prof);
      refreshQueue();
      if (!prof) {
        const code = (me && me.code) || 'unknown';
        setLoadError(code);
        setPhase(code === 'staff_role_required' ? 'no_role' : code === 'authentication_required' || code === 'invalid_token' ? 'signed_out' : 'error');
      } else if (!prof.officeId) setPhase('no_office');
      else if (unsentOther) setPhase('owner_mismatch');
      else setPhase('ready');
    })();
    return () => {
      cancelled = true;
      const q = queueRef.current;
      queueRef.current = null;
      recordRef.current = null;
      setRecord(null);
      setUnsaved(null);
      if (q) {
        closedRef.current = { unsent: q.unsentCount(), dbName };
        q.lock();
      }
    };
  }, [live, accountId, client, dbName, reloadToken, indexedDBImpl, cryptoImpl, refreshQueue]);

  const runSync = useCallback(async ({ manual = false } = {}) => {
    const q = queueRef.current;
    if (!q || !q.isOpen() || syncingRef.current) return null;
    if (!browserOnline()) {
      if (manual) setMessage({ tone: 'warn', text: t('sendOffline') });
      return null;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await q.sync(sender, manual ? { ignoreBackoff: true } : {});
      if (manual) setMessage({ tone: result.failed.length ? 'warn' : 'ok', text: t('sendResult', { synced: result.synced.length, failed: result.failed.length }) });
      return result;
    } catch (err) {
      if (!err || err.code !== 'locked') setMessage({ tone: 'error', text: t('error_unknown') });
      return null;
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      refreshQueue();
    }
  }, [sender, t, refreshQueue]);

  // Connection changes, and a periodic try for items whose backoff has ended.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      runSync();
    };
    const goOffline = () => setOnline(false);
    globalThis.addEventListener?.('online', goOnline);
    globalThis.addEventListener?.('offline', goOffline);
    const timer = setInterval(() => runSync(), AUTO_SYNC_MS);
    return () => {
      globalThis.removeEventListener?.('online', goOnline);
      globalThis.removeEventListener?.('offline', goOffline);
      clearInterval(timer);
    };
  }, [runSync]);

  const loadReceived = useCallback(async () => {
    if (!profile || !canIntake(profile, 'list') || !browserOnline()) return;
    const res = await client.records();
    if (res && res.ok) setReceived(res.items);
  }, [client, profile]);

  // Send what is due as soon as the page is ready (and refresh the supervisor list).
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    let stopped = false;
    const timer = setTimeout(() => {
      if (!stopped) runSync().then(() => loadReceived());
    }, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [phase, runSync, loadReceived]);

  // Move focus after an action so keyboard and screen-reader users stay in place.
  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    focusRef.current = null;
    const el = typeof document === 'undefined' ? null : document.getElementById(target);
    if (el && typeof el.focus === 'function') el.focus();
  });

  const announce = (tone, text) => {
    setMessage({ tone, text });
    focusRef.current = 'hci-message';
  };

  // A link from the counter journey page (?journey=...) preselects that journey's form.
  const defaultFormId = useMemo(() => {
    const journey = initialJourney();
    return forms.length ? (forms.find((f) => f.journeyId === journey) || forms[0]).id : '';
  }, [forms]);
  const selectedFormId = forms.some((f) => f.id === formId) ? formId : defaultFormId;
  const selectedForm = forms.find((f) => f.id === selectedFormId) || null;
  const canComplete = Boolean(queueView.mode) && !storageError;

  const refreshRecord = () => {
    const rec = recordRef.current;
    if (!rec) return;
    const byKey = Object.fromEntries(rec.reviewList().map((f) => [f.key, f]));
    setRecord((prev) => (prev ? { ...prev, fields: prev.order.map((k) => byKey[k]) } : prev));
  };

  async function startRecord() {
    if (!selectedForm || !staff || recordRef.current) return;
    setMessage(null);
    const schema = buildCounterSchema(selectedForm, { formScript });
    const engine = !live && useDemoSample ? createSyntheticDemoRecogniser() : recogniser;
    const recognised = engine ? await runRecogniser(engine, { form: selectedForm, formScript }) : null;
    const rec = createCounterRecord(schema, recognised);
    recordRef.current = rec;
    const list = rec.reviewList();
    setRecord({ form: selectedForm, formScript, order: list.map((f) => f.key), fields: list, recogniserFailed: Boolean(engine && !recognised) });
    setDrafts(Object.fromEntries(list.map((f) => [f.key, f.text])));
    setTimeout(() => reviewHeadingRef.current?.focus(), 0);
  }

  function cancelRecord() {
    if (!recordRef.current) return;
    if (typeof globalThis.confirm === 'function' && !globalThis.confirm(t('confirmCancel'))) return;
    recordRef.current = null;
    setRecord(null);
    setDrafts({});
  }

  function saveField(key) {
    const rec = recordRef.current;
    if (!rec || !staff) return;
    try {
      const view = rec.edit(staff, key, drafts[key] ?? '');
      setDrafts((d) => ({ ...d, [key]: view.text }));
      refreshRecord();
      focusRef.current = `hci-field-${key}-verify`;
    } catch (err) {
      announce('error', t(`error_${err.code}`) === `error_${err.code}` ? t('error_unknown') : t(`error_${err.code}`));
    }
  }

  function verifyField(key) {
    const rec = recordRef.current;
    if (!rec || !staff) return;
    try {
      rec.verify(staff, key);
      refreshRecord();
      const next = record.order.find((k) => k !== key && !rec.reviewList().find((f) => f.key === k).verified);
      focusRef.current = next ? `hci-field-${next}` : 'hci-complete';
    } catch {
      announce('error', t('error_unknown'));
    }
  }

  const fieldLabel = (key) => (t(`field_${key}`) === `field_${key}` ? key : t(`field_${key}`));

  async function saveToQueue(payload, intakeId) {
    const q = queueRef.current;
    try {
      await q.enqueue(payload, intakeId);
      setUnsaved(null);
      announce('ok', t('queued'));
    } catch (err) {
      if (err && err.code === 'storage_failed') {
        setUnsaved(null);
        announce('warn', t('storageFailed'));
      } else {
        // Keep the completed payload in this page so staff can try again; the id stays the same.
        setUnsaved({ payload, intakeId });
        announce('error', t('storageFailed'));
      }
    }
    refreshQueue();
    runSync();
  }

  async function completeRecord() {
    const rec = recordRef.current;
    const q = queueRef.current;
    if (!rec || !staff || !q || !record) return;
    const status = rec.status();
    if (!status.complete) {
      announce('error', t('notAllChecked', { fields: status.unverified.map(fieldLabel).join(', ') }));
      return;
    }
    const values = Object.fromEntries(rec.reviewList().map((f) => [f.key, f.text]));
    const identity = findIdentityNumberFields(record.form, values);
    if (identity.length) {
      announce('error', `${t('identityWarning')} (${identity.map(fieldLabel).join(', ')})`);
      return;
    }
    if (q.list().length >= DEFAULT_CONFIG.maxQueue) {
      announce('error', t('queueFull'));
      return;
    }
    setBusy(true);
    try {
      const completed = rec.complete(staff);
      const payload = buildIntakePayload({ completed, auditLog: rec.auditLog(), form: record.form, formScript: record.formScript });
      const check = validateIntakeRecord(JSON.parse(JSON.stringify(payload)));
      recordRef.current = null;
      setRecord(null);
      setDrafts({});
      if (!check.ok) {
        announce('error', t(`error_${check.code}`));
        return;
      }
      await saveToQueue(payload, newIntakeId());
    } catch (err) {
      announce('error', err && err.code === 'not_verified' ? t('notAllChecked', { fields: (err.unverified || []).map(fieldLabel).join(', ') }) : t('error_unknown'));
    } finally {
      setBusy(false);
    }
  }

  async function queueAction(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      announce('error', t(`error_${err && err.code}`) === `error_${err && err.code}` ? t('error_unknown') : t(`error_${err.code}`));
    } finally {
      setBusy(false);
      refreshQueue();
    }
  }

  const retryItem = (id) => queueAction(async () => {
    await queueRef.current.retry(id);
    await runSync();
  });

  const discardItem = (id) => queueAction(async () => {
    if (typeof globalThis.confirm === 'function' && !globalThis.confirm(t('confirmDiscard'))) return;
    await queueRef.current.discard(id);
  });

  const deleteDeviceData = () => queueAction(async () => {
    const q = queueRef.current;
    const unsent = q ? q.unsentCount() : ownerUnsent;
    if (unsent > 0 && !canIntake(profile, 'wipe_device')) {
      announce('error', t('deleteNeedsSupervisor'));
      return;
    }
    if (typeof globalThis.confirm === 'function' && !globalThis.confirm(t('confirmDeleteDevice', { count: unsent }))) return;
    if (q && q.isOpen()) await q.destroy();
    else await deleteIntakeDatabase(indexedDBImpl, dbName);
    queueRef.current = null;
    closedRef.current = null;
    setQueueView(EMPTY_QUEUE);
    announce('ok', t('deviceDeleted'));
    setReloadToken((n) => n + 1);
  });

  const deleteReceived = (intakeId, reason) => queueAction(async () => {
    const res = await client.deleteRecord(intakeId, reason);
    if (!res.ok) throw Object.assign(new Error(res.code), { code: res.code });
    await loadReceived();
  });

  const runRetention = () => queueAction(async () => {
    const res = await client.runRetention();
    if (!res.ok) throw Object.assign(new Error(res.code), { code: res.code });
    announce('ok', t('retentionDone', { count: res.purged }));
    await loadReceived();
  });

  async function switchDemoRole(role) {
    client.setRole(role);
    setDemoRole(role);
    const me = await client.whoami();
    if (me.ok) setProfile({ role: me.actor.role, officeId: me.actor.officeId, fromCache: false });
  }

  const checkedCount = record ? record.fields.filter((f) => f.verified).length : 0;
  const storageText = storageError === 'crypto_unavailable' ? t('storageUnavailable')
    : storageError ? t('storageSession')
      : queueView.mode === 'session' ? t('storageSession') : t('storagePersistent');

  return (
    <main className="hci-page section">
      <div className="hci-container container">
        <header className="hci-header">
          <div>
            <h1 className="hci-title">{t('title')}</h1>
            <p className="hci-intro">{t('intro')}</p>
          </div>
          <div className="hci-lang">
            <label htmlFor="hci-language" className="hci-label">{t('language')}</label>
            <select id="hci-language" className="hci-input hci-input--inline" value={lang} onChange={(e) => setLang(normaliseIntakeLanguage(e.target.value))}>
              {INTAKE_LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
            </select>
          </div>
        </header>

        <section className="hci-section" aria-labelledby="hci-rules-title">
          <h2 id="hci-rules-title" className="hci-visually-hidden">{t('safeguardsTitle')}</h2>
          <Notice tone="info"><strong>{t('disclaimer')}</strong></Notice>
          <Notice tone="info">{t('verifyRule')}</Notice>
          <Notice tone="info">{live ? t('noRecogniser') : `${t('noRecogniser')} ${t('demoRecogniserNote')}`}</Notice>
          <p className="hci-status-line">
            <span className={online ? 'hci-pill hci-pill--ok' : 'hci-pill hci-pill--warn'}>
              {online ? <ShieldCheck size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
              {online ? t('online') : t('offline')}
            </span>
            {profile && <span className="hci-pill">{t(`role_${profile.role}`)}</span>}
          </p>
          {phase === 'ready' && <Notice tone={storageError || queueView.mode === 'session' ? 'warn' : 'info'}>{storageText}</Notice>}
          {queueView.rejected > 0 && <Notice tone="warn">{t('restoreRejected', { count: queueView.rejected })}</Notice>}
        </section>

        {!live && (
          <section className="hci-section hci-demo" aria-labelledby="hci-demo-title">
            <h2 id="hci-demo-title" className="hci-visually-hidden">{t('demoTitle')}</h2>
            <p>{t('demoMode')}</p>
            <div className="hci-row">
              <div>
                <label htmlFor="hci-demo-role" className="hci-label">{t('demoRole')}</label>
                <select id="hci-demo-role" className="hci-input hci-input--inline" value={demoRole} onChange={(e) => switchDemoRole(e.target.value)} disabled={Boolean(record)}>
                  {client.roles.map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}
                </select>
              </div>
              <label className="hci-check">
                <input type="checkbox" checked={demoOffline} onChange={(e) => setDemoOffline(client.setOffline(e.target.checked))} />
                {t('demoOffline')}
              </label>
            </div>
          </section>
        )}

        <div id="hci-message" tabIndex={-1} className="hci-message" aria-live="polite">
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
        </div>

        {phase === 'loading' && <p role="status">{t('loading')}</p>}
        {phase === 'signed_out' && <Notice tone="warn">{t('signInRequired')}</Notice>}
        {phase === 'locked' && <Notice tone="warn">{t('locked')}</Notice>}
        {phase === 'no_role' && <Notice tone="error">{t('noRole')}</Notice>}
        {phase === 'no_office' && <Notice tone="error">{t('noOffice')}</Notice>}
        {phase === 'error' && (
          <Notice tone="error">
            <p>{t('loadFailed', { reason: t(`error_${loadError}`) === `error_${loadError}` ? t('error_unknown') : t(`error_${loadError}`) })}</p>
            <button type="button" className="hci-btn" onClick={() => setReloadToken((n) => n + 1)}>{t('tryAgain')}</button>
          </Notice>
        )}
        {phase === 'owner_mismatch' && (
          <Notice tone="warn">
            <p>{t('ownerMismatch', { count: ownerUnsent })}</p>
            {canIntake(profile, 'wipe_device') && (
              <button type="button" className="hci-btn hci-btn--danger" onClick={deleteDeviceData} disabled={busy}>{t('ownerMismatchDelete')}</button>
            )}
          </Notice>
        )}

        {phase === 'ready' && (
          <>
            <section className="hci-section" aria-labelledby="hci-start-title">
              <h2 id="hci-start-title"><ClipboardList size={20} aria-hidden="true" /> {t('startTitle')}</h2>
              {forms.length === 0 ? (
                <p className="hci-empty">{t('noForms')}</p>
              ) : (
                <div className="hci-start">
                  <div>
                    <label htmlFor="hci-form" className="hci-label">{t('formLabel')}</label>
                    <select id="hci-form" className="hci-input" value={selectedFormId} onChange={(e) => setFormId(e.target.value)} disabled={Boolean(record)} aria-describedby="hci-form-counter">
                      {forms.map((f) => <option key={f.id} value={f.id}>{t(`form_${f.id}`) === `form_${f.id}` ? f.title : t(`form_${f.id}`)}</option>)}
                    </select>
                    {selectedForm && (
                      <p id="hci-form-counter" className="hci-sub">
                        {t('counterStep', { order: selectedForm.counterOrder, counter: selectedForm.counterTitle, office: selectedForm.officeName })}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="hci-script" className="hci-label">{t('scriptLabel')}</label>
                    <select id="hci-script" className="hci-input" value={formScript} onChange={(e) => setFormScript(e.target.value)} disabled={Boolean(record)} aria-describedby="hci-script-hint">
                      <option value="unknown">{t('script_unknown')}</option>
                      {SUPPORTED_SCRIPTS.map((s) => <option key={s} value={s}>{t(`script_${s}`)}</option>)}
                    </select>
                    <p id="hci-script-hint" className="hci-sub">{t('scriptHint')}</p>
                  </div>
                  {!live && (
                    <label className="hci-check">
                      <input type="checkbox" checked={useDemoSample} onChange={(e) => setUseDemoSample(e.target.checked)} disabled={Boolean(record)} />
                      {t('useDemoSample')}
                    </label>
                  )}
                  {!canComplete && <Notice tone="error">{t('storageUnavailable')}</Notice>}
                  <div className="hci-actions">
                    <button type="button" className="hci-btn hci-btn--primary" onClick={startRecord} disabled={Boolean(record) || !selectedForm || !canComplete || busy}>
                      {t('startRecord')}
                    </button>
                    {record && <p className="hci-sub">{t('recordOpen')}</p>}
                  </div>
                </div>
              )}
            </section>

            {unsaved && (
              <Notice tone="error">
                <p>{t('unsavedRecord')}</p>
                <button type="button" className="hci-btn" onClick={() => saveToQueue(unsaved.payload, unsaved.intakeId)} disabled={busy}>{t('tryAgain')}</button>
              </Notice>
            )}

            {record && (
              <section className="hci-section" aria-labelledby="hci-review-title">
                <h2 id="hci-review-title" tabIndex={-1} ref={reviewHeadingRef}>{t('reviewTitle')}</h2>
                <p className="hci-sub">{t(`form_${record.form.id}`)} · {record.form.counterTitle}</p>
                {record.recogniserFailed && <Notice tone="warn">{t('recogniserFailed')}</Notice>}
                <p className="hci-sub">{t('reviewHint')}</p>
                <p className="hci-progress" role="status">{t('progress', { done: checkedCount, total: record.fields.length })}</p>
                <progress className="hci-progress-bar" max={record.fields.length} value={checkedCount} aria-hidden="true" />
                <IntakeRecordReview
                  t={t}
                  fields={record.fields}
                  drafts={drafts}
                  busy={busy}
                  onDraft={(key, value) => setDrafts((d) => ({ ...d, [key]: value }))}
                  onSave={saveField}
                  onVerify={verifyField}
                />
                <div className="hci-actions hci-actions--end">
                  <button type="button" className="hci-btn" onClick={cancelRecord} disabled={busy}>{t('cancelRecord')}</button>
                  <button type="button" id="hci-complete" className="hci-btn hci-btn--primary" onClick={completeRecord} disabled={busy}>
                    {t('completeRecord')}
                  </button>
                </div>
              </section>
            )}

            <section className="hci-section" aria-labelledby="hci-queue-title">
              <h2 id="hci-queue-title">{t('queueTitle')}</h2>
              <IntakeQueuePanel
                t={t}
                items={queueView.items}
                stats={queueView.stats}
                online={online}
                syncing={syncing}
                busy={busy}
                staleDays={STALE_DAYS}
                retentionDays={queueView.retentionDays}
                onSendNow={() => runSync({ manual: true })}
                onRetry={retryItem}
                onDiscard={discardItem}
              />
            </section>

            {canIntake(profile, 'list') && (
              <section className="hci-section" aria-labelledby="hci-received-title">
                <h2 id="hci-received-title">{t('receivedTitle')}</h2>
                <ReceivedRecordsPanel t={t} items={received} busy={busy} onDelete={deleteReceived} onRunRetention={runRetention} />
              </section>
            )}

            <section className="hci-section" aria-labelledby="hci-device-title">
              <h2 id="hci-device-title">{t('deviceTitle')}</h2>
              <p className="hci-sub">{t('deviceExplain')}</p>
              <div className="hci-actions">
                <button type="button" className="hci-btn hci-btn--danger" onClick={deleteDeviceData} disabled={busy || Boolean(record)}>
                  {t('deleteDeviceData')}
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
