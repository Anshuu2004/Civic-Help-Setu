/**
 * Officer queue (#2754): requests in the officer's area by status, the answers and the
 * advice from the rules, and the human decision. The advice is one input only; the
 * officer may decide otherwise and must give a reason. A review (appeal) is answered by
 * a different officer.
 */
import { useCallback, useState } from 'react';
import { CASE_STATUSES, localisePolicy } from '../../services/eligibilityPolicyWorkflowService.js';
import ExplanationTree from './ExplanationTree.jsx';
import { errorMessage, formatDateTime, usePolicyData } from './policyUiHelpers.js';

function answerText(q, value, t) {
  if (value === undefined || value === null) return t('status.missing');
  if (!q) return String(value);
  if (q.kind === 'boolean') return value ? t('form.yes') : t('form.no');
  if (q.kind === 'choice') return q.options.find((o) => o.value === value)?.label || String(value);
  return String(value);
}

function CaseRow({ c, client, t, language, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const idBase = `epw-sc-${c.caseId}`;

  async function open() {
    setError(null);
    try {
      setDetail(detail ? null : await client.getCase(c.caseId));
    } catch (err) {
      setError(err);
    }
  }

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (c.status === 'appealed') {
        await client.resolveAppeal(c.caseId, { outcome: decision, reason });
        onChanged(t('resolve.done'));
      } else {
        await client.decide(c.caseId, { decision, reason });
        onChanged(t('decision.done'));
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const latest = detail?.latest || c.latest;
  const policy = detail?.policy;
  const local = policy ? localisePolicy(policy.ruleSet, policy.provenance, language) : null;
  const choices = c.status === 'appealed' ? ['upheld', 'overturned'] : ['approved', 'denied', 'more_information'];
  const canAct = ['awaiting_decision', 'appealed'].includes(c.status);

  return (
    <li className="epw-card">
      <h4 id={`${idBase}-title`}>
        {c.service} · {c.state}
      </h4>
      <p>
        <strong>{t(`case.status.${c.status}`)}</strong> · {formatDateTime(c.updatedAtMs, language)}
      </p>
      {latest ? <p>{t('cases.adviceIs', { outcome: t(`outcome.${latest.outcome}`) })}</p> : null}
      {c.decision ? (
        <p>
          {t(`case.decision.${c.decision.decision}`)} {c.decision.reason ? t('case.reason', { reason: c.decision.reason }) : ''}
        </p>
      ) : null}
      {c.appeal ? <p>{t('case.appealReason')} {c.appeal.reason}</p> : null}
      <p className="epw-help">{t('cases.citizen', { ref: c.citizenRef })}</p>
      <button type="button" className="epw-button" aria-expanded={Boolean(detail)} aria-controls={`${idBase}-detail`} onClick={open}>
        {t('result.title')}
      </button>
      <div id={`${idBase}-detail`} hidden={!detail}>
        {detail && latest && local ? (
          <>
            <h5>{t('cases.answers')}</h5>
            <dl className="epw-answers">
              {(policy.requiredFields || []).map((field) => (
                <div key={field}>
                  <dt>{local.questions[field]?.label || field}</dt>
                  <dd>{answerText(local.questions[field], latest.answers?.[field], t)}</dd>
                </div>
              ))}
            </dl>
            <h5>{t('cases.documents')}</h5>
            <ul>
              {(latest.documents || []).map((d) => (
                <li key={d.id}>
                  {local.documents.find((x) => x.id === d.id)?.label || d.id}: {d.have ? t('docs.have') : t('docs.missing')}
                </li>
              ))}
            </ul>
            {latest.note ? <p>{t('form.note')}: {latest.note}</p> : null}
            <ExplanationTree tree={detail.tree} criteriaText={local.criteria} citations={policy.provenance.criteria || {}} t={t} headingId={`${idBase}-tree`} />
          </>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, error)}
        </p>
      ) : null}

      {canAct ? (
        <form className="epw-inline-form" aria-labelledby={`${idBase}-form`} onSubmit={send}>
          <h5 id={`${idBase}-form`}>{c.status === 'appealed' ? t('resolve.title') : t('decision.title')}</h5>
          <p className="epw-help">{c.status === 'appealed' ? t('resolve.help') : t('decision.help')}</p>
          <fieldset className="epw-fieldset">
            <legend className="epw-label">{t('review.decision')}</legend>
            <div className="epw-options">
              {choices.map((d) => (
                <label key={d} className="epw-option">
                  <input type="radio" name={`${idBase}-d`} value={d} checked={decision === d} onChange={() => setDecision(d)} />
                  <span>{c.status === 'appealed' ? t(`resolve.${d}`) : t(`decision.${d}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="epw-label" htmlFor={`${idBase}-reason`}>
            {t('decision.reason')}
          </label>
          <textarea id={`${idBase}-reason`} className="epw-input" rows={2} maxLength={500} value={reason} aria-describedby={`${idBase}-reason-help`} onChange={(e) => setReason(e.target.value)} />
          <p id={`${idBase}-reason-help`} className="epw-help">
            {t('review.reasonHelp')}
          </p>
          <button type="submit" className="epw-button epw-button--primary" disabled={busy || !decision}>
            {c.status === 'appealed' ? t('resolve.send') : t('decision.send')}
          </button>
        </form>
      ) : null}
    </li>
  );
}

export default function StaffCases({ client, t, language, refreshKey, onChanged, headingId }) {
  const [status, setStatus] = useState('awaiting_decision');
  const load = useCallback(() => client.listCases(status), [client, status]);
  const state = usePolicyData(load, refreshKey);
  const cases = state.data?.cases || [];
  return (
    <div>
      <label className="epw-label epw-label--inline" htmlFor="epw-case-status">
        {t('cases.filter')}
        <select id="epw-case-status" className="epw-input" value={status} onChange={(e) => setStatus(e.target.value)}>
          {CASE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`case.status.${s}`)}
            </option>
          ))}
        </select>
      </label>
      {state.error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, state.error)}
        </p>
      ) : null}
      {state.loading && !state.data ? <p role="status">{t('loading')}</p> : null}
      {state.data && !cases.length ? <p>{t('cases.empty')}</p> : null}
      {cases.length ? (
        <ul className="epw-list" aria-labelledby={headingId}>
          {cases.map((c) => (
            <CaseRow key={`${c.caseId}-${c.updatedAtMs}`} c={c} client={client} t={t} language={language} onChanged={onChanged} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
