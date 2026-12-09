import { useState, useMemo } from 'react';
import {
  seedSyntheticCases,
  listCasesForActor,
  markCaseResolved,
  getFeedbackDraft,
  saveFeedbackDraft,
  submitFeedback,
  declineSurvey,
  getFeedbackAggregate,
  getFeedbackAuditLog,
  updateFeedbackConfig,
  resetFeedbackStore,
  DEFAULT_FEEDBACK_CONFIG,
} from '../services/resolutionFeedbackService.js';

const IDENTITIES = [
  { key: 'citizen-a', label: 'Citizen A (demo)', actor: { role: 'citizen', id: 'demo-citizen-a' } },
  { key: 'citizen-b', label: 'Citizen B (demo)', actor: { role: 'citizen', id: 'demo-citizen-b' } },
  { key: 'citizen-c', label: 'Citizen C (demo)', actor: { role: 'citizen', id: 'demo-citizen-c' } },
  { key: 'citizen-d', label: 'Citizen D (demo)', actor: { role: 'citizen', id: 'demo-citizen-d' } },
  { key: 'citizen-e', label: 'Citizen E (demo)', actor: { role: 'citizen', id: 'demo-citizen-e' } },
  { key: 'officer', label: 'Case officer (demo)', actor: { role: 'case_officer', id: 'demo-officer' } },
  { key: 'reviewer', label: 'Reviewer (demo)', actor: { role: 'reviewer', id: 'demo-reviewer' } },
  { key: 'admin', label: 'Administrator (demo)', actor: { role: 'admin', id: 'demo-admin' } },
];

const SURVEY_LABELS = {
  offered: 'Survey available',
  draft: 'Draft saved (not submitted)',
  submitted: 'Submitted',
  declined: 'Skipped',
  expired: 'Survey window closed',
};

const NO_ROWS = [];
const EMPTY_ANSWERS = { rating: '', issueFixed: '', ease: '', comment: '' };

const css = `
.rfw-wrap{max-width:1120px;margin:1rem auto;padding:1.25rem;color:#0f172a;background:#f8fafc;border-radius:.75rem}
.rfw-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem}
@media (min-width:860px){.rfw-grid.two{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}}
.rfw-card{border:1px solid #cbd5e1;border-radius:.75rem;padding:1rem;background:#fff}
.rfw-card h2{font-size:1.1rem;margin:0 0 .6rem}
.rfw-btn{min-height:44px;padding:.5rem .9rem;border-radius:.5rem;border:1px solid #1e3a8a;background:#1e3a8a;color:#fff;font-size:.95rem;cursor:pointer}
.rfw-btn.secondary{background:#fff;color:#1e3a8a}
.rfw-btn:disabled{opacity:.55;cursor:not-allowed}
.rfw-btn:focus-visible,.rfw-input:focus-visible,.rfw-case:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.rfw-input{width:100%;box-sizing:border-box;min-height:44px;padding:.45rem .6rem;border:1px solid #475569;border-radius:.5rem;font:inherit}
.rfw-case{display:block;width:100%;text-align:left;margin:0 0 .5rem;padding:.7rem;border:1px solid #cbd5e1;border-radius:.6rem;background:#fff;cursor:pointer;font:inherit;color:inherit}
.rfw-case[aria-current="true"]{border-color:#1e3a8a;box-shadow:0 0 0 2px #1e3a8a}
.rfw-badge{display:inline-block;padding:.1rem .5rem;border-radius:999px;font-size:.78rem;border:1px solid #475569;margin-right:.35rem}
.rfw-badge.official{background:#ecfdf5;border-color:#047857;color:#065f46}
.rfw-badge.citizen{background:#eff6ff;border-color:#1d4ed8;color:#1e3a8a}
.rfw-radios{display:flex;flex-wrap:wrap;gap:.5rem}
.rfw-radios label{display:inline-flex;align-items:center;gap:.35rem;min-height:44px;padding:0 .75rem;border:1px solid #475569;border-radius:.5rem;cursor:pointer}
.rfw-field{margin:0 0 1rem;padding:0;border:0}
.rfw-field legend,.rfw-field>label{font-weight:600;display:block;margin-bottom:.35rem}
.rfw-error{color:#b91c1c;font-size:.88rem;margin:.3rem 0 0}
.rfw-msg{padding:.6rem .8rem;border-radius:.5rem;margin:.75rem 0;border:1px solid}
.rfw-msg.ok{background:#ecfdf5;border-color:#047857;color:#064e3b}
.rfw-msg.err{background:#fef2f2;border-color:#b91c1c;color:#7f1d1d}
.rfw-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;margin:0 0 1rem}
@media (min-width:640px){.rfw-stats{grid-template-columns:repeat(4,minmax(0,1fr))}}
.rfw-stat{border:1px solid #cbd5e1;border-radius:.6rem;padding:.6rem}
.rfw-stat b{display:block;font-size:1.35rem}
.rfw-bar{display:flex;align-items:center;gap:.5rem;margin:.2rem 0}
.rfw-bar span.track{flex:1;height:.7rem;background:#e2e8f0;border-radius:99px;overflow:hidden}
.rfw-bar span.fill{display:block;height:100%;background:#1e3a8a}
.rfw-scroll{overflow-x:auto}
.rfw-table{border-collapse:collapse;width:100%;font-size:.85rem}
.rfw-table th,.rfw-table td{border-bottom:1px solid #e2e8f0;padding:.35rem .5rem;text-align:left;vertical-align:top}
`;

function FieldError({ id, message }) {
  if (!message) return null;
  return <p id={id} className="rfw-error">{message}</p>;
}

export default function ResolutionFeedbackWorkspace({ initialIdentity = 'citizen-a', options }) {
  const [identityKey, setIdentityKey] = useState(initialIdentity);
  const [selectedId, setSelectedId] = useState('');
  const [answers, setAnswers] = useState(EMPTY_ANSWERS);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [category, setCategory] = useState('');
  const [configEdits, setConfigEdits] = useState(null);
  const [configErrors, setConfigErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);

  const identity = IDENTITIES.find((i) => i.key === identityKey) || IDENTITIES[0];
  const actor = identity.actor;
  const isCitizen = actor.role === 'citizen';
  const isStaff = actor.role === 'case_officer' || actor.role === 'admin';
  const canSeeResults = actor.role === 'reviewer' || actor.role === 'admin';
  const isAdmin = actor.role === 'admin';

  const refresh = () => setNonce((n) => n + 1);

  // Storage is synchronous, so the data is derived on each render pass instead of fetched in an effect.
  const data = useMemo(() => {
    void nonce;
    try {
      const seeded = seedSyntheticCases(options);
      if (!seeded.ok) throw new Error(seeded.message);
      const list = listCasesForActor(actor, options);
      if (!list.ok) throw new Error(list.message);
      let aggregate = null;
      let auditEntries = [];
      if (canSeeResults) {
        aggregate = getFeedbackAggregate({ actor, category }, options);
        if (!aggregate.ok) throw new Error(aggregate.message);
        const log = getFeedbackAuditLog({ actor }, options);
        auditEntries = log.ok ? log.entries : [];
      }
      return { ok: true, cases: list.cases, config: list.config, aggregate, auditEntries };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not load feedback data.' };
    }
  }, [actor, canSeeResults, category, options, nonce]);

  const cases = data.ok ? data.cases : NO_ROWS;
  const aggregate = data.ok ? data.aggregate : null;
  const auditEntries = data.ok ? data.auditEntries : NO_ROWS;
  const configDraft = configEdits || (data.ok ? data.config : DEFAULT_FEEDBACK_CONFIG);
  const setConfigDraft = (fn) => setConfigEdits((prev) => fn(prev || configDraft));
  const phase = data.ok ? 'ready' : 'error';
  const loadError = data.ok ? '' : data.error;

  const selected = useMemo(() => cases.find((c) => c.caseId === selectedId) || null, [cases, selectedId]);

  const selectCase = (c) => {
    setSelectedId(c.caseId);
    setFieldErrors({});
    setMessage(null);
    const draft = c.hasDraft ? getFeedbackDraft({ actor, caseId: c.caseId }, options) : null;
    const d = draft?.ok && draft.draft ? draft.draft : {};
    setAnswers({
      rating: d.rating ? String(d.rating) : '',
      issueFixed: d.issueFixed || '',
      ease: d.ease ? String(d.ease) : '',
      comment: d.comment || '',
    });
  };

  const report = (res, okText) => {
    if (res.ok) {
      setFieldErrors({});
      setMessage({ type: 'ok', text: okText });
      refresh();
    } else {
      setFieldErrors(res.errors || {});
      setMessage({ type: 'err', text: res.message || 'Something went wrong.' });
    }
  };

  const run = (fn) => {
    setBusy(true);
    try {
      fn();
    } finally {
      setBusy(false);
    }
  };

  const onSaveDraft = () => run(() => report(saveFeedbackDraft({ actor, caseId: selectedId, answers }, options), 'Draft saved. It is not submitted yet.'));
  const onSubmit = (e) => {
    e.preventDefault();
    run(() => report(submitFeedback({ actor, caseId: selectedId, answers }, options), 'Thank you. Your feedback was submitted.'));
  };
  const onDecline = () => run(() => report(declineSurvey({ actor, caseId: selectedId }, options), 'You skipped this survey.'));
  const onResolve = (caseId) => run(() => report(markCaseResolved({ actor, caseId }, options), `Case ${caseId} marked resolved. The survey is now offered to the person who filed it.`));
  const onSaveConfig = (e) => {
    e.preventDefault();
    run(() => {
      const res = updateFeedbackConfig({ actor, patch: configDraft }, options);
      setConfigErrors(res.errors || {});
      if (res.ok) setConfigEdits(null);
      report(res, 'Survey settings saved and recorded in the audit log.');
    });
  };
  const onReset = () => run(() => {
    const res = resetFeedbackStore({ actor }, options);
    setSelectedId('');
    report(res, 'Demo data reset.');
  });

  const setAnswer = (key) => (e) => setAnswers((a) => ({ ...a, [key]: e.target.value }));
  const commentMax = configDraft.maxCommentLength || DEFAULT_FEEDBACK_CONFIG.maxCommentLength;
  const surveyOpen = selected && ['offered', 'draft'].includes(selected.surveyState);

  return (
    <main className="rfw-wrap" aria-labelledby="rfw-title">
      <style>{css}</style>
      <header>
        <h1 id="rfw-title" style={{ fontSize: '1.6rem', margin: '0 0 .35rem' }}>Service feedback after resolution</h1>
        <p style={{ margin: 0, color: '#334155' }}>
          After staff mark a case resolved, the person who filed it can give optional feedback once. Administrators see only combined results.
        </p>
        <p className="rfw-msg ok" style={{ borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }}>
          Demo workspace: cases are synthetic and data stays in this browser. Choose who you are acting as below; real sign-in is not connected.
        </p>
        <div style={{ maxWidth: '22rem', marginBottom: '1rem' }}>
          <label htmlFor="rfw-identity" style={{ fontWeight: 600, display: 'block', marginBottom: '.3rem' }}>Acting as</label>
          <select
            id="rfw-identity"
            className="rfw-input"
            value={identityKey}
            onChange={(e) => { setIdentityKey(e.target.value); setSelectedId(''); setMessage(null); setFieldErrors({}); }}
          >
            {IDENTITIES.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
          </select>
        </div>
      </header>

      <div aria-live="polite" role="status">
        {message && message.type === 'ok' && <p className="rfw-msg ok">{message.text}</p>}
      </div>
      <div role="alert">
        {message && message.type === 'err' && <p className="rfw-msg err">{message.text}</p>}
      </div>

      {phase === 'error' && (
        <div role="alert" className="rfw-msg err">
          <p style={{ margin: '0 0 .5rem' }}>{loadError}</p>
          <button type="button" className="rfw-btn" onClick={refresh}>Retry</button>
        </div>
      )}

      {phase === 'ready' && (
        <>
          <div className="rfw-grid two">
            <section className="rfw-card" aria-labelledby="rfw-cases-h">
              <h2 id="rfw-cases-h">{isCitizen ? 'Your cases' : 'All cases'}</h2>
              {cases.length === 0 && <p>No cases to show yet.</p>}
              {cases.map((c) => (
                <div key={c.caseId}>
                  <button
                    type="button"
                    className="rfw-case"
                    aria-current={selectedId === c.caseId ? 'true' : undefined}
                    onClick={() => selectCase(c)}
                  >
                    <strong>{c.caseId}</strong> - {c.category}
                    <br />
                    <span className="rfw-badge official">{c.officialStatusLabel}</span>
                    {c.surveyState && <span className="rfw-badge citizen">{SURVEY_LABELS[c.surveyState]}</span>}
                  </button>
                  {isStaff && c.status === 'open' && (
                    <button type="button" className="rfw-btn secondary" style={{ marginBottom: '.6rem' }} disabled={busy} onClick={() => onResolve(c.caseId)}>
                      Mark {c.caseId} resolved
                    </button>
                  )}
                </div>
              ))}
            </section>

            <section className="rfw-card" aria-labelledby="rfw-form-h">
              <h2 id="rfw-form-h">Short survey</h2>
              {!isCitizen && <p>Only the person who filed a case can answer its survey. Switch to a citizen to try it.</p>}
              {isCitizen && !selected && <p>Select one of your cases to see its survey.</p>}
              {isCitizen && selected && !selected.surveyState && (
                <p>This case is not resolved yet. The survey opens after staff mark it resolved.</p>
              )}
              {isCitizen && selected && selected.surveyState === 'submitted' && <p>You already submitted feedback for {selected.caseId}. Thank you.</p>}
              {isCitizen && selected && selected.surveyState === 'declined' && <p>You skipped the survey for {selected.caseId}.</p>}
              {isCitizen && selected && selected.surveyState === 'expired' && <p>The survey window for {selected.caseId} has closed.</p>}
              {isCitizen && surveyOpen && (
                <form onSubmit={onSubmit} noValidate>
                  <p style={{ marginTop: 0 }}>
                    Case {selected.caseId} was marked resolved by staff. Your answers below are your own opinion and do not change the official status. This survey is optional and can be sent once.
                  </p>
                  <fieldset className="rfw-field" aria-describedby={fieldErrors.rating ? 'rfw-rating-err' : undefined}>
                    <legend>Overall, how satisfied are you? (1 low, 5 high)</legend>
                    <div className="rfw-radios">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <label key={n}>
                          <input type="radio" name="rating" value={String(n)} checked={answers.rating === String(n)} onChange={setAnswer('rating')} />
                          {n}
                        </label>
                      ))}
                    </div>
                    <FieldError id="rfw-rating-err" message={fieldErrors.rating} />
                  </fieldset>
                  <fieldset className="rfw-field" aria-describedby={fieldErrors.issueFixed ? 'rfw-fixed-err' : undefined}>
                    <legend>Was your issue actually fixed?</legend>
                    <div className="rfw-radios">
                      {[['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']].map(([v, l]) => (
                        <label key={v}>
                          <input type="radio" name="issueFixed" value={v} checked={answers.issueFixed === v} onChange={setAnswer('issueFixed')} />
                          {l}
                        </label>
                      ))}
                    </div>
                    <FieldError id="rfw-fixed-err" message={fieldErrors.issueFixed} />
                  </fieldset>
                  <div className="rfw-field">
                    <label htmlFor="rfw-ease">How easy was the process? (optional)</label>
                    <select id="rfw-ease" className="rfw-input" value={answers.ease} onChange={setAnswer('ease')} aria-invalid={fieldErrors.ease ? 'true' : undefined}>
                      <option value="">No answer</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={String(n)}>{n}</option>)}
                    </select>
                    <FieldError id="rfw-ease-err" message={fieldErrors.ease} />
                  </div>
                  <div className="rfw-field">
                    <label htmlFor="rfw-comment">Comments (optional)</label>
                    <textarea
                      id="rfw-comment"
                      className="rfw-input"
                      rows={4}
                      value={answers.comment}
                      onChange={setAnswer('comment')}
                      aria-invalid={fieldErrors.comment ? 'true' : undefined}
                      aria-describedby={`rfw-comment-hint${fieldErrors.comment ? ' rfw-comment-err' : ''}`}
                    />
                    <p id="rfw-comment-hint" style={{ margin: '.25rem 0 0', fontSize: '.85rem', color: '#475569' }}>
                      {answers.comment.length} of {commentMax} characters. Do not include phone numbers, emails, ID numbers or passwords.
                    </p>
                    <FieldError id="rfw-comment-err" message={fieldErrors.comment} />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
                    <button type="submit" className="rfw-btn" disabled={busy}>Submit feedback</button>
                    <button type="button" className="rfw-btn secondary" disabled={busy} onClick={onSaveDraft}>Save draft</button>
                    <button type="button" className="rfw-btn secondary" disabled={busy} onClick={onDecline}>Skip survey</button>
                  </div>
                </form>
              )}
            </section>
          </div>

          {canSeeResults && aggregate && (
            <section className="rfw-card" style={{ marginTop: '1rem' }} aria-labelledby="rfw-results-h">
              <h2 id="rfw-results-h">Combined results (administrators and reviewers)</h2>
              <div style={{ maxWidth: '18rem', marginBottom: '.8rem' }}>
                <label htmlFor="rfw-cat" style={{ fontWeight: 600, display: 'block', marginBottom: '.3rem' }}>Service category</label>
                <select id="rfw-cat" className="rfw-input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">All categories</option>
                  {aggregate.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="rfw-stats">
                <div className="rfw-stat"><b>{aggregate.totals.resolvedCases}</b>Resolved cases</div>
                <div className="rfw-stat"><b>{aggregate.totals.submitted}</b>Submitted</div>
                <div className="rfw-stat"><b>{aggregate.totals.responseRate}%</b>Response rate</div>
                <div className="rfw-stat"><b>{aggregate.totals.declined + aggregate.totals.expired}</b>Skipped or expired</div>
              </div>
              {aggregate.totals.resolvedCases === 0 && <p>No resolved cases in this category yet.</p>}
              {aggregate.overall.suppressed ? (
                <p>{aggregate.overall.message} ({aggregate.overall.count} so far)</p>
              ) : (
                <div>
                  <p><strong>Average rating: {aggregate.overall.averageRating} out of 5</strong> from {aggregate.overall.count} responses. Issue fixed: yes {aggregate.overall.issueFixed.yes}, partly {aggregate.overall.issueFixed.partly}, no {aggregate.overall.issueFixed.no}.</p>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <div className="rfw-bar" key={n}>
                      <span style={{ width: '3.5rem' }}>{n} star{n > 1 ? 's' : ''}</span>
                      <span className="track"><span className="fill" style={{ width: `${(aggregate.overall.distribution[n] / aggregate.overall.count) * 100}%` }} /></span>
                      <span style={{ width: '2rem', textAlign: 'right' }}>{aggregate.overall.distribution[n]}</span>
                    </div>
                  ))}
                </div>
              )}
              <h3 style={{ fontSize: '1rem' }}>By category</h3>
              <ul>
                {Object.entries(aggregate.byCategory).map(([cat, s]) => (
                  <li key={cat}>{cat}: {s.suppressed ? `hidden (fewer than ${aggregate.config.minGroupSize} responses)` : `${s.averageRating} average from ${s.count} responses`}</li>
                ))}
              </ul>
              <h3 style={{ fontSize: '1rem' }}>Comments</h3>
              {aggregate.comments.length === 0 ? <p>No comments to show.</p> : (
                <ul>{aggregate.comments.map((c, i) => <li key={`${c.submittedAt}-${i}`}>{c.category}, rated {c.rating}: {c.comment}</li>)}</ul>
              )}
            </section>
          )}

          {isAdmin && (
            <section className="rfw-card" style={{ marginTop: '1rem' }} aria-labelledby="rfw-config-h">
              <h2 id="rfw-config-h">Survey settings (administrators only)</h2>
              <form onSubmit={onSaveConfig} noValidate>
                <div className="rfw-field">
                  <label><input type="checkbox" checked={Boolean(configDraft.enabled)} onChange={(e) => setConfigDraft((d) => ({ ...d, enabled: e.target.checked }))} /> Offer the survey after resolution</label>
                </div>
                {[['surveyWindowDays', 'Days the survey stays open (1 to 90)'], ['maxCommentLength', 'Maximum comment length (50 to 2000)'], ['minGroupSize', 'Smallest group shown in results (1 to 50)']].map(([key, label]) => (
                  <div className="rfw-field" key={key}>
                    <label htmlFor={`rfw-${key}`}>{label}</label>
                    <input id={`rfw-${key}`} className="rfw-input" type="number" value={configDraft[key]} aria-invalid={configErrors[key] ? 'true' : undefined} onChange={(e) => setConfigDraft((d) => ({ ...d, [key]: e.target.value }))} />
                    <FieldError id={`rfw-${key}-err`} message={configErrors[key]} />
                  </div>
                ))}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
                  <button type="submit" className="rfw-btn" disabled={busy}>Save settings</button>
                  <button type="button" className="rfw-btn secondary" disabled={busy} onClick={onReset}>Reset demo data</button>
                </div>
              </form>
            </section>
          )}

          {canSeeResults && (
            <section className="rfw-card" style={{ marginTop: '1rem' }} aria-labelledby="rfw-audit-h">
              <h2 id="rfw-audit-h">Audit log</h2>
              {auditEntries.length === 0 ? <p>No audit entries yet.</p> : (
                <div className="rfw-scroll">
                  <table className="rfw-table">
                    <caption style={{ textAlign: 'left' }}>Status changes and administrative actions, newest first. Comment text is never recorded here.</caption>
                    <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Role</th><th scope="col">Action</th><th scope="col">Case</th><th scope="col">Detail</th></tr></thead>
                    <tbody>
                      {auditEntries.slice(0, 25).map((e) => (
                        <tr key={e.id}><td>{e.at.replace('T', ' ').slice(0, 19)}</td><td>{e.actorRole}</td><td>{e.action}</td><td>{e.caseId}</td><td>{e.detail}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
