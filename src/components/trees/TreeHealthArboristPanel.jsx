/**
 * Arborist dashboard for tree-health reports (#2747): list cases by priority, open one, and
 * claim, confirm, correct or dismiss it, plan a field visit, record the inspection result,
 * give a second approval for removal, or close it. Supervisors can also record a weather alert.
 * Buttons only reflect the case state; the server checks role, jurisdiction and state for every
 * action and returns an error the page shows as is.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ClipboardCheck, CloudLightning, RefreshCw } from 'lucide-react';
import {
  ASSESSMENT_ACTIONS, REPORTABLE_ISSUES, REVIEW_DECISIONS, WEATHER_SEVERITIES, WEATHER_TYPES,
} from '../../services/treeHealthReportWorkflow.js';
import { errorMessageKey } from '../../services/treeHealthReportsApi.js';
import { TreeReportListState, TreeReportMapLink, TreeReportStatusBadge, TreeReportTierBadge } from './TreeHealthReportParts.jsx';

const panelStyle = {
  padding: '1rem 1.1rem',
  border: '1px solid var(--border-main)',
  borderRadius: '0.85rem',
  background: 'var(--surface-raised, var(--glass-bg))',
};
const fieldsetStyle = { ...panelStyle, display: 'grid', gap: '0.55rem', margin: 0, minWidth: 0 };
const legendStyle = { fontWeight: 700, padding: '0 0.3rem' };
const labelStyle = { display: 'grid', gap: '0.3rem', fontWeight: 600 };
const optionStyle = { display: 'flex', gap: '0.55rem', alignItems: 'center', minHeight: '40px' };
const buttonStyle = { justifySelf: 'start', minHeight: '44px' };

function DecisionForm({ t, busy, onSubmit }) {
  const [decision, setDecision] = useState('confirmed');
  const [finalLabel, setFinalLabel] = useState(REPORTABLE_ISSUES[0]);
  const [note, setNote] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit({ action: 'decide', decision, ...(decision === 'corrected' ? { finalLabel } : {}), note }); }}>
      <fieldset style={fieldsetStyle}>
        <legend style={legendStyle}>{t('staff.decideLegend')}</legend>
        {REVIEW_DECISIONS.map((d) => (
          <label key={d} style={optionStyle}>
            <input type="radio" name="tree-decision" value={d} checked={decision === d} onChange={() => setDecision(d)} />
            {t(`staff.decision.${d}`)}
          </label>
        ))}
        {decision === 'corrected' && (
          <label style={labelStyle}>
            {t('staff.correctLabel')}
            <select className="form-select" value={finalLabel} onChange={(e) => setFinalLabel(e.target.value)}>
              {REPORTABLE_ISSUES.map((i) => <option key={i} value={i}>{t(`issue.${i}`)}</option>)}
            </select>
          </label>
        )}
        <label style={labelStyle}>
          {t('staff.note')}
          <textarea className="form-textarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy} style={buttonStyle}>{t('staff.saveDecision')}</button>
      </fieldset>
    </form>
  );
}

function InspectionForms({ t, busy, onSubmit, protectedOrUnregistered }) {
  const [date, setDate] = useState('');
  const [assessment, setAssessment] = useState('monitor');
  const [reason, setReason] = useState('');
  return (
    <div style={{ display: 'grid', gap: '0.75rem' }}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit({ action: 'schedule', scheduledFor: date }); }}>
        <fieldset style={fieldsetStyle}>
          <legend style={legendStyle}>{t('staff.schedule')}</legend>
          <label style={labelStyle}>
            {t('staff.visitDate')}
            <input className="form-input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-secondary" disabled={busy || !date} style={buttonStyle}>{t('staff.schedule')}</button>
        </fieldset>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit({ action: 'assess', assessment, reason }); }}>
        <fieldset style={fieldsetStyle}>
          <legend style={legendStyle}>{t('staff.assessLegend')}</legend>
          <label style={labelStyle}>
            {t('staff.assessment')}
            <select className="form-select" value={assessment} onChange={(e) => setAssessment(e.target.value)} aria-describedby={assessment === 'remove' ? 'tree-removal-warning' : undefined}>
              {ASSESSMENT_ACTIONS.map((a) => <option key={a} value={a}>{t(`action.${a}`)}</option>)}
            </select>
          </label>
          {assessment === 'remove' && (
            <p id="tree-removal-warning" style={{ margin: 0, display: 'flex', gap: '0.4rem' }}>
              <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t('staff.removalWarning')} {protectedOrUnregistered ? t('staff.protected') : ''}</span>
            </p>
          )}
          <label style={labelStyle}>
            {t('staff.reason')}
            <textarea className="form-textarea" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy} style={buttonStyle}>{t('staff.saveAssessment')}</button>
        </fieldset>
      </form>
    </div>
  );
}

function SecondApprovalForm({ t, busy, onSubmit }) {
  const [note, setNote] = useState('');
  return (
    <fieldset style={fieldsetStyle}>
      <legend style={legendStyle}>{t('staff.secondLegend')}</legend>
      <p style={{ margin: 0 }}>{t('staff.secondNote')}</p>
      <label style={labelStyle}>
        {t('staff.note')}
        <textarea className="form-textarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        <button type="button" className="btn btn-primary" disabled={busy} style={buttonStyle} onClick={() => onSubmit({ action: 'second_approval', approve: true, note })}>{t('staff.approve')}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} style={buttonStyle} onClick={() => onSubmit({ action: 'second_approval', approve: false, note })}>{t('staff.decline')}</button>
      </div>
    </fieldset>
  );
}

function WeatherAlertForm({ t, jurisdiction, request }) {
  const [type, setType] = useState(WEATHER_TYPES[0]);
  const [severity, setSeverity] = useState('warning');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [wards, setWards] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const toIso = (local) => {
    const d = new Date(local);
    return Number.isFinite(d.getTime()) ? d.toISOString() : '';
  };
  const submit = async (e) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      const data = await request('weather', {
        method: 'POST',
        body: { jurisdictionId: jurisdiction.id, type, severity, startsAt: toIso(startsAt), endsAt: toIso(endsAt), ...(wards.length ? { wards } : {}) },
      });
      setMessage(t('staff.weatherSaved', { count: data.reprioritised }));
    } catch (err) {
      setError(t(errorMessageKey(err)));
    }
  };
  return (
    <form onSubmit={submit}>
      <fieldset style={fieldsetStyle}>
        <legend style={legendStyle}><CloudLightning size={16} aria-hidden="true" style={{ verticalAlign: 'text-bottom' }} /> {t('staff.weatherLegend')}</legend>
        <div style={{ display: 'grid', gap: '0.6rem', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))' }}>
          <label style={labelStyle}>
            {t('staff.weatherType')}
            <select className="form-select" value={type} onChange={(e) => setType(e.target.value)}>
              {WEATHER_TYPES.map((w) => <option key={w} value={w}>{t(`weather.${w}`)}</option>)}
            </select>
          </label>
          <label style={labelStyle}>
            {t('staff.weatherSeverity')}
            <select className="form-select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              {WEATHER_SEVERITIES.map((s) => <option key={s} value={s}>{t(`severity.${s}`)}</option>)}
            </select>
          </label>
          <label style={labelStyle}>
            {t('staff.weatherStart')}
            <input className="form-input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </label>
          <label style={labelStyle}>
            {t('staff.weatherEnd')}
            <input className="form-input" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </label>
        </div>
        <fieldset style={{ ...fieldsetStyle, padding: '0.6rem 0.8rem' }}>
          <legend style={legendStyle}>{t('staff.weatherWards')}</legend>
          {jurisdiction.wards.map((w) => (
            <label key={w} style={optionStyle}>
              <input type="checkbox" checked={wards.includes(w)} onChange={() => setWards((prev) => (prev.includes(w) ? prev.filter((x) => x !== w) : [...prev, w]))} />
              {w}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn btn-secondary" disabled={!startsAt || !endsAt} style={buttonStyle}>{t('staff.weatherSave')}</button>
        <p role="status" aria-live="polite" style={{ margin: 0 }}>{message}</p>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--error, #b91c1c)' }}>{error}</p>}
      </fieldset>
    </form>
  );
}

function CaseDetail({ t, detail, busy, notice, actionError, onAction, formatDate, headingRef }) {
  const c = detail.case;
  const f = c.urgency?.factors || {};
  const status = c.inspectionStatus;
  return (
    <section aria-labelledby="tree-case-detail-heading" style={{ ...panelStyle, display: 'grid', gap: '0.7rem' }}>
      <h3 id="tree-case-detail-heading" ref={headingRef} tabIndex={-1} style={{ margin: 0, fontSize: '1.08rem' }}>{t('staff.caseHeading', { id: c.id })}</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        <TreeReportStatusBadge status={status} t={t} />
        <TreeReportTierBadge tier={c.tier} t={t} />
        {c.attention?.reviewOverdue && <span style={{ fontWeight: 700, color: 'var(--error, #b91c1c)' }}>{t('staff.overdueReview')}</span>}
        {c.attention?.inspectionOverdue && <span style={{ fontWeight: 700, color: 'var(--error, #b91c1c)' }}>{t('staff.overdueInspection')}</span>}
      </div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(8rem, max-content) 1fr', gap: '0.3rem 0.8rem', fontSize: '0.92rem' }}>
        <dt>{t('staff.declared')}</dt><dd style={{ margin: 0 }}>{c.declaredIssue ? t(`issue.${c.declaredIssue}`) : '-'}</dd>
        <dt>{t('staff.current')}</dt><dd style={{ margin: 0 }}>{t(`issue.${c.effectiveIssue}`)}</dd>
        <dt>{t('staff.priority')}</dt>
        <dd style={{ margin: 0 }}>
          {t(`tier.${c.tier}`)} ({t('staff.score', { score: c.urgency?.score ?? 0 })})
          <br />
          <small>{t('staff.factors', { base: f.base ?? 0, exposure: f.exposureW ?? 1, weather: f.alertW ?? 1, repeat: f.repeatW ?? 1 })}</small>
        </dd>
        <dt>{t('staff.registry')}</dt>
        <dd style={{ margin: 0 }}>
          {c.treeId ? t('list.tree', { code: c.treeId }) : t('list.unregistered')}. {c.protectedOrUnregistered ? t('staff.protected') : t('staff.notProtected')}
        </dd>
        <dt>{t('staff.location')}</dt>
        <dd style={{ margin: 0 }}>
          <TreeReportMapLink location={c.location} t={t} />
          {(c.ward || c.reportedWard) && <> ({c.ward || c.reportedWard})</>}
        </dd>
        <dt>{t('staff.signs')}</dt>
        <dd style={{ margin: 0 }}>{c.observedSigns?.length ? c.observedSigns.map((s) => t(`sign.${s}`)).join(', ') : '-'}</dd>
        <dt>{t('list.reports', { count: c.reports?.length ?? 0 })}</dt>
        <dd style={{ margin: 0 }}>{t('staff.reporters', { count: c.reporterCount ?? 0 })}</dd>
        <dt>{t('staff.due')}</dt>
        <dd style={{ margin: 0 }}>
          {c.inspection?.dueAt ? formatDate(c.inspection.dueAt) : '-'}
          {c.inspection?.scheduledFor && <> ({t('mine.scheduledFor', { date: c.inspection.scheduledFor })})</>}
        </dd>
      </dl>

      {notice && <p role="status" style={{ margin: 0, color: 'var(--success, #047857)', fontWeight: 700 }}>{notice}</p>}
      {actionError && <p role="alert" style={{ margin: 0, color: 'var(--error, #b91c1c)', fontWeight: 700 }}>{actionError}</p>}

      {status === 'reported' && (
        <button type="button" className="btn btn-primary" disabled={busy} style={buttonStyle} onClick={() => onAction({ action: 'claim' })}>
          <ClipboardCheck size={16} aria-hidden="true" /> {t('staff.claim')}
        </button>
      )}
      {status === 'under_review' && <DecisionForm key={`decide-${c.version}`} t={t} busy={busy} onSubmit={onAction} />}
      {(status === 'inspection_pending' || status === 'inspection_scheduled') && (
        <InspectionForms key={`inspect-${c.version}`} t={t} busy={busy} onSubmit={onAction} protectedOrUnregistered={c.protectedOrUnregistered} />
      )}
      {status === 'awaiting_second_approval' && <SecondApprovalForm key={`second-${c.version}`} t={t} busy={busy} onSubmit={onAction} />}
      {(status === 'assessed' || status === 'dismissed') && (
        <button type="button" className="btn btn-secondary" disabled={busy} style={buttonStyle} onClick={() => onAction({ action: 'close' })}>{t('staff.close')}</button>
      )}

      <details>
        <summary style={{ cursor: 'pointer', minHeight: '32px' }}>{t('staff.trace')}</summary>
        <ol style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.86rem', display: 'grid', gap: '0.2rem' }}>
          {(c.trace || []).map((s, i) => (
            <li key={`${s.step}-${i}`}>
              <code>{s.step}</code> {formatDate(s.at)}
              {s.decision ? ` - ${s.decision}` : ''}{s.action ? ` - ${s.action}` : ''}{s.tier ? ` - ${s.tier}` : ''}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

export default function TreeHealthArboristPanel({ t, jurisdiction, request, formatDate }) {
  const [open, setOpen] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [list, setList] = useState({ state: 'loading' });
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const headingRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    request('cases', { query: { jurisdictionId: jurisdiction.id, open: open ? 'true' : 'false', limit: 50 }, signal: controller.signal })
      .then((data) => setList({ ...data, state: data.items.length ? 'ready' : 'empty' }))
      .catch((err) => {
        if (err?.name !== 'AbortError') setList({ state: 'error', error: err });
      });
    return () => controller.abort();
  }, [request, jurisdiction.id, open, reloadKey]);

  const reload = () => {
    setList({ state: 'loading' });
    setReloadKey((k) => k + 1);
  };

  const openCase = async (id) => {
    setNotice('');
    setActionError('');
    setDetail({ state: 'loading', id });
    try {
      const data = await request(`cases/${id}`);
      setDetail({ state: 'ready', id, case: data.case });
      window.setTimeout(() => headingRef.current?.focus(), 0);
    } catch (err) {
      setDetail({ state: 'error', id, error: err });
    }
  };

  const onAction = async (body) => {
    if (!detail?.case) return;
    setBusy(true);
    setNotice('');
    setActionError('');
    try {
      const data = await request(`cases/${detail.case.id}/actions`, { method: 'POST', body: { ...body, expectedVersion: detail.case.version } });
      setDetail({ state: 'ready', id: data.case.id, case: data.case });
      setList((prev) => (prev.items ? { ...prev, items: prev.items.map((c) => (c.id === data.case.id ? data.case : c)) } : prev));
      setNotice(t('staff.saved'));
    } catch (err) {
      setActionError(t(errorMessageKey(err)));
    } finally {
      setBusy(false);
    }
  };

  if (list.state === 'error' && (list.error?.status === 401 || list.error?.status === 403)) {
    return <TreeReportListState state="error" t={t} message={t(list.error.status === 401 ? 'staff.signIn' : 'staff.forbidden')} />;
  }

  return (
    <div style={{ display: 'grid', gap: '0.9rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'end' }}>
        <label style={labelStyle}>
          {t('staff.show')}
          <select className="form-select" value={open ? 'open' : 'closed'} onChange={(e) => { setList({ state: 'loading' }); setDetail(null); setOpen(e.target.value === 'open'); }}>
            <option value="open">{t('staff.open')}</option>
            <option value="closed">{t('staff.closed')}</option>
          </select>
        </label>
        <button type="button" className="btn btn-secondary" onClick={reload} style={buttonStyle}>
          <RefreshCw size={15} aria-hidden="true" /> {t('staff.refresh')}
        </button>
      </div>
      {list.role && <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{t('staff.roleNote', { role: t(`role.${list.role}`) })}</p>}
      {list.attention && (list.attention.reviewOverdue > 0 || list.attention.inspectionOverdue > 0) && (
        <p role="status" style={{ ...panelStyle, margin: 0, borderColor: 'rgba(245, 158, 11, 0.5)', fontWeight: 700 }}>
          {t('staff.attention', { review: list.attention.reviewOverdue, inspection: list.attention.inspectionOverdue })}
        </p>
      )}

      {list.state === 'loading' && <TreeReportListState state="loading" t={t} />}
      {list.state === 'error' && <TreeReportListState state="error" t={t} message={t(errorMessageKey(list.error))} onRetry={reload} />}
      {list.state === 'empty' && <TreeReportListState state="empty" t={t} message={t('list.emptyStaff')} />}
      {list.state === 'ready' && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.5rem' }}>
          {list.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => openCase(c.id)}
                aria-current={detail?.id === c.id ? 'true' : undefined}
                style={{ ...panelStyle, width: '100%', textAlign: 'left', cursor: 'pointer', display: 'grid', gap: '0.3rem', color: 'inherit', font: 'inherit', borderWidth: detail?.id === c.id ? 2 : 1 }}
              >
                <strong>{t(`issue.${c.effectiveIssue}`)} - {c.treeId ? t('list.tree', { code: c.treeId }) : t('list.unregistered')}</strong>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                  <TreeReportStatusBadge status={c.inspectionStatus} t={t} />
                  <TreeReportTierBadge tier={c.tier} t={t} />
                  {c.attention?.reviewOverdue && <span>{t('staff.overdueReview')}</span>}
                  {c.attention?.inspectionOverdue && <span>{t('staff.overdueInspection')}</span>}
                  <span>{t('list.firstReported', { date: formatDate(c.firstReportedAt) })}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail?.state === 'loading' && <TreeReportListState state="loading" t={t} />}
      {detail?.state === 'error' && <TreeReportListState state="error" t={t} message={t(errorMessageKey(detail.error))} onRetry={() => openCase(detail.id)} />}
      {detail?.state === 'ready' && (
        <CaseDetail t={t} detail={detail} busy={busy} notice={notice} actionError={actionError} onAction={onAction} formatDate={formatDate} headingRef={headingRef} />
      )}

      {list.role === 'supervisor' && <WeatherAlertForm t={t} jurisdiction={jurisdiction} request={request} />}
    </div>
  );
}
