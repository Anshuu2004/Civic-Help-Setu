/**
 * Government-form OCR review workspace (#2755).
 *
 * Builds on the merged review core (src/services/formOcrCorrectionService.js, PR #2888):
 *   - Review: an applicant (or a help-desk assistant with the applicant present) reviews the
 *     values an OCR engine read from a filled form, field by field, with confidence bands,
 *     format checks and correction controls, or types the form when there is no OCR result.
 *     No image, scan or document is uploaded: OCR results arrive as structured text.
 *   - The corrected form is sent to /api/form-ocr-review, re-checked by the core on the
 *     server, stored encrypted for a limited time, and handed to the matching existing
 *     service (certificate readiness checker, record correction case builder).
 *   - My submissions, staff queue, audit and analytics, and receipt look-up for assisted
 *     submissions.
 * Roles come from the server (Clerk public metadata). When sign-in is not configured the page
 * runs a demo with synthetic data in this tab only. No browser storage is used by this page.
 * Routes: /form-ocr-review, /government-form-review (`?form=<form id>` preselects a form).
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { getGovernmentForm } from '../data/formOcrGovernmentForms.js';
import { FORM_REVIEW_UI_LANGUAGES, createFormReviewTranslator, pickFormReviewLanguage } from '../data/formOcrReviewStrings.js';
import { DEMO_ACTORS, createDemoFormReviewClient, createHttpFormReviewClient } from '../services/formOcrReviewClient.js';
import ReviewPanel from '../components/formOcrReview/ReviewPanel.jsx';
import MySubmissionsPanel from '../components/formOcrReview/MySubmissionsPanel.jsx';
import StaffQueuePanel from '../components/formOcrReview/StaffQueuePanel.jsx';
import AuditPanel from '../components/formOcrReview/AuditPanel.jsx';
import ReceiptPanel from '../components/formOcrReview/ReceiptPanel.jsx';
import { areaLabel, errorMessage, roleName } from '../components/formOcrReview/formReviewUi.js';
import './FormOcrReviewWorkspace.css';

const SIGN_IN_CODES = new Set(['authentication_required', 'invalid_token']);

function formFromLocation() {
  if (typeof window === 'undefined') return null;
  try {
    const id = new URLSearchParams(window.location.search).get('form');
    return getGovernmentForm(id) ? id : null;
  } catch {
    return null;
  }
}

export default function FormOcrReviewWorkspace() {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickFormReviewLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createFormReviewTranslator(language), [language]);

  const liveAvailable = Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  // Clerk's getToken reads the current session each time it is called, so it is captured once.
  const [liveClient] = useState(() => (liveAvailable ? createHttpFormReviewClient({ getToken: auth.getSessionToken }) : null));
  const [demoClient, setDemoClient] = useState(() => (liveAvailable ? null : createDemoFormReviewClient()));
  const [demoChosen, setDemoChosen] = useState(!liveAvailable);
  const client = demoChosen && demoClient ? demoClient : liveClient;
  const demo = client && client.mode === 'demo';

  const [actorKey, setActorKey] = useState(DEMO_ACTORS[0].key);
  const [boot, setBoot] = useState({ status: 'loading' });
  const [bootKey, setBootKey] = useState(0);
  const [tab, setTab] = useState('review');
  const [refreshKey, setRefreshKey] = useState(0);
  const [prefill, setPrefill] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [initialFormId] = useState(formFromLocation);

  useEffect(() => {
    if (!client) return undefined;
    let cancelled = false;
    (async () => {
      const config = await client.config();
      if (cancelled) return;
      if (!config.ok) {
        setBoot({ status: 'unavailable', error: config });
        return;
      }
      const me = await client.whoami();
      if (cancelled) return;
      setBoot({ status: 'ready', config, me: me.ok ? me : null, meError: me.ok ? null : me });
    })();
    return () => {
      cancelled = true;
    };
  }, [client, actorKey, bootKey]);

  const announce = useCallback((text) => {
    // Clearing first makes a repeated message be read again.
    setAnnouncement('');
    setTimeout(() => setAnnouncement(text), 30);
  }, []);

  const chooseLanguage = (code) => {
    const next = pickFormReviewLanguage(code);
    if (languageContext && typeof languageContext.setLanguage === 'function') languageContext.setLanguage(next);
    setLocalLanguage(next);
  };

  const chooseActor = (key) => {
    if (!demoClient) return;
    // The current view stays until the new user's details arrive, so a review in progress is kept.
    setActorKey(demoClient.setActor(key));
    setPrefill(null);
  };

  const useDemo = () => {
    setDemoClient((current) => current || createDemoFormReviewClient());
    setDemoChosen(true);
    setBoot({ status: 'loading' });
    setPrefill(null);
  };

  const leaveDemo = () => {
    setDemoChosen(false);
    setBoot({ status: 'loading' });
    setPrefill(null);
  };

  const retry = () => {
    setBoot({ status: 'loading' });
    setBootKey((n) => n + 1);
  };

  const me = boot.status === 'ready' ? boot.me : null;
  const permissions = me ? me.permissions : [];
  const signInNeeded = boot.status === 'ready' && !me && boot.meError && SIGN_IN_CODES.has(boot.meError.code);
  const tabs = [
    { id: 'review', show: true },
    { id: 'mine', show: permissions.includes('list_own') },
    { id: 'queue', show: permissions.includes('list_queue') },
    { id: 'audit', show: permissions.includes('audit_log') || permissions.includes('analytics') },
    { id: 'receipt', show: true },
  ].filter((x) => x.show).map((x) => x.id);
  const activeTab = tabs.includes(tab) ? tab : 'review';

  const selectTab = (id) => {
    setTab(id);
  };

  const onTabKeyDown = (event) => {
    const index = tabs.indexOf(activeTab);
    let next = null;
    if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
    else if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    setTab(next);
    const el = document.getElementById(`fr-tab-${next}`);
    if (el) el.focus();
  };

  const startCorrection = ({ submission, ocr }) => {
    setPrefill({ submission, ocr, nonce: Date.now() });
    setTab('review');
  };

  const onSubmitted = () => setRefreshKey((n) => n + 1);

  let modeText = '';
  if (demo) modeText = t('mode.demo');
  else if (boot.status === 'ready' && boot.config.storage && boot.config.storage.mode === 'memory') modeText = t('mode.liveMemory');
  else if (boot.status === 'ready') modeText = t('mode.live', { days: boot.config.retentionDays });

  const actor = me ? me.actor : null;
  const panelProps = { t, language, client, announce };

  return (
    <div className="fr-page" lang={language}>
      <header className="fr-header">
        <h1 id="fr-title">{t('title')}</h1>
        <p className="fr-intro">{t('intro')}</p>
        <div className="fr-toolbar">
          <div className="fr-control fr-inline">
            <label htmlFor="fr-language">{t('language')}</label>
            <select id="fr-language" value={language} onChange={(e) => chooseLanguage(e.target.value)}>
              {FORM_REVIEW_UI_LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
            </select>
          </div>
          {demo ? (
            <div className="fr-control fr-inline">
              <label htmlFor="fr-demo-actor">{t('demo.actor')}</label>
              <select id="fr-demo-actor" value={actorKey} onChange={(e) => chooseActor(e.target.value)} aria-describedby="fr-demo-notice">
                {DEMO_ACTORS.map((a) => <option key={a.key} value={a.key}>{t(`demo.${a.key}`)}</option>)}
              </select>
            </div>
          ) : null}
          {demo && liveAvailable ? <button type="button" onClick={leaveDemo}>{t('leaveDemo')}</button> : null}
        </div>
        {modeText ? <p className={demo ? 'fr-note fr-note-warn' : 'fr-note'}>{modeText}</p> : null}
        {demo ? <p id="fr-demo-notice" className="fr-help">{t('demo.notice')}</p> : null}
        {boot.status === 'ready' && boot.config.storage && boot.config.storage.available === false ? <p className="fr-error" role="alert">{t('error.storage_unavailable')}</p> : null}
        {actor ? (
          <p className="fr-help">
            {t('you.role', { role: roleName(t, actor.role), area: actor.jurisdiction ? t('you.area', { area: areaLabel(t, actor.jurisdiction, language) }) : '' })}
          </p>
        ) : null}
      </header>

      <div className="fr-sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>

      {boot.status === 'loading' ? <p>{t('loading')}</p> : null}
      {boot.status === 'unavailable' ? (
        <div className="fr-error" role="alert">
          <p>{t('state.unavailable')} {errorMessage(t, boot.error)}</p>
          <div className="fr-actions">
            <button type="button" onClick={retry}>{t('retry')}</button>
            <button type="button" onClick={useDemo}>{t('useDemo')}</button>
          </div>
        </div>
      ) : null}
      {boot.status === 'ready' && !me ? (
        <div className="fr-note fr-note-warn" role="status">
          <p>{signInNeeded ? t('state.signin_required') : errorMessage(t, boot.meError)}</p>
          {!demo ? (
            <div className="fr-actions">
              <button type="button" onClick={useDemo}>{t('useDemo')}</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {boot.status === 'ready' ? (
        <>
          <div className="fr-tabs" role="tablist" aria-label={t('tabs.label')} onKeyDown={onTabKeyDown}>
            {tabs.map((id) => (
              <button
                key={id}
                id={`fr-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`fr-panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                className={activeTab === id ? 'fr-tab fr-tab-active' : 'fr-tab'}
                onClick={() => selectTab(id)}
              >
                {t(`tab.${id}`)}
              </button>
            ))}
          </div>
          <div id="fr-panel-review" role="tabpanel" aria-labelledby="fr-tab-review" hidden={activeTab !== 'review'}>
            <ReviewPanel
              key={`${client.mode}:${prefill ? prefill.nonce : 'new'}`}
              {...panelProps}
              permissions={permissions}
              initialFormId={initialFormId}
              prefill={prefill}
              onSubmitted={onSubmitted}
              onPrefillDone={() => setPrefill(null)}
            />
          </div>
          {tabs.includes('mine') ? (
            <div id="fr-panel-mine" role="tabpanel" aria-labelledby="fr-tab-mine" hidden={activeTab !== 'mine'}>
              <MySubmissionsPanel {...panelProps} active={activeTab === 'mine'} refreshKey={`${actorKey}:${refreshKey}`} onCorrect={startCorrection} />
            </div>
          ) : null}
          {tabs.includes('queue') ? (
            <div id="fr-panel-queue" role="tabpanel" aria-labelledby="fr-tab-queue" hidden={activeTab !== 'queue'}>
              <StaffQueuePanel {...panelProps} permissions={permissions} jurisdiction={actor ? actor.jurisdiction : ''} active={activeTab === 'queue'} refreshKey={`${actorKey}:${refreshKey}`} />
            </div>
          ) : null}
          {tabs.includes('audit') ? (
            <div id="fr-panel-audit" role="tabpanel" aria-labelledby="fr-tab-audit" hidden={activeTab !== 'audit'}>
              <AuditPanel {...panelProps} permissions={permissions} active={activeTab === 'audit'} refreshKey={`${actorKey}:${refreshKey}`} />
            </div>
          ) : null}
          <div id="fr-panel-receipt" role="tabpanel" aria-labelledby="fr-tab-receipt" hidden={activeTab !== 'receipt'}>
            <ReceiptPanel {...panelProps} />
          </div>
        </>
      ) : null}
    </div>
  );
}
