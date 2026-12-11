import { useCallback, useContext, useMemo, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { AUDIT_UI_LANGUAGES, createAuditTranslator, localeFor, pickAuditLanguage } from '../data/buildingAccessibilityAuditStrings.js';
import { DEMO_ACTORS, createDemoAuditClient, createHttpAuditClient, newClientId } from '../services/buildingAccessibilityAuditClient.js';
import AuditDetail from '../components/buildingAccessibilityAudit/AuditDetail.jsx';
import { errorText, formatDate, shortRef, useAuditData } from '../components/buildingAccessibilityAudit/auditUiHelpers.js';
import './BuildingAccessibilityAuditWorkspace.css';

const FILTERS = ['all', 'observations', 'draft', 'submitted', 'signed_off'];

function matchesFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'observations') return item.status === 'draft' && (item.summary?.unresolvedObservations || 0) > 0;
  return item.status === filter;
}

const packHint = (t, status) => (status === 'reviewed' ? t('packStatus.reviewed') : t(`pack.${status || 'synthetic'}`));

function NewAuditForm({ client, t, buildings, onCreated }) {
  const [buildingId, setBuildingId] = useState('');
  const [standardKey, setStandardKey] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const building = buildings.find((b) => b.id === buildingId) || null;
  const packs = building ? building.standards : [];

  async function start(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const r = await client.create({ auditId: newClientId('aud'), buildingId, standardKey });
    setBusy(false);
    if (r.ok) onCreated(r.audit.auditId);
    else setError(errorText(t, r));
  }

  return (
    <form className="baa-subform" onSubmit={start} noValidate>
      <div className="baa-grid">
        <label className="baa-label" htmlFor="baa-new-building">
          {t('new.building')}
          <select id="baa-new-building" className="baa-input" value={buildingId} onChange={(e) => { setBuildingId(e.target.value); setStandardKey(''); }}>
            <option value="">{t('new.choose')}</option>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
        <label className="baa-label" htmlFor="baa-new-standard">
          {t('new.standard')}
          <select id="baa-new-standard" className="baa-input" value={standardKey} disabled={!building} onChange={(e) => setStandardKey(e.target.value)} aria-describedby="baa-new-standard-hint">
            <option value="">{t('new.chooseStandard')}</option>
            {packs.map((p) => <option key={p.key} value={p.key}>{`${p.title} (${t(`packStatus.${p.status}`)})`}</option>)}
          </select>
        </label>
      </div>
      <p id="baa-new-standard-hint" className="baa-hint">
        {building && !packs.length ? t('new.noStandards') : standardKey ? packHint(t, packs.find((p) => p.key === standardKey)?.status) : t('new.packHint')}
      </p>
      {error ? <p role="alert" className="baa-alert baa-alert--error">{error}</p> : null}
      <button type="submit" className="baa-button baa-button--primary" disabled={busy || !buildingId || !standardKey}>{t('new.start')}</button>
    </form>
  );
}

function StandardsPanel({ t, data }) {
  if (!data) return null;
  return (
    <>
      {data.configuredRealPacks === 0 ? <p className="baa-alert baa-alert--warn">{t('standards.none')}</p> : null}
      {data.standards.length === 0 ? <p>{t('standards.empty')}</p> : null}
      {data.standards.map((s) => (
        <details key={s.key} className="baa-pack">
          <summary>
            {s.title} ({s.version}) <span className={`baa-badge baa-badge--pack-${s.status}`}>{t(`packStatus.${s.status}`)}</span>
          </summary>
          <p>{t(`pack.${s.status}`, { date: s.review?.reviewedOn || '', reference: s.review?.reference || '' })}</p>
          <p>{t('standards.appliesTo', { list: s.appliesTo.includes('*') ? t('area.all') : s.appliesTo.join(', ') })}</p>
          {s.sources.length ? (
            <>
              <h4>{t('standards.sources')}</h4>
              <ul>{s.sources.map((src) => <li key={src.id}><a href={src.url} rel="noreferrer noopener" target="_blank">{src.title}</a>, {src.publisher}, {src.edition}</li>)}</ul>
            </>
          ) : null}
          <h4>{t('standards.checks')}</h4>
          <ul>
            {s.checks.map((c) => (
              <li key={c.id}>
                <code>{c.id}</code> {t(`element.${c.element}`)}, {t(`impact.${c.impact}`)}
                {c.citation ? `, ${t('standards.citation', { clause: c.citation.clause })}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}

/**
 * Public-building accessibility audit workspace (#2751).
 *
 * Surveyors walk through entrances, ramps, lifts, accessible toilets and tactile paths and
 * record manual measurements, yes / no answers, "not assessed" and documented exceptions.
 * Auditors resolve observations, return audits or sign them off independently. Results,
 * remediation priorities and reports come from the core service (#2731); reports are
 * never certificates.
 *
 * Live mode calls /api/building-accessibility-audits with the Clerk session. Without
 * Clerk, or when the live service cannot be used, a demo mode runs the same workflow in
 * the browser on synthetic data. `apiClient` can be injected (tests).
 */
export default function BuildingAccessibilityAuditWorkspace({ apiClient = null }) {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickAuditLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createAuditTranslator(language), [language]);
  const locale = localeFor(language);

  const getToken = auth?.getSessionToken || null;
  const liveClient = useMemo(() => apiClient || createHttpAuditClient({ getToken }), [apiClient, getToken]);
  const clerkMissing = !apiClient && !(auth && auth.isClerkConfigured);
  const [demoActorKey, setDemoActorKey] = useState(DEMO_ACTORS[0].key);
  const [demoClient, setDemoClient] = useState(() => (clerkMissing ? createDemoAuditClient() : null));
  const client = demoClient || liveClient;

  const [accessKey, setAccessKey] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [section, setSection] = useState('audits');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const dataKey = `${demoClient ? `demo:${demoActorKey}` : 'live'}:${refresh}`;

  const checkAccess = useCallback(async () => {
    if (!liveClient.hasToken) return { ok: false, code: 'authentication_required', status: 401 };
    return liveClient.whoami();
  }, [liveClient]);
  const access = useAuditData(demoClient ? null : checkAccess, accessKey);
  const ready = Boolean(demoClient) || Boolean(access.data);

  const loadMe = useCallback(() => client.whoami(), [client]);
  const loadAudits = useCallback(() => client.audits({ limit: 100 }), [client]);
  const loadBuildings = useCallback(() => client.buildings(), [client]);
  const loadNotifications = useCallback(() => client.notifications(), [client]);
  const loadStandards = useCallback(() => client.standards(), [client]);
  const loadLog = useCallback(() => client.auditLog(), [client]);
  const me = useAuditData(ready ? loadMe : null, dataKey);
  const actor = me.data?.actor || null;
  const perms = actor?.permissions || [];
  const audits = useAuditData(ready && actor ? loadAudits : null, dataKey);
  const buildings = useAuditData(ready && actor ? loadBuildings : null, dataKey);
  const notifications = useAuditData(ready && actor ? loadNotifications : null, dataKey);
  const standards = useAuditData(ready && actor && section === 'standards' ? loadStandards : null, dataKey);
  const log = useAuditData(ready && actor && section === 'log' && perms.includes('view_audit_log') ? loadLog : null, dataKey);

  const onChanged = useCallback((message) => {
    if (typeof message === 'string' && message) setAnnouncement(message);
    setRefresh((k) => k + 1);
  }, []);

  function changeLanguage(code) {
    if (languageContext?.setLanguage) languageContext.setLanguage(code);
    else setLocalLanguage(code);
  }
  function startDemo() {
    setDemoClient(createDemoAuditClient({ actorKey: demoActorKey }));
    setSelected(null);
    setAnnouncement('');
  }
  function leaveDemo() {
    setDemoClient(null);
    setSelected(null);
    setAnnouncement('');
    setAccessKey((k) => k + 1);
  }
  function changeDemoActor(key) {
    demoClient?.setActor(key);
    setDemoActorKey(key);
    setSelected(null);
    setFilter('all');
    setAnnouncement('');
  }
  function openSection(name) {
    setSection(name);
    setSelected(null);
  }

  let gate = null;
  if (!demoClient && !ready) {
    if (access.loading) {
      gate = <p role="status">{t('loading')}</p>;
    } else {
      const status = access.error?.status === 401 ? 'signin_required' : access.error?.code === 'staff_role_required' ? 'forbidden' : 'unavailable';
      gate = (
        <div role="alert" className={`baa-alert ${status === 'unavailable' ? 'baa-alert--error' : 'baa-alert--warn'}`}>
          <p>{t(`state.${status}`)}</p>
          {status === 'unavailable' && access.error && access.error.code !== 'network_error' ? <p>{errorText(t, access.error)}</p> : null}
          <p>{t('state.demoOffer')}</p>
          <div className="baa-button-row">
            <button type="button" className="baa-button" onClick={() => setAccessKey((k) => k + 1)}>{t('retry')}</button>
            <button type="button" className="baa-button baa-button--primary" onClick={startDemo}>{t('useDemo')}</button>
          </div>
        </div>
      );
    }
  }

  const items = audits.data?.items || [];
  const counts = Object.fromEntries(FILTERS.map((f) => [f, items.filter((i) => matchesFilter(i, f)).length]));
  const shown = items.filter((i) => matchesFilter(i, filter));
  const auditorView = perms.includes('view_all');
  const sections = [
    ['audits', auditorView ? t('section.dashboard') : t('section.audits')],
    ...(perms.includes('create') ? [['new', t('section.new')]] : []),
    ['notifications', t('section.notifications', { count: (notifications.data?.items || []).length })],
    ['standards', t('section.standards')],
    ...(perms.includes('view_audit_log') ? [['log', t('section.log')]] : []),
  ];

  return (
    <div className="section baa-page" lang={language}>
      <div className="container baa-container">
        <header className="baa-header">
          <div>
            <h1 className="baa-title">{t('title')}</h1>
            <p className="baa-intro">{t('intro')}</p>
          </div>
          <label className="baa-label baa-label--inline" htmlFor="baa-language">
            {t('language')}
            <select id="baa-language" className="baa-input" value={language} onChange={(e) => changeLanguage(e.target.value)}>
              {AUDIT_UI_LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
            </select>
          </label>
        </header>
        <p className="baa-alert baa-alert--warn">{t('notCertificate')}</p>

        <div className={`baa-mode${demoClient ? ' baa-mode--demo' : ''}`}>
          <p>{demoClient ? t('mode.demo') : me.data?.storage === 'memory' ? t('mode.liveMemory') : t('mode.live')}</p>
          {demoClient ? (
            <div className="baa-grid">
              <label className="baa-label" htmlFor="baa-demo-actor">
                {t('demo.actor')}
                <select id="baa-demo-actor" className="baa-input" value={demoActorKey} onChange={(e) => changeDemoActor(e.target.value)}>
                  {DEMO_ACTORS.map((a) => <option key={a.key} value={a.key}>{t(`demo.${a.key}`)}</option>)}
                </select>
              </label>
              <p className="baa-hint">{t('demo.notice')}</p>
              {!clerkMissing ? <button type="button" className="baa-button" onClick={leaveDemo}>{t('leaveDemo')}</button> : null}
            </div>
          ) : null}
          {actor ? (
            <p>
              {t('you.role', { role: t(`role.${actor.role}`), area: actor.jurisdiction === '*' ? t('area.all') : actor.jurisdiction })}
              {actor.role === 'auditor' && !actor.hasCredential ? ` ${t('you.noCredential')}` : ''}
            </p>
          ) : null}
        </div>

        <p role="status" aria-live="polite" className="baa-live">{announcement}</p>
        {gate}
        {me.error ? <p role="alert" className="baa-alert baa-alert--error">{errorText(t, me.error)}</p> : null}

        {ready && actor ? (
          <>
            <nav className="baa-nav" aria-label={t('nav.label')}>
              <ul>
                {sections.map(([key, label]) => (
                  <li key={key}>
                    <button type="button" className="baa-tab" aria-current={section === key && !selected ? 'true' : undefined} onClick={() => openSection(key)}>{label}</button>
                  </li>
                ))}
              </ul>
            </nav>

            <section className="baa-section" aria-label={t('title')}>
              {selected ? (
                <AuditDetail
                  client={client}
                  t={t}
                  language={language}
                  locale={locale}
                  actor={actor}
                  auditId={selected}
                  refreshKey={dataKey}
                  onBack={() => setSelected(null)}
                  onChanged={onChanged}
                />
              ) : null}

              {!selected && section === 'audits' ? (
                <>
                  <h2>{auditorView ? t('section.dashboard') : t('section.audits')}</h2>
                  <ul className="baa-counts" aria-label={t('dash.label')}>
                    {FILTERS.map((f) => (
                      <li key={f}>
                        <button type="button" className="baa-count" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                          <span className="baa-count-number">{counts[f]}</span> {t(`dash.${f}`)}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {audits.loading && !audits.data ? <p role="status">{t('loading')}</p> : null}
                  {audits.error ? <p role="alert" className="baa-alert baa-alert--error">{errorText(t, audits.error)}</p> : null}
                  {audits.data && !shown.length ? <p>{t('list.empty')}</p> : null}
                  {shown.length ? (
                    <div className="baa-table-wrap" role="region" aria-label={t('list.caption')} tabIndex={0}>
                      <table className="baa-table">
                        <caption>{t('list.caption')}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{t('list.building')}</th>
                            <th scope="col">{t('list.status')}</th>
                            <th scope="col">{t('list.standard')}</th>
                            <th scope="col">{t('list.updated')}</th>
                            <th scope="col">{t('list.actions')}</th>
                            <th scope="col">{t('list.openItems')}</th>
                            <th scope="col"><span className="baa-visually-hidden">{t('list.open')}</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((a) => (
                            <tr key={a.auditId}>
                              <th scope="row">{a.buildingLabel}</th>
                              <td>
                                <span className={`baa-badge baa-badge--${a.status}`}>{t(`status.${a.status}`)}</span>
                                {a.summary?.unresolvedObservations ? <span className="baa-muted"> {t('list.unresolved', { count: a.summary.unresolvedObservations })}</span> : null}
                              </td>
                              <td>{t(`packStatus.${a.standard.status}`)}</td>
                              <td>{formatDate(a.updatedAt, locale)}</td>
                              <td>{a.summary?.actions ?? '—'}</td>
                              <td>{a.summary?.openItems ?? '—'}</td>
                              <td>
                                <button type="button" className="baa-button" onClick={() => setSelected(a.auditId)} aria-label={t('list.openAudit', { building: a.buildingLabel, status: t(`status.${a.status}`) })}>
                                  {t('list.open')}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  <h3>{t('buildings.heading')}</h3>
                  {buildings.data?.buildings?.length ? (
                    <ul className="baa-list">
                      {buildings.data.buildings.map((b) => (
                        <li key={b.id} className="baa-list-item">
                          <p><strong>{b.label}</strong></p>
                          <p>{t('buildings.count', { count: b.audits, open: b.open })}</p>
                          <p>{b.latestSignedOff ? t('buildings.latest', { date: formatDate(b.latestSignedOff.signedOffAt, locale), actions: b.latestSignedOff.summary?.actions ?? 0 }) : t('buildings.never')}</p>
                          {b.latestSignedOff ? (
                            <button type="button" className="baa-button" onClick={() => setSelected(b.latestSignedOff.auditId)}>
                              {t('buildings.openLatest', { building: b.label })}
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : <p>{t('buildings.none')}</p>}
                </>
              ) : null}

              {!selected && section === 'new' ? (
                <>
                  <h2>{t('section.new')}</h2>
                  <p className="baa-hint">{t('new.help')}</p>
                  {buildings.data ? (
                    <NewAuditForm client={client} t={t} buildings={buildings.data.buildings} onCreated={(id) => { setAnnouncement(t('new.created')); setSelected(id); setRefresh((k) => k + 1); }} />
                  ) : <p role="status">{t('loading')}</p>}
                </>
              ) : null}

              {!selected && section === 'notifications' ? (
                <>
                  <h2>{t('section.notifications', { count: (notifications.data?.items || []).length })}</h2>
                  <p className="baa-hint">{t('notifications.help')}</p>
                  {(notifications.data?.items || []).length ? (
                    <ul className="baa-list">
                      {notifications.data.items.map((n) => (
                        <li key={n.id} className="baa-list-item">
                          <p>{t(`notify.${n.type}`, { auditId: n.auditId, building: n.buildingId, decision: n.params?.decision ? t(`obs.status.${n.params.decision}`) : '', actions: n.params?.actions ?? 0 })}</p>
                          <p className="baa-muted">{formatDate(n.createdAt, locale)}</p>
                          <button type="button" className="baa-button" onClick={() => setSelected(n.auditId)}>{t('notifications.open')}</button>
                        </li>
                      ))}
                    </ul>
                  ) : <p>{t('notifications.empty')}</p>}
                </>
              ) : null}

              {!selected && section === 'standards' ? (
                <>
                  <h2>{t('section.standards')}</h2>
                  <p className="baa-hint">{t('standards.help')}</p>
                  {standards.loading && !standards.data ? <p role="status">{t('loading')}</p> : null}
                  {standards.error ? <p role="alert" className="baa-alert baa-alert--error">{errorText(t, standards.error)}</p> : null}
                  <StandardsPanel t={t} data={standards.data} />
                </>
              ) : null}

              {!selected && section === 'log' ? (
                <>
                  <h2>{t('section.log')}</h2>
                  {log.loading && !log.data ? <p role="status">{t('loading')}</p> : null}
                  {log.error ? <p role="alert" className="baa-alert baa-alert--error">{errorText(t, log.error)}</p> : null}
                  {log.data ? (
                    <>
                      <p className={`baa-alert ${log.data.verify.ok ? 'baa-alert--info' : 'baa-alert--error'}`}>
                        {log.data.verify.ok ? t('log.verified', { count: log.data.entries.length }) : t('log.broken', { seq: log.data.verify.brokenAt })}
                      </p>
                      <ol className="baa-history">
                        {[...log.data.entries].reverse().slice(0, 50).map((e) => (
                          <li key={e.seq}>{`${formatDate(e.at, locale)}: ${e.type} (${shortRef(e.actorId)}, ${e.subjectId})`}</li>
                        ))}
                      </ol>
                    </>
                  ) : null}
                </>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
