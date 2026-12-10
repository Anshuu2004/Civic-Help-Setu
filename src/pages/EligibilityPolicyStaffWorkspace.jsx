import { useCallback, useContext, useMemo, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { POLICY_UI_LANGUAGES, createPolicyTranslator, pickPolicyLanguage } from '../data/eligibilityPolicyStrings.js';
import { DEMO_ACTORS, createApiPolicyClient, createDemoPolicyClient } from '../services/eligibilityPolicyClient.js';
import StaffPolicies from '../components/eligibilityPolicy/StaffPolicies.jsx';
import StaffCases from '../components/eligibilityPolicy/StaffCases.jsx';
import StaffAudit from '../components/eligibilityPolicy/StaffAudit.jsx';
import NotificationList from '../components/eligibilityPolicy/NotificationList.jsx';
import { errorMessage, usePolicyData } from '../components/eligibilityPolicy/policyUiHelpers.js';
import './EligibilityPolicyWorkspace.css';

const STAFF_DEMO_ACTORS = DEMO_ACTORS.filter((a) => a.role !== 'citizen');

/**
 * Eligibility rules workspace for staff (#2754).
 *
 * Authors import the official rule sets as drafts, edit and send them for review.
 * Approvers (never the author of the same version) check the sources, approve,
 * publish, withdraw and roll back, and see the audit log. Officers decide citizen
 * requests and answer reviews in their area. Roles and areas come from the server
 * (Clerk public metadata); the page only hides buttons the role cannot use.
 *
 * Live mode calls /api/eligibility-policies with the Clerk session. Demo mode runs the
 * same workflow in the browser with demo users. `apiClient` can be injected (tests).
 */
export default function EligibilityPolicyStaffWorkspace({ apiClient = null }) {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickPolicyLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createPolicyTranslator(language), [language]);

  const getToken = auth?.user ? auth?.getSessionToken || null : null;
  const liveClient = useMemo(() => apiClient || createApiPolicyClient({ getToken }), [apiClient, getToken]);
  const [demoClient, setDemoClient] = useState(null);
  const [demoActorKey, setDemoActorKey] = useState('author');
  const client = demoClient || liveClient;

  const [accessKey, setAccessKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');

  const loadMe = useCallback(async () => {
    const health = demoClient ? null : await liveClient.health();
    if (!demoClient && !liveClient.hasToken) return { status: 'signin_required', health };
    try {
      const me = await client.me();
      return { status: me.staff ? 'ready' : 'forbidden', me, health };
    } catch (err) {
      if (err?.status === 401) return { status: 'signin_required', health };
      if (err?.status === 403) return { status: 'forbidden', health };
      throw err;
    }
  }, [client, demoClient, liveClient]);
  const access = usePolicyData(loadMe, `${accessKey}:${refreshKey}`);
  const me = access.data?.me || null;
  const ready = access.data?.status === 'ready';

  const onChanged = useCallback((message) => {
    if (typeof message === 'string' && message) setAnnouncement(message);
    setRefreshKey((k) => k + 1);
  }, []);

  function changeLanguage(code) {
    if (languageContext?.setLanguage) languageContext.setLanguage(code);
    else setLocalLanguage(code);
  }

  function startDemo() {
    setDemoClient(createDemoPolicyClient({ actorKey: demoActorKey, seedCases: true }));
    setAnnouncement('');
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

  const health = access.data?.health;
  const modeText = demoClient ? t('mode.demo') : health?.storage?.persistent ? t('mode.live') : t('mode.liveMemory');
  const panelKey = demoClient ? `demo:${demoActorKey}` : 'live';
  const shared = { client, t, language, refreshKey, onChanged };

  let gate = null;
  if (!ready) {
    if (access.loading && !access.data) {
      gate = <p role="status">{t('loading')}</p>;
    } else {
      const status = access.error ? 'unavailable' : access.data?.status || 'unavailable';
      gate = (
        <div role="alert" className={`epw-alert ${status === 'unavailable' ? 'epw-alert--error' : 'epw-alert--warn'}`}>
          <p>{t(`state.${status}`)}</p>
          {access.error && access.error.code !== 'network_unavailable' ? <p>{errorMessage(t, access.error)}</p> : null}
          {!demoClient ? (
            <>
              <p>{t('state.demoOffer')}</p>
              <div className="epw-button-row">
                <button type="button" className="epw-button" onClick={() => setAccessKey((k) => k + 1)}>
                  {t('retry')}
                </button>
                <button type="button" className="epw-button epw-button--primary" onClick={startDemo}>
                  {t('useDemo')}
                </button>
              </div>
            </>
          ) : null}
        </div>
      );
    }
  }

  const sections = ['policies', ...(me?.role === 'officer' ? ['staffCases'] : []), ...(me?.role === 'approver' ? ['audit'] : []), 'notifications'];

  return (
    <div className="section epw-page" lang={language}>
      <div className="container epw-container">
        <header className="epw-header">
          <div>
            <h1 className="epw-title">{t('staff.title')}</h1>
            <p className="epw-intro">{t('staff.intro')}</p>
          </div>
          <label className="epw-label epw-label--inline" htmlFor="epw-staff-language">
            {t('language')}
            <select id="epw-staff-language" className="epw-input" value={language} onChange={(e) => changeLanguage(e.target.value)}>
              {POLICY_UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </header>

        <div className="epw-announcer" role="status" aria-live="polite">
          {announcement ? <p className="epw-alert epw-alert--ok">{announcement}</p> : null}
        </div>

        {demoClient || ready ? (
          <div className={`epw-mode${demoClient ? ' epw-mode--demo' : ''}`}>
            <p>{modeText}</p>
            {demoClient ? (
              <div className="epw-toolbar">
                <label className="epw-label epw-label--inline" htmlFor="epw-demo-actor">
                  {t('demo.actor')}
                  <select id="epw-demo-actor" className="epw-input" value={demoActorKey} onChange={(e) => changeDemoActor(e.target.value)}>
                    {STAFF_DEMO_ACTORS.map((a) => (
                      <option key={a.key} value={a.key}>
                        {t(`demo.${a.key}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="epw-button" onClick={leaveDemo}>
                  {t('leaveDemo')}
                </button>
                <p className="epw-help">{t('demo.notice')}</p>
              </div>
            ) : null}
            {me ? <p>{t('you.role', { role: t(`role.${me.role}`), area: me.scope === '*' ? t('area.all') : me.scope || '-' })}</p> : null}
          </div>
        ) : null}

        {gate}

        {ready ? (
          <>
            <nav aria-label={t('nav.label')} className="epw-nav">
              <ul>
                {sections.map((s) => (
                  <li key={s}>
                    <a href={`#epw-${s}`}>{s === 'notifications' ? t('notifications.title') : t(`section.${s}`)}</a>
                  </li>
                ))}
              </ul>
            </nav>

            <section id="epw-policies" className="epw-section" aria-labelledby="epw-policies-title">
              <h2 id="epw-policies-title">{t('section.policies')}</h2>
              <StaffPolicies key={panelKey} {...shared} me={me} headingId="epw-policies-title" />
            </section>

            {me?.role === 'officer' ? (
              <section id="epw-staffCases" className="epw-section" aria-labelledby="epw-staffCases-title">
                <h2 id="epw-staffCases-title">{t('section.staffCases')}</h2>
                <StaffCases key={panelKey} {...shared} headingId="epw-staffCases-title" />
              </section>
            ) : null}

            {me?.role === 'approver' ? (
              <section id="epw-audit" className="epw-section" aria-labelledby="epw-audit-section-title">
                <h2 id="epw-audit-section-title">{t('section.audit')}</h2>
                <StaffAudit key={panelKey} {...shared} />
              </section>
            ) : null}

            <section id="epw-notifications" className="epw-section" aria-labelledby="epw-notifications-title">
              <h2 id="epw-notifications-title">{t('notifications.title')}</h2>
              <NotificationList key={panelKey} {...shared} headingId="epw-notifications-title" />
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
