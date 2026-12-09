/**
 * Tree health reporting (#2747): citizens report a damaged tree, a fallen or hanging branch, or a
 * tree that looks unhealthy; anyone can see open reports; a reporter follows their own reports;
 * municipal tree staff review, confirm, correct or dismiss them and record the field inspection.
 *
 * Builds on the merged core in src/services/treeHealthReportingService.js (#2727, PR #2913) through
 * /api/tree-health-reports. Priority comes from the core's rule table; no tree is ever removed
 * because of a report. English and Hindi text, other app languages fall back to English.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CloudLightning, Info, Trees } from 'lucide-react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import { listJurisdictions } from '../services/treeHealthReportWorkflow.js';
import { errorMessageKey, treeHealthRequest } from '../services/treeHealthReportsApi.js';
import { TREE_REPORT_LOCALES_WITH_TEXT, treeReportDateLocale, treeReportTranslator } from '../data/treeHealthReportingMessages.js';
import TreeHealthReportForm from '../components/trees/TreeHealthReportForm.jsx';
import TreeHealthArboristPanel from '../components/trees/TreeHealthArboristPanel.jsx';
import { TreeReportCaseCard, TreeReportListState } from '../components/trees/TreeHealthReportParts.jsx';

const JURISDICTIONS = listJurisdictions();
const TIERS = ['urgent', 'priority', 'routine'];

const panelStyle = {
  padding: '1rem 1.1rem',
  border: '1px solid var(--border-main)',
  borderRadius: '0.85rem',
  background: 'var(--surface-raised, var(--glass-bg))',
};
const labelStyle = { display: 'grid', gap: '0.3rem', fontWeight: 600 };
const listStyle = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 19rem), 1fr))' };

function formatWith(locale) {
  return (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '';
    try {
      return d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return d.toISOString();
    }
  };
}

function noticeText(t, notice) {
  const params = notice.params ? { ...notice.params } : undefined;
  if (params?.action) params.action = t(`action.${params.action}`);
  return t(`notice.${notice.type}`, params);
}

function WeatherAlerts({ t, alerts, formatDate, compact = false }) {
  if (!alerts?.length) return compact ? null : <p style={{ margin: 0 }}>{t('list.noAlerts')}</p>;
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.4rem' }}>
      {alerts.map((a) => (
        <li key={a.id} style={{ ...panelStyle, padding: '0.6rem 0.8rem', borderColor: 'rgba(245, 158, 11, 0.55)', display: 'flex', gap: '0.45rem' }}>
          <CloudLightning size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            {t('form.weatherWarning', { type: t(`weather.${a.type}`), severity: t(`severity.${a.severity}`), until: formatDate(a.endsAt) })}
            {a.wards?.length ? ` ${a.wards.map((w) => t('list.ward', { ward: w })).join(', ')}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Tabs({ t, tabs, active, onChange }) {
  const refs = useRef({});
  const onKeyDown = (event) => {
    const i = tabs.indexOf(active);
    let next = null;
    if (event.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
    else if (event.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={t('tabs.label')} onKeyDown={onKeyDown} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
      {tabs.map((key) => (
        <button
          key={key}
          ref={(el) => { refs.current[key] = el; }}
          type="button"
          role="tab"
          id={`tree-tab-${key}`}
          aria-selected={active === key}
          aria-controls={`tree-panel-${key}`}
          tabIndex={active === key ? 0 : -1}
          className={active === key ? 'btn btn-primary' : 'btn btn-secondary'}
          onClick={() => onChange(key)}
          style={{ minHeight: '44px' }}
        >
          {t(`tab.${key}`)}
        </button>
      ))}
    </div>
  );
}

export default function TreeHealthReportingWorkspace() {
  const auth = useOptionalAuth();
  const user = auth?.user || null;
  const getToken = auth?.getSessionToken || null;
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = languageContext?.language || localLanguage;
  const setLanguage = languageContext?.setLanguage || setLocalLanguage;
  const textLocale = TREE_REPORT_LOCALES_WITH_TEXT.includes(language) ? language : 'en';
  const t = useMemo(() => treeReportTranslator(textLocale), [textLocale]);
  const formatDate = useMemo(() => formatWith(treeReportDateLocale(textLocale)), [textLocale]);

  const [jurisdictionId, setJurisdictionId] = useState(JURISDICTIONS[0].id);
  const jurisdiction = JURISDICTIONS.find((j) => j.id === jurisdictionId) || JURISDICTIONS[0];
  const tabs = user?.role === 'admin' ? ['report', 'mine', 'public', 'staff'] : ['report', 'mine', 'public'];
  const [tab, setTab] = useState('report');
  const activeTab = tabs.includes(tab) ? tab : 'report';

  const request = useCallback((path, options = {}) => treeHealthRequest(path, { ...options, getToken }), [getToken]);

  const [meta, setMeta] = useState(null);
  const [registry, setRegistry] = useState({ key: null, trees: [], alerts: [] });
  const [publicReload, setPublicReload] = useState(0);
  const [publicState, setPublicState] = useState({ key: null, items: [] });
  const [moreBusy, setMoreBusy] = useState(false);
  const [mineReload, setMineReload] = useState(0);
  const [mineState, setMineState] = useState({ key: null, items: [] });

  useEffect(() => {
    const controller = new AbortController();
    request('', { signal: controller.signal }).then(setMeta).catch(() => {});
    return () => controller.abort();
  }, [request]);

  // Tree register and weather alerts for the chosen city: they feed the form and the banners.
  useEffect(() => {
    const controller = new AbortController();
    const query = { jurisdictionId };
    Promise.allSettled([
      request('registry', { query, signal: controller.signal }),
      request('weather', { query, signal: controller.signal }),
    ]).then(([trees, weather]) => {
      if (controller.signal.aborted) return;
      setRegistry({
        key: jurisdictionId,
        trees: trees.status === 'fulfilled' ? trees.value.trees : [],
        alerts: weather.status === 'fulfilled' ? weather.value.alerts : [],
      });
    });
    return () => controller.abort();
  }, [request, jurisdictionId]);

  const publicKey = `${jurisdictionId}:${publicReload}`;
  useEffect(() => {
    if (activeTab !== 'public') return undefined;
    const controller = new AbortController();
    request('public', { query: { jurisdictionId }, signal: controller.signal })
      .then((data) => setPublicState({ key: publicKey, items: data.items, nextCursor: data.nextCursor, alerts: data.alerts }))
      .catch((err) => {
        if (err?.name !== 'AbortError') setPublicState({ key: publicKey, items: [], error: err });
      });
    return () => controller.abort();
  }, [request, activeTab, jurisdictionId, publicKey]);

  const mineKey = user ? `${user.id}:${mineReload}` : null;
  useEffect(() => {
    if (activeTab !== 'mine' || !mineKey) return undefined;
    const controller = new AbortController();
    request('reports/mine', { signal: controller.signal })
      .then((data) => setMineState({ key: mineKey, items: data.items }))
      .catch((err) => {
        if (err?.name !== 'AbortError') setMineState({ key: mineKey, items: [], error: err });
      });
    return () => controller.abort();
  }, [request, activeTab, mineKey]);

  const loadMore = async () => {
    if (!publicState.nextCursor) return;
    setMoreBusy(true);
    setPublicState((prev) => ({ ...prev, moreError: null }));
    try {
      const data = await request('public', { query: { jurisdictionId, cursor: publicState.nextCursor } });
      setPublicState((prev) => ({ ...prev, items: [...prev.items, ...data.items], nextCursor: data.nextCursor }));
    } catch (err) {
      setPublicState((prev) => ({ ...prev, moreError: err }));
    } finally {
      setMoreBusy(false);
    }
  };

  const submitReport = async (body) => {
    const data = await request('reports', { method: 'POST', body });
    setMineReload((k) => k + 1);
    setPublicReload((k) => k + 1);
    return data;
  };

  const alerts = registry.key === jurisdictionId ? registry.alerts : [];
  const publicLoading = publicState.key !== publicKey;
  const mineLoading = mineState.key !== mineKey;
  const tierCounts = TIERS.map((tier) => [tier, publicState.items.filter((c) => c.tier === tier).length]);

  return (
    <section className="section" lang={textLocale} aria-labelledby="tree-report-heading">
      <div className="container" style={{ maxWidth: '1080px', margin: '0 auto', display: 'grid', gap: '1rem', padding: '0 0.75rem' }}>
        <header className="glass-panel" style={{ padding: '1.25rem', display: 'grid', gap: '0.6rem' }}>
          <h1 id="tree-report-heading" style={{ margin: 0, fontSize: 'clamp(1.35rem, 4vw, 1.7rem)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Trees size={26} aria-hidden="true" /> {t('page.title')}
          </h1>
          <p style={{ margin: 0 }}>{t('page.subtitle')}</p>
          <p role="note" style={{ ...panelStyle, margin: 0, display: 'flex', gap: '0.5rem', borderColor: 'rgba(239, 68, 68, 0.5)', fontWeight: 600 }}>
            <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t('page.emergency')}</span>
          </p>
          {meta && meta.persistent === false && (
            <p role="note" style={{ ...panelStyle, margin: 0, display: 'flex', gap: '0.5rem' }}>
              <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t('page.memoryStorage')}</span>
            </p>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'end' }}>
            <label style={labelStyle}>
              {t('page.jurisdiction')}
              <select className="form-select" value={jurisdictionId} onChange={(e) => setJurisdictionId(e.target.value)}>
                {JURISDICTIONS.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
              </select>
            </label>
            <label style={labelStyle}>
              {t('page.languageLabel')}
              <select className="form-select" value={language} onChange={(e) => setLanguage(e.target.value)} aria-describedby="tree-language-note">
                {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.native}</option>)}
              </select>
            </label>
          </div>
          <p id="tree-language-note" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('page.languageNote')}</p>
        </header>

        <Tabs t={t} tabs={tabs} active={activeTab} onChange={setTab} />

        <section id={`tree-panel-${activeTab}`} role="tabpanel" aria-labelledby={`tree-tab-${activeTab}`} tabIndex={0} style={{ display: 'grid', gap: '0.9rem' }}>
          {activeTab === 'report' && (
            <>
              <WeatherAlerts t={t} alerts={alerts} formatDate={formatDate} compact />
              <TreeHealthReportForm
                key={jurisdictionId}
                t={t}
                jurisdiction={jurisdiction}
                trees={registry.key === jurisdictionId ? registry.trees : []}
                signedIn={!!user}
                onSubmit={submitReport}
                formatDate={formatDate}
              />
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('page.removalNote')}</p>
            </>
          )}

          {activeTab === 'mine' && (
            <>
              {!user && <TreeReportListState state="empty" t={t} message={t('mine.signIn')} />}
              {user && mineLoading && <TreeReportListState state="loading" t={t} />}
              {user && !mineLoading && mineState.error && (
                <TreeReportListState state="error" t={t} message={t(errorMessageKey(mineState.error))} onRetry={() => setMineReload((k) => k + 1)} />
              )}
              {user && !mineLoading && !mineState.error && mineState.items.length === 0 && <TreeReportListState state="empty" t={t} message={t('list.emptyMine')} />}
              {user && !mineLoading && mineState.items.length > 0 && (
                <ul style={listStyle}>
                  {mineState.items.map((item) => (
                    <li key={item.id}>
                      <TreeReportCaseCard item={item} t={t} formatDate={formatDate} headingLevel={2}>
                        {item.inspection?.scheduledFor && <p style={{ margin: 0 }}>{t('mine.scheduledFor', { date: item.inspection.scheduledFor })}</p>}
                        {!item.inspection?.scheduledFor && item.inspection?.dueAt && item.status !== 'closed' && item.status !== 'dismissed' && (
                          <p style={{ margin: 0 }}>{t('mine.dueBy', { date: formatDate(item.inspection.dueAt) })}</p>
                        )}
                        {item.notifications?.length > 0 && (
                          <>
                            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>{t('mine.updates')}</h3>
                            <ol style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.2rem', fontSize: '0.9rem' }}>
                              {item.notifications.map((n, i) => (
                                <li key={`${n.type}-${i}`}>
                                  <time dateTime={n.at}>{formatDate(n.at)}</time>: {noticeText(t, n)}
                                </li>
                              ))}
                            </ol>
                          </>
                        )}
                      </TreeReportCaseCard>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {activeTab === 'public' && (
            <>
              <section aria-labelledby="tree-alerts-heading" style={{ display: 'grid', gap: '0.5rem' }}>
                <h2 id="tree-alerts-heading" style={{ margin: 0, fontSize: '1.1rem' }}>{t('list.alertsTitle')}</h2>
                <WeatherAlerts t={t} alerts={publicLoading ? alerts : (publicState.alerts || [])} formatDate={formatDate} />
              </section>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{t('list.coarseNote')}</p>
              {publicLoading && <TreeReportListState state="loading" t={t} />}
              {!publicLoading && publicState.error && (
                <TreeReportListState state="error" t={t} message={t(errorMessageKey(publicState.error))} onRetry={() => setPublicReload((k) => k + 1)} />
              )}
              {!publicLoading && !publicState.error && publicState.items.length === 0 && <TreeReportListState state="empty" t={t} message={t('list.emptyPublic')} />}
              {!publicLoading && publicState.items.length > 0 && (
                <>
                  <dl style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '0.4rem 1.2rem' }}>
                    {tierCounts.map(([tier, count]) => (
                      <div key={tier} style={{ display: 'flex', gap: '0.35rem' }}>
                        <dt style={{ fontWeight: 600 }}>{t(`tier.${tier}`)}</dt>
                        <dd style={{ margin: 0 }}>{count}</dd>
                      </div>
                    ))}
                  </dl>
                  <ul style={listStyle}>
                    {publicState.items.map((item) => (
                      <li key={item.id}><TreeReportCaseCard item={item} t={t} formatDate={formatDate} headingLevel={2} /></li>
                    ))}
                  </ul>
                  {publicState.moreError && <p role="alert" style={{ margin: 0 }}>{t(errorMessageKey(publicState.moreError))}</p>}
                  {publicState.nextCursor && (
                    <button type="button" className="btn btn-secondary" onClick={loadMore} disabled={moreBusy} style={{ justifySelf: 'start', minHeight: '44px' }}>
                      {moreBusy ? t('list.loading') : t('list.loadMore')}
                    </button>
                  )}
                </>
              )}
            </>
          )}

          {activeTab === 'staff' && (
            <TreeHealthArboristPanel key={jurisdictionId} t={t} jurisdiction={jurisdiction} request={request} formatDate={formatDate} />
          )}
        </section>
      </div>
    </section>
  );
}
