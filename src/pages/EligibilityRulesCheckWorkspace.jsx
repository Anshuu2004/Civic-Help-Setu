import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { POLICY_UI_LANGUAGES, createPolicyTranslator, pickPolicyLanguage } from '../data/eligibilityPolicyStrings.js';
import { INDIAN_STATES_AND_UTS } from '../data/jurisdictions.js';
import { DEFAULT_SELF_PROFILE, getActiveApplicantProfile, normalizeApplicantProfile } from '../services/applicantProfileService';
import { createApiPolicyClient, createDemoPolicyClient } from '../services/eligibilityPolicyClient.js';
import { localisePolicy } from '../services/eligibilityPolicyWorkflowService.js';
import PolicyQuestionForm from '../components/eligibilityPolicy/PolicyQuestionForm.jsx';
import ResultPanel from '../components/eligibilityPolicy/ResultPanel.jsx';
import CitizenCases from '../components/eligibilityPolicy/CitizenCases.jsx';
import NotificationList from '../components/eligibilityPolicy/NotificationList.jsx';
import { answersFromValues, detailList, errorMessage, formatDate, newRequestId, normaliseResult, policyTitle, usePolicyData, valuesFromAnswers } from '../components/eligibilityPolicy/policyUiHelpers.js';
import './EligibilityPolicyWorkspace.css';

/** Age and State from the active applicant profile, only when the person saved one (not the built-in example). */
function readProfileHints() {
  try {
    const profile = normalizeApplicantProfile(getActiveApplicantProfile());
    if (!profile || (profile.id === DEFAULT_SELF_PROFILE.id && profile.updatedAt === DEFAULT_SELF_PROFILE.updatedAt)) return {};
    return {
      age: typeof profile.age === 'number' ? profile.age : null,
      state: INDIAN_STATES_AND_UTS.includes(profile.state) ? profile.state : null,
    };
  } catch {
    return {};
  }
}

/**
 * Check scheme conditions (#2754).
 *
 * A resident picks a published rule set, answers the questions it generates and sees
 * which conditions are met, what is missing, which documents to keep ready, the
 * official source of every condition and how to disagree. A quick check stores
 * nothing. A signed-in resident can ask an officer to decide, correct the answers,
 * ask for a review of the decision and delete the request.
 *
 * Live mode calls /api/eligibility-policies. Demo mode runs the same workflow in the
 * browser. `apiClient` can be injected (tests).
 */
export default function EligibilityRulesCheckWorkspace({ apiClient = null }) {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickPolicyLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createPolicyTranslator(language), [language]);

  const getToken = auth?.user ? auth?.getSessionToken || null : null;
  const liveClient = useMemo(() => apiClient || createApiPolicyClient({ getToken }), [apiClient, getToken]);
  const [demoClient, setDemoClient] = useState(null);
  const client = demoClient || liveClient;
  const signedIn = Boolean(demoClient) || Boolean(client.hasToken);

  const [refreshKey, setRefreshKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [service, setService] = useState('');
  const [values, setValues] = useState({});
  const [evidence, setEvidence] = useState([]);
  const [region, setRegion] = useState('');
  const [note, setNote] = useState('');
  const [correcting, setCorrecting] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [profile] = useState(readProfileHints);
  const requestIdRef = useRef(newRequestId());
  const resultHeadingRef = useRef(null);
  const checkSectionRef = useRef(null);

  const loadList = useCallback(() => client.listPublished(), [client]);
  const list = usePolicyData(loadList, refreshKey);
  const policies = useMemo(() => list.data?.policies || [], [list.data]);
  const loadPolicy = useCallback(() => client.getPolicy(service), [client, service]);
  const policyState = usePolicyData(service ? loadPolicy : null, 0);
  const policy = policyState.data && policyState.data.service === service ? policyState.data : null;
  const local = useMemo(() => (policy ? localisePolicy(policy.ruleSet, policy.provenance, language) : null), [policy, language]);
  const serviceName = useCallback((s) => policyTitle(policies.find((p) => p.service === s), language) || s, [policies, language]);

  const onChanged = useCallback((message) => {
    if (typeof message === 'string' && message) setAnnouncement(message);
    setRefreshKey((k) => k + 1);
  }, []);

  function changeLanguage(code) {
    if (languageContext?.setLanguage) languageContext.setLanguage(code);
    else setLocalLanguage(code);
  }

  function resetForm(nextService) {
    setService(nextService);
    setValues({});
    setEvidence([]);
    setNote('');
    setResult(null);
    setError(null);
    setCorrecting(null);
    requestIdRef.current = newRequestId();
  }

  function startDemo() {
    setDemoClient(createDemoPolicyClient({ actorKey: 'citizen' }));
    resetForm('');
    setAnnouncement('');
  }

  function leaveDemo() {
    setDemoClient(null);
    resetForm('');
    setAnnouncement('');
  }

  const onValue = useCallback((field, value) => {
    setValues((v) => ({ ...v, [field]: value }));
    requestIdRef.current = newRequestId();
  }, []);

  // Move focus to the result (or back to the form for a correction) after it renders.
  const [focusTarget, setFocusTarget] = useState(null);
  useEffect(() => {
    if (!focusTarget) return;
    const node = focusTarget.where === 'result' ? resultHeadingRef.current : checkSectionRef.current;
    if (node) node.focus();
  }, [focusTarget]);
  const focusResult = () => setFocusTarget((prev) => ({ where: 'result', n: (prev?.n || 0) + 1 }));

  async function runCheck(e) {
    e.preventDefault();
    if (!policy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.check({ service, answers: answersFromValues(policy.provenance.questions, values), evidence, state: region || undefined, language });
      setResult(normaliseResult({ check: res }));
      focusResult();
    } catch (err) {
      setResult(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function askOfficer() {
    if (!policy) return;
    setBusy(true);
    setError(null);
    try {
      const answers = answersFromValues(policy.provenance.questions, values);
      if (correcting) {
        const c = await client.correctCase(correcting.caseId, { answers, evidence, note: note || undefined, language });
        setResult(normaliseResult({ caseLatest: c.latest, caseTree: c.tree }));
        setCorrecting(null);
        setNote('');
        onChanged(t('msg.corrected'));
      } else {
        const res = await client.createCase({ service, state: region, answers, evidence, language, requestId: requestIdRef.current });
        setResult(normaliseResult({ caseLatest: res.case.latest, caseTree: res.case.tree }));
        onChanged(res.duplicate ? t('msg.duplicate') : t('msg.created', { state: region }));
      }
      focusResult();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const onCorrect = useCallback(
    async (c) => {
      setError(null);
      try {
        // The correction is checked against the rules in effect today, so load those.
        const current = await client.getPolicy(c.service);
        setService(c.service);
        setRegion(c.state);
        setCorrecting({ caseId: c.caseId });
        setResult(null);
        setNote('');
        setValues(valuesFromAnswers(current.provenance.questions, c.latest?.answers || {}));
        setEvidence(c.latest?.evidence || []);
        setFocusTarget((prev) => ({ where: 'form', n: (prev?.n || 0) + 1 }));
      } catch (err) {
        setError(err);
      }
    },
    [client],
  );

  const health = usePolicyData(demoClient ? null : liveClient.health, 0);
  const persistent = health.data?.storage?.persistent;
  const modeText = demoClient ? t('mode.demo') : persistent ? t('mode.live') : t('mode.liveMemory');
  const unavailable = !demoClient && list.error;
  const empty = list.data && !policies.length;
  const invalidFields = (detailList(error).map((d) => d.field).filter(Boolean));
  const selected = policies.find((p) => p.service === service);

  return (
    <div className="section epw-page" lang={language}>
      <div className="container epw-container">
        <header className="epw-header">
          <div>
            <h1 className="epw-title">{t('title')}</h1>
            <p className="epw-intro">{t('intro')}</p>
          </div>
          <label className="epw-label epw-label--inline" htmlFor="epw-language">
            {t('language')}
            <select id="epw-language" className="epw-input" value={language} onChange={(e) => changeLanguage(e.target.value)}>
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

        <div className={`epw-mode${demoClient ? ' epw-mode--demo' : ''}`}>
          <p>{modeText}</p>
          {demoClient ? (
            <button type="button" className="epw-button" onClick={leaveDemo}>
              {t('leaveDemo')}
            </button>
          ) : null}
        </div>

        {list.loading && !list.data ? <p role="status">{t('loading')}</p> : null}
        {unavailable || (empty && !demoClient) ? (
          <div role="alert" className={`epw-alert ${unavailable ? 'epw-alert--error' : 'epw-alert--warn'}`}>
            <p>{unavailable ? t('state.unavailable') : t('state.noPolicies')}</p>
            {unavailable && list.error.code !== 'network_unavailable' ? <p>{errorMessage(t, list.error)}</p> : null}
            <p>{t('state.demoOffer')}</p>
            <div className="epw-button-row">
              <button type="button" className="epw-button" onClick={() => setRefreshKey((k) => k + 1)}>
                {t('retry')}
              </button>
              <button type="button" className="epw-button epw-button--primary" onClick={startDemo}>
                {t('useDemo')}
              </button>
            </div>
          </div>
        ) : null}

        {policies.length ? (
          <>
            <nav aria-label={t('nav.label')} className="epw-nav">
              <ul>
                <li>
                  <a href="#epw-check">{t('section.check')}</a>
                </li>
                <li>
                  <a href="#epw-cases">{t('section.cases')}</a>
                </li>
                <li>
                  <a href="#epw-notifications">{t('section.notifications')}</a>
                </li>
              </ul>
            </nav>

            <section id="epw-check" className="epw-section" aria-labelledby="epw-check-title" tabIndex={-1} ref={checkSectionRef}>
              <h2 id="epw-check-title">{t('section.check')}</h2>
              <label className="epw-label" htmlFor="epw-service">
                {t('policies.label')}
              </label>
              <select id="epw-service" className="epw-input" value={service} onChange={(e) => resetForm(e.target.value)}>
                <option value="">{t('policies.choose')}</option>
                {policies.map((p) => (
                  <option key={p.service} value={p.service}>
                    {policyTitle(p, language)}
                  </option>
                ))}
              </select>

              {selected ? (
                <div className="epw-policy-summary">
                  <p>{t('policy.area', { area: selected.jurisdiction?.level === 'national' ? t('area.all') : selected.jurisdictionLabel })}</p>
                  <p>
                    {t('policy.version', { version: selected.version, from: formatDate(selected.effectiveFrom, language) })}{' '}
                    {selected.effectiveTo ? t('policy.until', { to: formatDate(selected.effectiveTo, language) }) : null}
                  </p>
                  {policy?.provenance?.administeringBody ? <p>{t('policy.runBy', { body: policy.provenance.administeringBody })}</p> : null}
                  <p className={selected.verificationStatus === 'verified' ? 'epw-badge epw-badge--ok' : 'epw-badge epw-badge--warn'}>
                    {selected.verificationStatus === 'verified' ? t('policy.verified', { date: formatDate(policy?.provenance?.verifiedOn || selected.lastVerifiedOn, language) }) : t('policy.needsVerification')}
                  </p>
                  {selected.lastVerifiedOn ? <p className="epw-help">{t('policy.lastRead', { date: formatDate(selected.lastVerifiedOn, language) })}</p> : null}
                  {policy?.provenance?.linkedRecords?.length ? (
                    <p className="epw-help">{t('policy.linked', { list: policy.provenance.linkedRecords.map((r) => `${r.dataset} ${r.recordId}`).join(', ') })}</p>
                  ) : null}
                  {local?.fallback?.length ? <p className="epw-help">{t('policy.fallback')}</p> : null}
                </div>
              ) : null}

              {policyState.error ? (
                <p role="alert" className="epw-alert epw-alert--error">
                  {errorMessage(t, policyState.error)}
                </p>
              ) : null}
              {service && policyState.loading && !policy ? <p role="status">{t('loading')}</p> : null}

              {policy && local ? (
                <form className="epw-form" onSubmit={runCheck} aria-labelledby="epw-form-title" noValidate>
                  <h3 id="epw-form-title">{t('form.title')}</h3>
                  {correcting ? <p className="epw-alert epw-alert--warn">{t('form.correcting')}</p> : null}
                  <p className="epw-help">{t('form.help')}</p>

                  <div className="epw-field">
                    <label className="epw-label" htmlFor="epw-state">
                      {t('form.state')}
                    </label>
                    <select id="epw-state" className="epw-input" value={region} disabled={Boolean(correcting)} aria-describedby="epw-state-help" onChange={(e) => setRegion(e.target.value)}>
                      <option value="">{t('form.stateNone')}</option>
                      {INDIAN_STATES_AND_UTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <p id="epw-state-help" className="epw-help">
                      {t('form.stateHelp')}
                    </p>
                    {profile.state && !region && !correcting ? (
                      <button type="button" className="epw-button epw-button--link" onClick={() => setRegion(profile.state)}>
                        {t('form.profileState', { state: profile.state })}
                      </button>
                    ) : null}
                  </div>

                  {profile.age !== null && profile.age !== undefined && policy.requiredFields.includes('age') && (values.age === undefined || values.age === '') ? (
                    <button type="button" className="epw-button epw-button--link" onClick={() => onValue('age', String(profile.age))}>
                      {t('form.profileAge', { age: profile.age })}
                    </button>
                  ) : null}

                  <PolicyQuestionForm
                    idPrefix="epw-q"
                    policy={policy}
                    local={local}
                    values={values}
                    onChange={onValue}
                    evidence={evidence}
                    onEvidenceChange={(next) => {
                      setEvidence(next);
                      requestIdRef.current = newRequestId();
                    }}
                    invalidFields={invalidFields}
                    t={t}
                  />

                  {correcting ? (
                    <div className="epw-field">
                      <label className="epw-label" htmlFor="epw-note">
                        {t('form.note')}
                      </label>
                      <textarea id="epw-note" className="epw-input" rows={2} maxLength={500} value={note} aria-describedby="epw-note-help" onChange={(e) => setNote(e.target.value)} />
                      <p id="epw-note-help" className="epw-help">
                        {t('form.noteHelp')}
                      </p>
                    </div>
                  ) : null}

                  {error ? (
                    <div role="alert" className="epw-alert epw-alert--error">
                      <p>{errorMessage(t, error)}</p>
                    </div>
                  ) : null}

                  <div className="epw-button-row">
                    {!correcting ? (
                      <button type="submit" className="epw-button epw-button--primary" disabled={busy}>
                        {t('form.check')}
                      </button>
                    ) : null}
                    {signedIn ? (
                      <button type="button" className="epw-button" disabled={busy || !region} onClick={askOfficer} aria-describedby="epw-ask-help">
                        {correcting ? t('form.sendCorrection') : t('form.ask')}
                      </button>
                    ) : null}
                    {correcting ? (
                      <button type="button" className="epw-button" onClick={() => resetForm(service)}>
                        {t('cancel')}
                      </button>
                    ) : null}
                  </div>
                  {!correcting ? <p className="epw-help">{t('form.checkHelp')}</p> : null}
                  <p id="epw-ask-help" className="epw-help">
                    {signedIn ? t('form.askHelp') : t('form.signInToAsk')}
                  </p>
                </form>
              ) : null}

              <div aria-live="polite">
                {result && policy ? <ResultPanel result={result} policy={policy} language={language} t={t} headingRef={resultHeadingRef} /> : null}
              </div>
            </section>

            <section id="epw-cases" className="epw-section" aria-labelledby="epw-cases-title">
              <h2 id="epw-cases-title">{t('cases.title')}</h2>
              {signedIn ? (
                <CitizenCases key={demoClient ? 'demo' : 'live'} client={client} t={t} language={language} refreshKey={refreshKey} onChanged={onChanged} onCorrect={onCorrect} serviceName={serviceName} headingId="epw-cases-title" />
              ) : (
                <p>
                  {t('cases.signin')} <Link to="/login">{t('state.signin_required')}</Link>
                </p>
              )}
            </section>

            <section id="epw-notifications" className="epw-section" aria-labelledby="epw-notifications-title">
              <h2 id="epw-notifications-title">{t('notifications.title')}</h2>
              {signedIn ? (
                <NotificationList key={demoClient ? 'demo' : 'live'} client={client} t={t} language={language} refreshKey={refreshKey} onChanged={onChanged} serviceName={serviceName} headingId="epw-notifications-title" />
              ) : (
                <p>{t('cases.signin')}</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
