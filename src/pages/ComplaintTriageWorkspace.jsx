/**
 * src/pages/ComplaintTriageWorkspace.jsx
 *
 * Civic complaints with human-reviewed triage (#2752). Routes: /complaint-triage and
 * /report-complaint.
 *
 * Citizens file a complaint with a structured form and a free-text description (any
 * language), follow it, ask for corrections, appeal decisions, confirm a fix and delete
 * it. Staff see a review dashboard with the suggested category, urgency, explanation
 * and routing evidence, and record every decision themselves.
 *
 * Live mode (Clerk configured): /api/complaint-triage with the session token; roles and
 * areas come from Clerk publicMetadata on the server. Demo mode: the same workflow runs
 * in this tab on SYNTHETIC areas with demo users; nothing is sent or saved.
 *
 * The suggestion comes from src/services/multilingualComplaintTriageService.js (#2907)
 * with the grievance department phrase rules as its classifier; no model is added.
 * Nothing is kept in browser storage.
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { MessageSquareWarning } from 'lucide-react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { COMPLAINT_UI_LANGUAGES, createComplaintTranslator, pickComplaintLanguage } from '../data/complaintTriageStrings.js';
import { DEMO_ACTORS, createApiComplaintClient, createDemoComplaintClient } from '../services/complaintTriageClient.js';
import { can } from '../services/complaintTriageWorkflowService.js';
import { errorText, labelFor } from '../components/complaintTriage/complaintTriageUi.js';
import { Notice } from '../components/complaintTriage/ComplaintTriageParts.jsx';
import ComplaintForm from '../components/complaintTriage/ComplaintForm.jsx';
import MyComplaints from '../components/complaintTriage/MyComplaints.jsx';
import NotificationsPanel from '../components/complaintTriage/NotificationsPanel.jsx';
import StaffDashboard from '../components/complaintTriage/StaffDashboard.jsx';
import AuditPanel from '../components/complaintTriage/AuditPanel.jsx';
import './ComplaintTriageWorkspace.css';

const LOADING = { status: 'loading', config: null, me: null, errorCode: '' };
const EMPTY_LIST = { items: [], nextCursor: null, loading: true, error: '' };

export default function ComplaintTriageWorkspace() {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickComplaintLanguage(languageContext && languageContext.language ? languageContext.language : localLanguage);
  const t = useMemo(() => createComplaintTranslator(language), [language]);
  const changeLanguage = (code) => {
    if (languageContext && typeof languageContext.setLanguage === 'function') languageContext.setLanguage(code);
    else setLocalLanguage(code);
  };

  const liveAvailable = Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  // Clerk's getToken reads the current session each time, so the client is created once.
  const [apiClient] = useState(() => (liveAvailable ? createApiComplaintClient({ getToken: auth.getSessionToken }) : null));
  const [demoClient] = useState(() => createDemoComplaintClient());
  const [demo, setDemo] = useState(!liveAvailable);
  const client = demo || !apiClient ? demoClient : apiClient;
  const [actorKey, setActorKey] = useState(DEMO_ACTORS[0].key);

  const [view, setView] = useState(LOADING);
  const [reloadKey, setReloadKey] = useState(0);
  const [section, setSection] = useState(null);
  const [dataKey, setDataKey] = useState(0);
  const [mine, setMine] = useState(EMPTY_LIST);
  const [notifications, setNotifications] = useState({ data: null, loading: true, error: '' });

  useEffect(() => {
    let cancelled = false;
    client.health()
      .then(async (config) => {
        try {
          const me = await client.me();
          if (!cancelled) setView({ status: 'ready', config, me, errorCode: '' });
        } catch (err) {
          if (!cancelled) setView({ status: err && err.status === 401 ? 'signin' : 'error', config, me: null, errorCode: err && err.code ? err.code : 'generic' });
        }
      })
      .catch((err) => {
        if (!cancelled) setView({ status: 'error', config: null, me: null, errorCode: err && err.code === 'network_unavailable' ? 'network_unavailable' : 'unavailable' });
      });
    return () => {
      cancelled = true;
    };
  }, [client, actorKey, reloadKey]);

  const ready = view.status === 'ready';
  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;
    client.listMine()
      .then((page) => {
        if (!cancelled) setMine({ items: page.items, nextCursor: page.nextCursor, loading: false, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setMine({ items: [], nextCursor: null, loading: false, error: errorText(t, err) });
      });
    client.listNotifications()
      .then((data) => {
        if (!cancelled) setNotifications({ data, loading: false, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setNotifications({ data: null, loading: false, error: errorText(t, err) });
      });
    return () => {
      cancelled = true;
    };
  }, [client, ready, actorKey, dataKey, t]);

  const refreshData = () => setDataKey((k) => k + 1);
  const restart = () => {
    setView(LOADING);
    setMine(EMPTY_LIST);
    setNotifications({ data: null, loading: true, error: '' });
    setSection(null);
  };
  const retry = () => {
    restart();
    setReloadKey((k) => k + 1);
  };
  const switchMode = (toDemo) => {
    restart();
    setDemo(toDemo);
  };
  const changeActor = (key) => {
    demoClient.setActor(key);
    restart();
    setActorKey(key);
  };

  const moreMine = async () => {
    setMine((prev) => ({ ...prev, loading: true }));
    try {
      const page = await client.listMine({ cursor: mine.nextCursor });
      setMine((prev) => ({ items: [...prev.items, ...page.items], nextCursor: page.nextCursor, loading: false, error: '' }));
    } catch (err) {
      setMine((prev) => ({ ...prev, loading: false, error: errorText(t, err) }));
    }
  };
  const mineChanged = (complaint) => {
    setMine((prev) => ({ ...prev, items: prev.items.map((c) => (c.id === complaint.id ? complaint : c)) }));
    refreshData();
  };
  const mineRemoved = (id) => {
    setMine((prev) => ({ ...prev, items: prev.items.filter((c) => c.id !== id) }));
    refreshData();
  };

  const me = view.me;
  const role = me ? me.role : 'citizen';
  const isStaff = can(role, 'list');
  const showAudit = can(role, 'audit') || can(role, 'retention');
  const sections = [
    ...(isStaff ? ['dashboard'] : []),
    'form',
    'mine',
    'notifications',
    ...(showAudit ? ['audit'] : []),
  ];
  const current = section && sections.includes(section) ? section : sections[0];
  const unread = notifications.data ? notifications.data.unread : 0;
  const storage = me && me.storage ? me.storage : null;
  const scopeLabel = me && me.jurisdiction === '*' ? t('area.all') : labelFor(t, 'area', me ? me.jurisdiction : '');

  return (
    <div className="section ct-page" lang={language}>
      <div className="container ct-container">
        <header className="ct-panel ct-header">
          <h1 className="ct-h1"><MessageSquareWarning size={24} aria-hidden="true" /> {t('title')}</h1>
          <p>{t('intro')}</p>
          <div className="ct-toolbar">
            <div className="ct-field ct-field--inline">
              <label htmlFor="ct-language">{t('language')}</label>
              <select id="ct-language" value={language} onChange={(e) => changeLanguage(e.target.value)}>
                {COMPLAINT_UI_LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
              </select>
            </div>
            {demo && liveAvailable ? <button type="button" className="btn btn-secondary ct-button" onClick={() => switchMode(false)}>{t('leaveDemo')}</button> : null}
          </div>
        </header>

        {demo || !apiClient ? (
          <Notice tone="warn">
            <p className="ct-tight"><span className="ct-strong">{t('mode.demo')}</span></p>
            <div className="ct-field ct-field--inline">
              <label htmlFor="ct-demo-actor">{t('demo.actor')}</label>
              <select id="ct-demo-actor" value={actorKey} onChange={(e) => changeActor(e.target.value)}>
                {DEMO_ACTORS.map((a) => <option key={a.key} value={a.key}>{t(`demo.${a.key}`)}</option>)}
              </select>
            </div>
            <p className="ct-help ct-tight">{t('demo.notice')}</p>
          </Notice>
        ) : ready ? (
          <Notice tone={storage && storage.persistent ? 'info' : 'warn'}>{storage && storage.persistent ? t('mode.live') : t('mode.liveMemory')}</Notice>
        ) : null}

        {view.status === 'loading' ? <div className="ct-panel" role="status" aria-live="polite">{t('loading')}</div> : null}

        {view.status === 'signin' ? (
          <Notice tone="info">
            <p className="ct-tight">{t('state.signin_required')} <a href="/login">{t('signIn')}</a></p>
            <p className="ct-tight">{t('state.demoOffer')}</p>
            <button type="button" className="btn btn-secondary ct-button" onClick={() => switchMode(true)}>{t('useDemo')}</button>
          </Notice>
        ) : null}

        {view.status === 'error' ? (
          <Notice tone="error">
            <p className="ct-tight">{view.errorCode === 'unavailable' ? t('state.unavailable') : errorText(t, { code: view.errorCode })}</p>
            <div className="ct-actions">
              <button type="button" className="btn btn-secondary ct-button" onClick={retry}>{t('retry')}</button>
              {!demo ? <button type="button" className="btn btn-secondary ct-button" onClick={() => switchMode(true)}>{t('useDemo')}</button> : null}
            </div>
            {!demo ? <p className="ct-help ct-tight">{t('state.demoOffer')}</p> : null}
          </Notice>
        ) : null}

        {ready ? (
          <>
            <p className="ct-you">{isStaff ? t('you.staff', { role: labelFor(t, 'role', role), area: scopeLabel }) : t('you.citizen')}</p>
            <nav className="ct-nav" aria-label={t('nav.label')}>
              {sections.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={current === s ? 'btn btn-primary ct-button' : 'btn btn-secondary ct-button'}
                  aria-current={current === s ? 'page' : undefined}
                  onClick={() => setSection(s)}
                >
                  {t(`section.${s}`)}
                  {s === 'notifications' && unread ? ` (${unread})` : ''}
                </button>
              ))}
            </nav>

            {current === 'dashboard' ? (
              <StaffDashboard key={`dash-${actorKey}`} config={view.config} client={client} me={me} t={t} language={language} onChanged={refreshData} />
            ) : null}
            {current === 'form' ? (
              <ComplaintForm key={`form-${actorKey}`} config={view.config} client={client} language={language} t={t} onSubmitted={refreshData} />
            ) : null}
            {current === 'mine' ? (
              <MyComplaints
                key={`mine-${actorKey}`}
                items={mine.items}
                nextCursor={mine.nextCursor}
                loading={mine.loading}
                error={mine.error}
                config={view.config}
                client={client}
                t={t}
                language={language}
                onChanged={mineChanged}
                onRemoved={mineRemoved}
                onMore={moreMine}
                onRetry={refreshData}
              />
            ) : null}
            {current === 'notifications' ? (
              <NotificationsPanel data={notifications.data} loading={notifications.loading} error={notifications.error} client={client} t={t} language={language} onChanged={refreshData} onRetry={refreshData} />
            ) : null}
            {current === 'audit' ? (
              <AuditPanel key={`audit-${actorKey}`} config={view.config} client={client} me={me} t={t} language={language} canAudit={can(role, 'audit')} canRetention={can(role, 'retention')} onChanged={refreshData} />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
