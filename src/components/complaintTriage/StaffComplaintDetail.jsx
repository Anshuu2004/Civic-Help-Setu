/**
 * One complaint for staff (#2752): the redacted text, the suggestion with its score
 * and caveat, the reasons it was queued, routing evidence with rule provenance, the
 * decision history, and the actions the person's role allows. The server checks every
 * rule again; the forms only offer what `available` says is possible.
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { errorText, fieldErrors, formatDay, formatWhen, labelFor, scoreText } from './complaintTriageUi.js';
import { Facts, FieldMessage, Notice } from './ComplaintTriageParts.jsx';
import { COMPLAINT_UI_LANGUAGES } from '../../data/complaintTriageStrings.js';

function useAction(t, onUpdated) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [errors, setErrors] = useState({});
  const run = async (work, okText) => {
    if (busy) return false;
    setBusy(true);
    setErrors({});
    try {
      const result = await work();
      setMessage(null);
      // The form is remounted for the new version, so the parent shows the confirmation.
      if (result && result.complaint) onUpdated(result.complaint, okText);
      return true;
    } catch (err) {
      setErrors(fieldErrors(t, err));
      setMessage({ tone: 'error', text: errorText(t, err) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, errors, setErrors, run };
}

function NoteField({ id, label, value, onChange, error, required = true, rows = 3 }) {
  return (
    <div className="ct-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={rows}
        maxLength={500}
        dir="auto"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <FieldMessage id={`${id}-error`} message={error} />
    </div>
  );
}

function ReviewForm({ complaint, config, client, t, onUpdated }) {
  const options = complaint.available.review;
  const area = config.areas.find((a) => a.id === complaint.jurisdiction);
  const suggestion = complaint.triage.suggestion;
  const [decision, setDecision] = useState(options[0]);
  const [category, setCategory] = useState(suggestion && suggestion.confidence > 0 ? suggestion.category : '');
  const [wardId, setWardId] = useState(complaint.wardId || '');
  const [department, setDepartment] = useState(suggestion && suggestion.department ? suggestion.department : '');
  const [urgency, setUrgency] = useState(complaint.urgency);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const action = useAction(t, onUpdated);
  const base = `ct-review-${complaint.id}`;
  const departments = (area && wardId && area.wardDepartments && area.wardDepartments[wardId]) || config.departments;

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    if (note.trim().length < 5) found.note = t('field.too_short');
    if (decision === 'correct' && !category) found.category = t('field.invalid_choice');
    if (decision === 'correct' && !department) found.department = t('field.invalid_choice');
    if (decision === 'correct' && !wardId) found.wardId = t('field.invalid_ward');
    if (decision === 'reject' && !reasonCode) found.reasonCode = t('field.invalid_choice');
    if (Object.keys(found).length) {
      action.setErrors(found);
      return;
    }
    const body = { decision, note: note.trim(), expectedVersion: complaint.version };
    if (decision === 'correct') Object.assign(body, { category, department, wardId, urgency });
    if (decision === 'reject') body.reasonCode = reasonCode;
    if (await action.run(() => client.review(complaint.id, body), t('review.done'))) setNote('');
  };

  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('review.title')}</h4>
      <fieldset className="ct-fieldset">
        <legend>{t('review.decision')}</legend>
        <div className="ct-choices">
          {options.map((d) => (
            <label key={d} className="ct-choice">
              <input type="radio" name={`${base}-decision`} value={d} checked={decision === d} onChange={() => setDecision(d)} />
              <span>{t(`review.${d}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {decision === 'approve' && suggestion ? (
        <p className="ct-help">
          {labelFor(t, 'category', suggestion.category)} → {labelFor(t, 'dept', suggestion.department)}, {t('review.ward')} {complaint.wardId}
        </p>
      ) : null}
      {decision === 'correct' ? (
        <div className="ct-grid-2">
          <div className="ct-field">
            <label htmlFor={`${base}-wardId`}>{t('review.ward')}</label>
            <select id={`${base}-wardId`} value={wardId} onChange={(e) => { setWardId(e.target.value); setDepartment(''); }} aria-invalid={action.errors.wardId ? true : undefined} aria-describedby={action.errors.wardId ? `${base}-wardId-error` : undefined}>
              <option value="">{t('review.choose')}</option>
              {(area ? area.wards : []).map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
            <FieldMessage id={`${base}-wardId-error`} message={action.errors.wardId} />
          </div>
          <div className="ct-field">
            <label htmlFor={`${base}-category`}>{t('review.category')}</label>
            <select id={`${base}-category`} value={category} onChange={(e) => setCategory(e.target.value)} aria-invalid={action.errors.category ? true : undefined} aria-describedby={action.errors.category ? `${base}-category-error` : undefined}>
              <option value="">{t('review.choose')}</option>
              {config.categories.map((c) => <option key={c} value={c}>{labelFor(t, 'category', c)}</option>)}
            </select>
            <FieldMessage id={`${base}-category-error`} message={action.errors.category} />
          </div>
          <div className="ct-field">
            <label htmlFor={`${base}-department`}>{t('review.department')}</label>
            <select id={`${base}-department`} value={department} onChange={(e) => setDepartment(e.target.value)} aria-invalid={action.errors.department ? true : undefined} aria-describedby={action.errors.department ? `${base}-department-error` : undefined}>
              <option value="">{t('review.choose')}</option>
              {departments.map((d) => <option key={d} value={d}>{labelFor(t, 'dept', d)}</option>)}
            </select>
            <FieldMessage id={`${base}-department-error`} message={action.errors.department} />
          </div>
          <div className="ct-field">
            <label htmlFor={`${base}-urgency`}>{t('review.urgency')}</label>
            <select id={`${base}-urgency`} value={urgency} onChange={(e) => setUrgency(e.target.value)}>
              {config.urgencyLevels.map((u) => <option key={u} value={u}>{labelFor(t, 'urgency', u)}</option>)}
            </select>
          </div>
        </div>
      ) : null}
      {decision === 'reject' ? (
        <div className="ct-field">
          <label htmlFor={`${base}-reasonCode`}>{t('review.reason')}</label>
          <select id={`${base}-reasonCode`} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} aria-invalid={action.errors.reasonCode ? true : undefined} aria-describedby={action.errors.reasonCode ? `${base}-reasonCode-error` : undefined}>
            <option value="">{t('review.choose')}</option>
            {config.triageRejectReasons.map((r) => <option key={r} value={r}>{labelFor(t, 'reasonCode', r)}</option>)}
          </select>
          <FieldMessage id={`${base}-reasonCode-error`} message={action.errors.reasonCode} />
        </div>
      ) : null}
      <NoteField id={`${base}-note`} label={t('review.note')} value={note} onChange={setNote} error={action.errors.note} />
      {action.message ? <Notice tone={action.message.tone} live>{action.message.text}</Notice> : null}
      <button type="submit" className="btn btn-primary ct-button" disabled={action.busy}>{t('review.submit')}</button>
    </form>
  );
}

function CorrectionDecisions({ complaint, client, t, onUpdated }) {
  const open = complaint.corrections.filter((c) => c.status === 'open');
  const [notes, setNotes] = useState({});
  const action = useAction(t, onUpdated);
  const decide = (correction, decision) => {
    const note = (notes[correction.id] || '').trim();
    if (decision === 'decline' && note.length < 5) {
      action.setErrors({ [`note-${correction.id}`]: t('field.too_short') });
      return;
    }
    action.run(() => client.decideCorrection(complaint.id, correction.id, { decision, ...(note ? { note } : {}), expectedVersion: complaint.version }), t('corr.done'));
  };
  return (
    <div className="ct-subform" role="group" aria-labelledby={`ct-corr-${complaint.id}-heading`}>
      <h4 id={`ct-corr-${complaint.id}-heading`} className="ct-h4">{t('corr.title')}</h4>
      {open.map((c) => {
        const value = c.field === 'category' ? labelFor(t, 'category', c.proposedCategory) : c.field === 'ward' ? c.proposedWardId : '';
        const id = `ct-corr-${complaint.id}-${c.id}-note`;
        return (
          <div key={c.id} className="ct-correction">
            {c.field !== 'details' ? <p className="ct-tight">{t('corr.proposal', { field: t(`correction.field.${c.field}`), value })}</p> : null}
            {c.text ? <p className="ct-tight" dir="auto">{t('corr.details', { text: c.text })}</p> : null}
            <NoteField id={id} label={t('corr.note')} value={notes[c.id] || ''} onChange={(v) => setNotes((prev) => ({ ...prev, [c.id]: v }))} error={action.errors[`note-${c.id}`] || action.errors.note} required={false} rows={2} />
            <div className="ct-actions">
              <button type="button" className="btn btn-primary ct-button" disabled={action.busy} onClick={() => decide(c, 'accept')}>{t('corr.accept')}</button>
              <button type="button" className="btn btn-secondary ct-button" disabled={action.busy} onClick={() => decide(c, 'decline')}>{t('corr.decline')}</button>
            </div>
          </div>
        );
      })}
      {action.message ? <Notice tone={action.message.tone} live>{action.message.text}</Notice> : null}
    </div>
  );
}

function DepartmentActionForm({ complaint, config, client, t, onUpdated }) {
  const options = complaint.available.department;
  const [actionName, setActionName] = useState(options[0]);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const action = useAction(t, onUpdated);
  const base = `ct-dept-${complaint.id}`;
  const codes = config.departmentActions[actionName] || [];
  const noteRequired = ['RETURN_FOR_INFO', 'RESOLVE', 'REJECT'].includes(actionName);

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    if (actionName !== 'START_WORK' && !reasonCode) found.reasonCode = t('field.invalid_choice');
    if (noteRequired && note.trim().length < 5) found.note = t('field.too_short');
    if (Object.keys(found).length) {
      action.setErrors(found);
      return;
    }
    const body = { action: actionName, expectedVersion: complaint.version, ...(reasonCode ? { reasonCode } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    if (await action.run(() => client.departmentAction(complaint.id, body), t('deptAction.done'))) {
      setNote('');
      setReasonCode('');
    }
  };

  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('deptAction.title')}</h4>
      <div className="ct-grid-2">
        <div className="ct-field">
          <label htmlFor={`${base}-action`}>{t('deptAction.action')}</label>
          <select id={`${base}-action`} value={actionName} onChange={(e) => { setActionName(e.target.value); setReasonCode(''); }}>
            {options.map((a) => <option key={a} value={a}>{labelFor(t, 'action', a)}</option>)}
          </select>
        </div>
        <div className="ct-field">
          <label htmlFor={`${base}-reasonCode`}>{t('deptAction.reason')}</label>
          <select id={`${base}-reasonCode`} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} aria-invalid={action.errors.reasonCode ? true : undefined} aria-describedby={action.errors.reasonCode ? `${base}-reasonCode-error` : undefined}>
            <option value="">{t('review.choose')}</option>
            {codes.map((c) => <option key={c} value={c}>{labelFor(t, 'reasonCode', c)}</option>)}
          </select>
          <FieldMessage id={`${base}-reasonCode-error`} message={action.errors.reasonCode} />
        </div>
      </div>
      <NoteField id={`${base}-note`} label={t('deptAction.note')} value={note} onChange={setNote} error={action.errors.note} required={noteRequired} />
      {action.message ? <Notice tone={action.message.tone} live>{action.message.text}</Notice> : null}
      <button type="submit" className="btn btn-primary ct-button" disabled={action.busy}>{t('deptAction.submit')}</button>
    </form>
  );
}

function AppealDecisionForm({ complaint, client, t, onUpdated }) {
  const [outcome, setOutcome] = useState('uphold');
  const [note, setNote] = useState('');
  const action = useAction(t, onUpdated);
  const base = `ct-appeal-decision-${complaint.id}`;
  const submit = async (event) => {
    event.preventDefault();
    if (note.trim().length < 10) {
      action.setErrors({ note: t('field.too_short') });
      return;
    }
    if (await action.run(() => client.decideAppeal(complaint.id, { outcome, note: note.trim(), expectedVersion: complaint.version }), t('appealDecision.done'))) setNote('');
  };
  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('appealDecision.title')}</h4>
      <p className="ct-tight"><span className="ct-strong">{t('appealDecision.grounds')}:</span> <span dir="auto">{complaint.appeal.grounds || t('mine.erased')}</span></p>
      <fieldset className="ct-fieldset">
        <legend>{t('review.decision')}</legend>
        <div className="ct-choices">
          {['uphold', 'overturn'].map((o) => (
            <label key={o} className="ct-choice">
              <input type="radio" name={`${base}-outcome`} value={o} checked={outcome === o} onChange={() => setOutcome(o)} />
              <span>{t(`appealDecision.${o}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <NoteField id={`${base}-note`} label={t('appealDecision.note')} value={note} onChange={setNote} error={action.errors.note} />
      {action.message ? <Notice tone={action.message.tone} live>{action.message.text}</Notice> : null}
      <button type="submit" className="btn btn-primary ct-button" disabled={action.busy}>{t('appealDecision.submit')}</button>
    </form>
  );
}

function CloseForm({ complaint, client, t, onUpdated }) {
  const [reason, setReason] = useState('');
  const action = useAction(t, onUpdated);
  const base = `ct-close-${complaint.id}`;
  const submit = async (event) => {
    event.preventDefault();
    if (reason.trim().length < 10) {
      action.setErrors({ reason: t('field.too_short') });
      return;
    }
    if (await action.run(() => client.close(complaint.id, { reason: reason.trim(), expectedVersion: complaint.version }), t('closeForm.done'))) setReason('');
  };
  return (
    <form onSubmit={submit} noValidate className="ct-subform" aria-labelledby={`${base}-heading`}>
      <h4 id={`${base}-heading`} className="ct-h4">{t('closeForm.title')}</h4>
      <NoteField id={`${base}-reason`} label={t('closeForm.reason')} value={reason} onChange={setReason} error={action.errors.reason} />
      {action.message ? <Notice tone={action.message.tone} live>{action.message.text}</Notice> : null}
      <button type="submit" className="btn btn-primary ct-button" disabled={action.busy}>{t('closeForm.submit')}</button>
    </form>
  );
}

function RuleLine({ rule, t, language }) {
  if (!rule) return null;
  return (
    <span>
      {t('detail.rule', { source: rule.source, jurisdiction: rule.ruleJurisdiction, date: formatDay(rule.lastVerifiedAt, language) })}
      {rule.appliesToArea ? '' : ` ${t('detail.ruleNotForArea')}`}
    </span>
  );
}

export default function StaffComplaintDetail({ complaint, config, client, t, language, onUpdated, onClose }) {
  const heading = useRef(null);
  const [notice, setNotice] = useState('');
  const updated = (next, text) => {
    setNotice(text || '');
    onUpdated(next);
  };
  const c = complaint;
  const s = c.triage.suggestion;
  const usable = s && s.confidence > 0;
  const appealOpen = c.status === 'appealed' && c.appeal && c.appeal.status === 'open';
  const appealable = ['rejected', 'resolved', 'rejected_by_department'].includes(c.status);
  const stateKey = `${c.id}-${c.version}`;

  useEffect(() => {
    if (heading.current) heading.current.focus();
  }, [c.id]);

  return (
    <article className="ct-panel ct-detail" aria-labelledby="ct-detail-heading">
      <div className="ct-detail__head">
        <h3 id="ct-detail-heading" ref={heading} tabIndex={-1} className="ct-h3">{t('detail.title', { id: c.id })}</h3>
        <button type="button" className="btn btn-secondary ct-button" onClick={onClose}>
          <X size={16} aria-hidden="true" /> {t('detail.close')}
        </button>
      </div>
      {c.ownedByYou ? <Notice tone="warn">{t('detail.ownComplaint')}</Notice> : null}

      <Facts
        items={[
          { label: t('col.status'), value: labelFor(t, 'status', c.status) },
          { label: t('col.urgency'), value: `${labelFor(t, 'urgency', c.urgency)}${c.urgencySources.length ? ` (${c.urgencySources.map((x) => labelFor(t, 'source', x)).join(' ')})` : ''}` },
          { label: t('col.ward'), value: c.wardId || t('form.wardUnknown') },
          { label: t('detail.queue'), value: c.triage.queue },
          { label: t('col.filed'), value: formatWhen(c.createdAt, language) },
          { label: t('mine.stage'), value: c.grievance ? t('detail.grievance', { stage: labelFor(t, 'stage', c.grievance.stage), date: formatWhen(c.grievance.dueAt, language) }) : '' },
          { label: t('detail.overdue'), value: c.grievance && c.grievance.overdue ? t('yes') : '' },
          { label: t('mine.department'), value: c.routing ? `${labelFor(t, 'category', c.routing.category)} → ${labelFor(t, 'dept', c.routing.department)}` : '' },
        ]}
      />
      {c.review.requiredRole === 'supervisor' && c.status === 'awaiting_review' ? <p className="ct-warn-text">{t('detail.requiredRole', { role: labelFor(t, 'role', 'supervisor') })}</p> : null}
      {c.review.reopenedByAppeal ? <p className="ct-help">{t('detail.reopened')}</p> : null}

      <h4 className="ct-h4">{t('detail.text')}</h4>
      {c.description.erased ? <p>{t('mine.erased')}</p> : <p className="ct-quote" dir="auto">{c.description.text}</p>}
      {c.description.additions.length ? (
        <ul className="ct-list">
          {c.description.additions.map((a, i) => <li key={`${a.at}-${i}`} dir="auto">{a.text === null ? t('mine.erased') : a.text}</li>)}
        </ul>
      ) : null}

      <h4 className="ct-h4">{t('detail.form')}</h4>
      <Facts
        items={[
          { label: t('detail.citizenCategory'), value: labelFor(t, 'category', c.form.citizenCategory) },
          { label: t('detail.landmark'), value: labelFor(t, 'landmark', c.form.landmarkType) },
          { label: t('detail.started'), value: labelFor(t, 'started', c.form.startedWhen) },
          { label: t('detail.danger'), value: c.form.danger ? t('yes') : t('no') },
          { label: t('form.notifyLanguage'), value: COMPLAINT_UI_LANGUAGES.find((l) => l.code === c.form.notifyLanguage)?.label || c.form.notifyLanguage },
        ]}
      />

      <h4 className="ct-h4">{t('detail.suggestion')}</h4>
      <p className="ct-help">
        {t('detail.classifier', { source: c.classifier && c.classifier.mode === 'model' ? t('classifier.model', { version: c.classifier.modelVersion }) : t('classifier.keyword_rules') })}
      </p>
      {usable ? (
        <Facts
          items={[
            { label: t('review.category'), value: labelFor(t, 'category', s.category) },
            { label: t('detail.score'), value: scoreText(t, s) },
            { label: t('detail.department'), value: s.department ? labelFor(t, 'dept', s.department) : '' },
          ]}
        />
      ) : <p>{t('detail.noSuggestion')}</p>}
      {c.suggestedRule ? <p className="ct-help"><RuleLine rule={c.suggestedRule} t={t} language={language} /></p> : null}

      <h4 className="ct-h4">{t('detail.reasons')}</h4>
      <ul className="ct-list">
        {[...new Set(c.triage.reasons)].map((r) => <li key={r}><code>{r}</code>: {labelFor(t, 'reason', r)}</li>)}
      </ul>
      {c.triage.flags.length || c.flags.length ? (
        <p>
          <span className="ct-strong">{t('detail.flags')}:</span> {[...c.triage.flags, ...c.flags].map((f) => labelFor(t, 'flag', f)).join(', ')}
        </p>
      ) : null}
      <p className="ct-help">
        {t('detail.language', { script: c.triage.language.script || '-', candidates: c.triage.language.candidates.join(', ') || '-' })}
        {c.triage.language.note ? ` ${t('detail.languageShared')}` : ''}
      </p>
      <h4 className="ct-h4">{t('detail.rules')}</h4>
      {c.triage.rules.emergencyHits.length || c.triage.rules.statutoryCategories.length ? (
        <ul className="ct-list">
          {c.triage.rules.emergencyHits.length ? <li>{t('detail.emergency', { list: c.triage.rules.emergencyHits.join(', ') })}</li> : null}
          {c.triage.rules.statutoryCategories.length ? <li>{t('detail.statutory', { list: c.triage.rules.statutoryCategories.join(', ') })}</li> : null}
        </ul>
      ) : <p>{t('detail.noRules')}</p>}
      {c.triage.explanation && c.triage.explanation.length ? (
        <>
          <h4 className="ct-h4">{t('detail.features')}</h4>
          <ul className="ct-list">
            {c.triage.explanation.map((f) => <li key={f.feature} dir="auto">{f.feature} ({Math.round(f.weight * 100) / 100})</li>)}
          </ul>
        </>
      ) : null}

      <h4 className="ct-h4">{t('detail.routing')}</h4>
      {c.routingEvidence && c.routingEvidence.ranked.length ? (
        <ol className="ct-list">
          {c.routingEvidence.ranked.map((r) => (
            <li key={r.routingCategory}>
              <span className="ct-strong">{labelFor(t, 'category', r.category)}</span> ({r.department}, {r.phraseScore.toFixed(2)})
              <br />
              <span className="ct-help">{t('detail.phrases', { list: r.evidencePhrases.join(', ') || '-' })}</span>
              {r.rule ? <><br /><span className="ct-help"><RuleLine rule={r.rule} t={t} language={language} /></span></> : null}
            </li>
          ))}
        </ol>
      ) : <p>{t('detail.routingNone')}</p>}

      {c.review.decision || c.review.history.length || c.actionsLog.length ? (
        <>
          <h4 className="ct-h4">{t('detail.history')}</h4>
          <ul className="ct-list">
            {[...c.review.history, ...(c.review.decision ? [c.review.decision] : [])].map((d, i) => (
              <li key={`review-${i}`}>
                {formatWhen(d.at, language)}: {t(`review.${d.decision}`)} ({labelFor(t, 'role', d.role)}, {t(`detail.by.${d.by || 'other'}`)})
                {d.category ? ` – ${labelFor(t, 'category', d.category)} → ${labelFor(t, 'dept', d.department)}` : ''}
                {d.reasonCode ? ` – ${labelFor(t, 'reasonCode', d.reasonCode)}` : ''}
                {d.note ? <><br /><span className="ct-help" dir="auto">{d.note}</span></> : null}
              </li>
            ))}
            {c.actionsLog.map((a, i) => (
              <li key={`action-${i}`}>
                {formatWhen(a.at, language)}: {labelFor(t, 'action', a.action)} ({labelFor(t, 'role', a.role)}, {t(`detail.by.${a.by || 'other'}`)})
                {a.reasonCode ? ` – ${labelFor(t, 'reasonCode', a.reasonCode)}` : ''}
                {a.note ? <><br /><span className="ct-help" dir="auto">{a.note}</span></> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {notice ? <Notice tone="ok" live>{notice}</Notice> : null}
      {c.available.review.length ? <ReviewForm key={`review-${stateKey}`} complaint={c} config={config} client={client} t={t} onUpdated={updated} /> : null}
      {c.available.corrections ? <CorrectionDecisions key={`corr-${stateKey}`} complaint={c} client={client} t={t} onUpdated={updated} /> : null}
      {c.available.department.length ? <DepartmentActionForm key={`dept-${stateKey}`} complaint={c} config={config} client={client} t={t} onUpdated={updated} /> : null}
      {c.available.appeal ? <AppealDecisionForm key={`appeal-${stateKey}`} complaint={c} client={client} t={t} onUpdated={updated} /> : null}
      {appealOpen && !c.available.appeal && !c.ownedByYou && c.appeal.appealedDecisionBy === 'you' ? <Notice tone="info">{t('appealDecision.fourEyes')}</Notice> : null}
      {c.available.close ? <CloseForm key={`close-${stateKey}`} complaint={c} client={client} t={t} onUpdated={updated} /> : null}
      {appealable && !c.available.close && !c.ownedByYou && c.actions.appealUntil ? (
        <p className="ct-help">{t('closeForm.notYet', { date: formatDay(c.actions.appealUntil, language) })}</p>
      ) : null}
    </article>
  );
}
