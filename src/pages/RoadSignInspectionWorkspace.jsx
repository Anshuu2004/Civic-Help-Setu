import { useCallback, useContext, useMemo, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { ROAD_SIGN_UI_LANGUAGES, createRoadSignTranslator, pickRoadSignLanguage } from '../data/roadSignInspectionStrings.js';
import { DEMO_ACTORS, createApiInspectionClient, createDemoInspectionClient } from '../services/roadSignInspectionClient.js';
import { errorMessage, useInspectionData } from '../components/roadSignInspection/inspectionUiHelpers.js';
import InspectionForm from '../components/roadSignInspection/InspectionForm.jsx';
import ReviewQueue from '../components/roadSignInspection/ReviewQueue.jsx';
import TaskPanel from '../components/roadSignInspection/TaskPanel.jsx';
import InventoryChangePanel from '../components/roadSignInspection/InventoryChangePanel.jsx';
import NotificationPanel from '../components/roadSignInspection/NotificationPanel.jsx';
import './RoadSignInspectionWorkspace.css';

const SECTIONS = Object.freeze(['summary', 'form', 'queue', 'tasks', 'changes', 'notifications']);

/**
 * Road-sign inspection workspace (#2750).
 *
 * Inspectors record what they see at a sign; supervisors review, correct, approve
 * or reject the findings. Approval creates an inspection task, never a repair order,
 * and inventory changes need a second supervisor's approval. Priorities come from
 * the fixed rules in roadSignInventoryService.js.
 *
 * Live mode calls /api/road-sign-inspections with the Clerk session. When the live
 * service cannot be used, the page offers a demo mode that runs the same workflow in
 * the browser on synthetic data.
 *
 * `apiClient` can be injected (tests); otherwise one is built from the auth context.
 */
export default function RoadSignInspectionWorkspace({ apiClient = null }) {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickRoadSignLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createRoadSignTranslator(language), [language]);

  // Clerk's getToken is memoised (useCallback), so the client is not rebuilt on every render.
  const getToken = auth?.getSessionToken || null;
  const liveClient = useMemo(() => apiClient || createApiInspectionClient({ getToken }), [apiClient, getToken]);
  const [demoClient, setDemoClient] = useState(null);
  const [demoActorKey, setDemoActorKey] = useState(DEMO_ACTORS[0].key);
  const client = demoClient || liveClient;

  const [accessKey, setAccessKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [draft, setDraft] = useState(null);
  const [draftKey, setDraftKey] = useState(0);

  const checkAccess = useCallback(async () => {
    const health = await liveClient.health();
    if (!liveClient.hasToken) return { status: 'signin_required', health };
    try {
      await liveClient.summary();
      return { status: 'ready', health };
    } catch (err) {
      if (err?.status === 401) return { status: 'signin_required', health };
      if (err?.status === 403) return { status: 'forbidden', health };
      throw err;
    }
  }, [liveClient]);
  const access = useInspectionData(demoClient ? null : checkAccess, accessKey);
  const ready = Boolean(demoClient) || access.data?.status === 'ready';

  const loadSummary = useCallback(() => client.summary(), [client]);
  const summaryState = useInspectionData(ready ? loadSummary : null, refreshKey);
  const summary = summaryState.data;
  const actor = summary?.actor || null;

  const onChanged = useCallback((message) => {
    if (typeof message === 'string' && message) setAnnouncement(message);
    setRefreshKey((k) => k + 1);
  }, []);

  const onSuggestChange = useCallback((suggested) => {
    setDraft(suggested);
    setDraftKey((k) => k + 1);
  }, []);

  function changeLanguage(code) {
    if (languageContext?.setLanguage) languageContext.setLanguage(code);
    else setLocalLanguage(code);
  }

  function startDemo() {
    const demo = createDemoInspectionClient({ actorKey: demoActorKey });
    setDemoClient(demo);
    setAnnouncement('');
    setRefreshKey((k) => k + 1);
  }

  function leaveDemo() {
    setDemoClient(null);
    setAnnouncement('');
    setAccessKey((k) => k + 1);
  }

  function changeDemoActor(key) {
    demoClient?.setActor(key);
    setDemoActorKey(key);
    setAnnouncement('');
    setRefreshKey((k) => k + 1);
  }

  const health = demoClient ? null : access.data?.health;
  const modeText = demoClient ? t('mode.demo') : health?.storage?.persistent ? t('mode.live') : t('mode.liveMemory');
  const synthetic = demoClient ? true : Boolean(health?.inventory?.synthetic);
  const panelKey = demoClient ? `demo:${demoActorKey}` : 'live';
  const shared = { client, t, language, refreshKey, onChanged };

  let gate = null;
  if (!demoClient && !ready) {
    if (access.loading && !access.data) {
      gate = <p role="status">{t('loading')}</p>;
    } else {
      const status = access.error ? 'unavailable' : access.data?.status || 'unavailable';
      gate = (
        <div role="alert" className={`rsi-alert ${status === 'unavailable' ? 'rsi-alert--error' : 'rsi-alert--warn'}`}>
          <p>{t(`state.${status}`)}</p>
          {access.error && access.error.code !== 'network_unavailable' ? <p>{errorMessage(t, access.error)}</p> : null}
          <p>{t('state.demoOffer')}</p>
          <div className="rsi-button-row">
            <button type="button" className="rsi-button" onClick={() => setAccessKey((k) => k + 1)}>
              {t('retry')}
            </button>
            <button type="button" className="rsi-button rsi-button--primary" onClick={startDemo}>
              {t('useDemo')}
            </button>
          </div>
        </div>
      );
    }
  }

  return (
    <div className="section rsi-page" lang={language}>
      <div className="container rsi-container">
        <header className="rsi-header">
          <div>
            <h1 id="rsi-title" className="rsi-title">
              {t('title')}
            </h1>
            <p className="rsi-intro">{t('intro')}</p>
          </div>
          <label className="rsi-label rsi-label--inline" htmlFor="rsi-language">
            {t('language')}
            <select id="rsi-language" className="rsi-input" value={language} onChange={(e) => changeLanguage(e.target.value)}>
              {ROAD_SIGN_UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </header>

        <div className="rsi-announcer" role="status" aria-live="polite">
          {announcement ? <p className="rsi-alert rsi-alert--ok">{announcement}</p> : null}
        </div>

        {gate}

        {ready ? (
          <>
            <div className={`rsi-mode ${demoClient ? 'rsi-mode--demo' : ''}`}>
              <p>{modeText}</p>
              {synthetic ? <p className="rsi-help">{t('syntheticInventory')}</p> : null}
              {demoClient ? (
                <div className="rsi-toolbar">
                  <label className="rsi-label rsi-label--inline" htmlFor="rsi-demo-actor">
                    {t('demo.actor')}
                    <select id="rsi-demo-actor" className="rsi-input" value={demoActorKey} onChange={(e) => changeDemoActor(e.target.value)}>
                      {DEMO_ACTORS.map((a) => (
                        <option key={a.key} value={a.key}>
                          {t(`demo.${a.key}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="rsi-button" onClick={leaveDemo}>
                    {t('leaveDemo')}
                  </button>
                  <p className="rsi-help">{t('demo.notice')}</p>
                </div>
              ) : null}
              {actor ? <p>{t('you.role', { role: t(`role.${actor.role}`), area: actor.jurisdiction === '*' ? t('area.all') : actor.jurisdiction })}</p> : null}
            </div>

            <nav aria-label={t('nav.label')} className="rsi-nav">
              <ul>
                {SECTIONS.map((s) => (
                  <li key={s}>
                    <a href={`#rsi-${s}`}>{t(`section.${s}`)}</a>
                  </li>
                ))}
              </ul>
            </nav>

            <section id="rsi-summary" className="rsi-section" aria-labelledby="rsi-summary-title">
              <h2 id="rsi-summary-title">{t('section.summary')}</h2>
              {summaryState.error ? (
                <div role="alert" className="rsi-alert rsi-alert--error">
                  <p>{errorMessage(t, summaryState.error)}</p>
                  <button type="button" className="rsi-button" onClick={() => onChanged()}>
                    {t('retry')}
                  </button>
                </div>
              ) : null}
              {!summary && !summaryState.error ? <p role="status">{t('loading')}</p> : null}
              {summary ? (
                <dl className="rsi-stats">
                  <div>
                    <dt>{t('summary.pending')}</dt>
                    <dd>{summary.reports.pending}</dd>
                  </div>
                  <div>
                    <dt>{t('summary.p1')}</dt>
                    <dd>{summary.reports.pendingByBand.P1}</dd>
                  </div>
                  <div>
                    <dt>{t('summary.priorityZones')}</dt>
                    <dd>{summary.reports.pendingSchoolZone + summary.reports.pendingIntersection}</dd>
                  </div>
                  <div>
                    <dt>{t('summary.openTasks')}</dt>
                    <dd>{summary.tasks.open + summary.tasks.inProgress}</dd>
                  </div>
                  <div>
                    <dt>{t('summary.pendingChanges')}</dt>
                    <dd>{summary.changes.pending}</dd>
                  </div>
                  <div>
                    <dt>{t('summary.unread')}</dt>
                    <dd>{summary.notifications.unread}</dd>
                  </div>
                </dl>
              ) : null}
            </section>

            <section id="rsi-form" className="rsi-section" aria-labelledby="rsi-form-title">
              <h2 id="rsi-form-title">{t('section.form')}</h2>
              <InspectionForm key={panelKey} {...shared} />
            </section>

            <section id="rsi-queue" className="rsi-section" aria-labelledby="rsi-queue-title">
              <h2 id="rsi-queue-title">{t('section.queue')}</h2>
              <ReviewQueue key={panelKey} {...shared} actor={actor} />
            </section>

            <section id="rsi-tasks" className="rsi-section" aria-labelledby="rsi-tasks-title">
              <h2 id="rsi-tasks-title">{t('section.tasks')}</h2>
              <TaskPanel key={panelKey} {...shared} actor={actor} onSuggestChange={onSuggestChange} />
            </section>

            <section id="rsi-changes" className="rsi-section" aria-labelledby="rsi-changes-title">
              <h2 id="rsi-changes-title">{t('section.changes')}</h2>
              <InventoryChangePanel key={panelKey} {...shared} actor={actor} draft={draft} draftKey={draftKey} />
            </section>

            <section id="rsi-notifications" className="rsi-section" aria-labelledby="rsi-notifications-title">
              <h2 id="rsi-notifications-title">{t('section.notifications')}</h2>
              <NotificationPanel key={panelKey} {...shared} />
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
