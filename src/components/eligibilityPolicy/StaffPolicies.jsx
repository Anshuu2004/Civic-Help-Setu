/**
 * Rules and versions for staff (#2754): import the official rule sets as drafts, edit
 * a draft, send it for review, run its test cases, review it (a different person from
 * the author, with a source check), publish, withdraw and roll back. The server checks
 * every rule again; buttons only appear for steps the role may take.
 */
import { useCallback, useState } from 'react';
import { SourceLink } from './ExplanationTree.jsx';
import { detailList, errorMessage, formatDate, formatDateTime, usePolicyData, whoLabel } from './policyUiHelpers.js';

function ErrorBox({ error, t }) {
  if (!error) return null;
  const details = detailList(error);
  return (
    <div role="alert" className="epw-alert epw-alert--error">
      <p>{errorMessage(t, error)}</p>
      {details.length ? (
        <>
          <p>{t('version.errors')}</p>
          <ul>
            {details.map((d, i) => (
              <li key={i}>
                <code>{d.path || d.field || d.name || ''}</code> {d.code || (d.expected ? t('sim.mismatch', { name: d.name, expected: d.expected, actual: d.actual }) : '')}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Simulation({ sim, t }) {
  const results = sim.simulation?.results || [];
  const mismatches = sim.simulation?.mismatches || [];
  return (
    <div className="epw-card" aria-labelledby="epw-sim-title">
      <h4 id="epw-sim-title">{t('sim.title')}</h4>
      <p>{t('sim.passed', { count: results.length - mismatches.length, total: results.length })}</p>
      {mismatches.length ? (
        <ul>
          {mismatches.map((m) => (
            <li key={m.name}>{t('sim.mismatch', { name: m.name, expected: m.expected, actual: m.actual })}</li>
          ))}
        </ul>
      ) : null}
      {sim.simulation?.changed?.length ? <p>{t('sim.changed', { count: sim.simulation.changed.length })}</p> : null}
      {sim.conflicts?.length ? (
        <>
          <p>{t('sim.conflicts')}</p>
          <ul>
            {sim.conflicts.map((c, i) => (
              <li key={i}>
                <code>{c.code}</code> {c.severity || ''} {c.versions ? `v${c.versions.join(', v')}` : ''} {c.field || ''} {c.note || ''}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{t('sim.noConflicts')}</p>
      )}
      <p>{t('sim.citations', { cited: sim.citations?.cited ?? 0, criteria: sim.citations?.criteria ?? 0 })}</p>
    </div>
  );
}

function VersionDetail({ client, t, language, me, service, version, versions, onChanged, onClose }) {
  const load = useCallback(() => client.getVersion(service, version), [client, service, version]);
  const [reloadKey, setReloadKey] = useState(0);
  const state = usePolicyData(load, reloadKey);
  const v = state.data;
  const [text, setText] = useState(null);
  const [sim, setSim] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState('approve');
  const [reason, setReason] = useState('');
  const [sourcesChecked, setSourcesChecked] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [rb, setRb] = useState({ toVersion: '', effectiveFrom: '', reason: '' });
  const idBase = `epw-v-${service}-${version}`;

  async function act(work, message, { reload = true } = {}) {
    setBusy(true);
    setError(null);
    try {
      const res = await work();
      if (message !== null) onChanged(typeof message === 'function' ? message(res) : message);
      if (reload) {
        setText(null);
        setReloadKey((k) => k + 1);
      }
      return res;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (state.error) return <ErrorBox error={state.error} t={t} />;
  if (!v) return <p role="status">{t('loading')}</p>;

  const role = me?.role;
  const editable = role === 'author' && ['draft', 'changes_requested'].includes(v.status);
  const ownDraft = me?.ref && (v.authorRef === me.ref || v.lastEditedBy === me.ref);
  const packageText = text ?? JSON.stringify(v.package, null, 2);
  const criteria = v.provenance?.criteria || {};
  const leaves = Object.keys(criteria);
  const rollbackTargets = versions.filter((x) => x.version !== v.version && ['approved', 'withdrawn'].includes(x.status));

  async function save() {
    let pkg;
    try {
      pkg = JSON.parse(packageText);
    } catch {
      setError({ code: 'invalid_package', details: [{ path: 'json', code: t('version.badJson') }] });
      return;
    }
    await act(() => client.updateDraft(service, version, { package: pkg, expectedUpdatedAtMs: v.updatedAtMs }), t('version.saved'));
  }

  return (
    <div className="epw-card epw-version" aria-labelledby={`${idBase}-title`}>
      <div className="epw-row">
        <h3 id={`${idBase}-title`}>{t('version.title', { service: v.ruleSet.title, version: v.version })}</h3>
        <button type="button" className="epw-button" onClick={onClose}>
          {t('version.close')}
        </button>
      </div>
      <p>
        <strong>{t(`vstatus.${v.status}`)}</strong>
        {v.published ? ` (${t('policies.published')})` : ''} · {t(`verify.${v.provenance.verificationStatus}`)} · {v.jurisdictionLabel}
      </p>
      <p className="epw-help">
        {t('policies.author')}: {whoLabel(t, v.authorRef, me?.ref)}
        {v.approverRef ? ` · ${t('policies.approver')}: ${whoLabel(t, v.approverRef, me?.ref)}` : ''} · {t('policies.from')} {formatDate(v.ruleSet.effectiveFrom, language)}
        {v.ruleSet.effectiveTo ? ` · ${t('policies.to')} ${formatDate(v.ruleSet.effectiveTo, language)}` : ''}
      </p>

      <ErrorBox error={error} t={t} />

      <details className="epw-details">
        <summary>{t('version.criteria')}</summary>
        <ul className="epw-list">
          {leaves.map((id) => (
            <li key={id}>
              <code>{id}</code>
              <SourceLink citation={criteria[id]} t={t} />
            </li>
          ))}
        </ul>
      </details>

      {v.reviews?.length ? (
        <details className="epw-details">
          <summary>{t('version.reviews')}</summary>
          <ul>
            {v.reviews.map((r, i) => (
              <li key={i}>
                {t(`version.review.${r.decision}`)} · {whoLabel(t, r.reviewerRef, me?.ref)} · {formatDateTime(r.atMs, language)}: {r.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="epw-button-row">
        <button type="button" className="epw-button" disabled={busy} onClick={async () => setSim(await act(() => client.simulate(service, version), null, { reload: false }))}>
          {t('version.simulate')}
        </button>
        {role === 'author' ? (
          <button type="button" className="epw-button" disabled={busy} onClick={() => act(() => client.createDraft(service, { copyFrom: version }), (res) => t('version.copied', { version: res.version }))}>
            {t('version.copy')}
          </button>
        ) : null}
        {role === 'author' && v.status === 'draft' ? (
          <button type="button" className="epw-button epw-button--primary" disabled={busy} onClick={() => act(() => client.submit(service, version), t('version.submitted'))}>
            {t('version.submit')}
          </button>
        ) : null}
        {role === 'approver' && v.status === 'approved' && !v.published ? (
          <button type="button" className="epw-button epw-button--primary" disabled={busy} onClick={() => act(() => client.publish(service, version), t('version.published'))}>
            {t('version.publish')}
          </button>
        ) : null}
      </div>

      {sim ? <Simulation sim={sim} t={t} /> : null}

      {editable ? (
        <div className="epw-field">
          <label className="epw-label" htmlFor={`${idBase}-json`}>
            {t('version.editor')}
          </label>
          <p id={`${idBase}-json-help`} className="epw-help">
            {t('version.editorHelp')}
          </p>
          <textarea
            id={`${idBase}-json`}
            className="epw-input epw-code"
            rows={18}
            spellCheck={false}
            value={packageText}
            aria-describedby={`${idBase}-json-help`}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="button" className="epw-button epw-button--primary" disabled={busy} onClick={save}>
            {t('version.save')}
          </button>
        </div>
      ) : null}

      {role === 'approver' && v.status === 'in_review' ? (
        ownDraft ? (
          <p className="epw-alert epw-alert--warn">{t('review.ownDraft')}</p>
        ) : (
          <form
            className="epw-inline-form"
            aria-labelledby={`${idBase}-review`}
            onSubmit={(e) => {
              e.preventDefault();
              act(() => client.review(service, version, { decision, reason, sourcesChecked }), t('review.done')).then((res) => {
                if (res) setReason('');
              });
            }}
          >
            <h4 id={`${idBase}-review`}>{t('review.title')}</h4>
            <fieldset className="epw-fieldset">
              <legend className="epw-label">{t('review.decision')}</legend>
              <div className="epw-options">
                {['approve', 'request_changes'].map((d) => (
                  <label key={d} className="epw-option">
                    <input type="radio" name={`${idBase}-decision`} value={d} checked={decision === d} onChange={() => setDecision(d)} />
                    <span>{d === 'approve' ? t('review.approve') : t('review.requestChanges')}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="epw-label" htmlFor={`${idBase}-reason`}>
              {t('review.reason')}
            </label>
            <textarea id={`${idBase}-reason`} className="epw-input" rows={2} maxLength={500} value={reason} aria-describedby={`${idBase}-reason-help`} onChange={(e) => setReason(e.target.value)} />
            <p id={`${idBase}-reason-help`} className="epw-help">
              {t('review.reasonHelp')}
            </p>
            {decision === 'approve' && v.provenance.kind === 'official' ? (
              <label className="epw-option">
                <input type="checkbox" checked={sourcesChecked} onChange={(e) => setSourcesChecked(e.target.checked)} />
                <span>{t('review.sourcesChecked')}</span>
              </label>
            ) : null}
            <button type="submit" className="epw-button epw-button--primary" disabled={busy}>
              {t('review.send')}
            </button>
          </form>
        )
      ) : null}

      {role === 'approver' && v.status === 'approved' ? (
        <form
          className="epw-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => client.withdraw(service, version, { reason: withdrawReason }), t('version.withdrawn'));
          }}
        >
          <label className="epw-label" htmlFor={`${idBase}-withdraw`}>
            {t('withdraw.reason')}
          </label>
          <textarea id={`${idBase}-withdraw`} className="epw-input" rows={2} maxLength={500} value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} />
          <button type="submit" className="epw-button epw-button--danger" disabled={busy}>
            {t('version.withdraw')}
          </button>
        </form>
      ) : null}

      {role === 'approver' && rollbackTargets.length ? (
        <form
          className="epw-inline-form"
          aria-labelledby={`${idBase}-rb`}
          onSubmit={(e) => {
            e.preventDefault();
            act(() => client.rollback(service, { toVersion: Number(rb.toVersion), effectiveFrom: rb.effectiveFrom || undefined, reason: rb.reason }), (res) => t('rollback.done', { version: res.version }));
          }}
        >
          <h4 id={`${idBase}-rb`}>{t('rollback.title')}</h4>
          <p className="epw-help">{t('rollback.help')}</p>
          <label className="epw-label" htmlFor={`${idBase}-rb-to`}>
            {t('rollback.to')}
          </label>
          <select id={`${idBase}-rb-to`} className="epw-input" value={rb.toVersion} onChange={(e) => setRb({ ...rb, toVersion: e.target.value })}>
            <option value="">-</option>
            {rollbackTargets.map((x) => (
              <option key={x.version} value={x.version}>
                {x.version} ({t(`vstatus.${x.status}`)})
              </option>
            ))}
          </select>
          <label className="epw-label" htmlFor={`${idBase}-rb-from`}>
            {t('rollback.from')}
          </label>
          <input id={`${idBase}-rb-from`} className="epw-input" type="date" value={rb.effectiveFrom} onChange={(e) => setRb({ ...rb, effectiveFrom: e.target.value })} />
          <label className="epw-label" htmlFor={`${idBase}-rb-reason`}>
            {t('rollback.reason')}
          </label>
          <textarea id={`${idBase}-rb-reason`} className="epw-input" rows={2} maxLength={500} value={rb.reason} onChange={(e) => setRb({ ...rb, reason: e.target.value })} />
          <button type="submit" className="epw-button" disabled={busy || !rb.toVersion}>
            {t('rollback.send')}
          </button>
        </form>
      ) : null}
    </div>
  );
}

export default function StaffPolicies({ client, t, language, me, refreshKey, onChanged, headingId }) {
  const load = useCallback(() => client.listPolicies(), [client]);
  const state = usePolicyData(load, refreshKey);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const services = state.data?.services || [];

  async function importOfficial() {
    setBusy(true);
    setError(null);
    try {
      const res = await client.importOfficial();
      onChanged(t('policies.imported', { count: res.created.length, skipped: res.skipped.length }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {me?.role === 'author' ? (
        <button type="button" className="epw-button epw-button--primary" disabled={busy} onClick={importOfficial}>
          {t('policies.import')}
        </button>
      ) : null}
      <ErrorBox error={error || state.error} t={t} />
      {state.loading && !state.data ? <p role="status">{t('loading')}</p> : null}
      {state.data && !services.length ? <p>{t('policies.none')}</p> : null}
      {services.map((s) => (
        <div key={s.service} className="epw-card">
          <h3>{s.title}</h3>
          <p className="epw-help">
            <code>{s.service}</code> · {s.jurisdictionKey === 'national' ? t('area.all') : s.jurisdictionKey}
          </p>
          <div className="epw-table-wrap">
            <table className="epw-table" aria-labelledby={headingId}>
              <caption className="epw-visually-hidden">{s.title}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('policies.version')}</th>
                  <th scope="col">{t('policies.status')}</th>
                  <th scope="col">{t('policies.from')}</th>
                  <th scope="col">{t('policies.to')}</th>
                  <th scope="col">{t('policies.check')}</th>
                  <th scope="col">{t('policies.author')}</th>
                  <th scope="col">{t('policies.approver')}</th>
                  <th scope="col">
                    <span className="epw-visually-hidden">{t('policies.open')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.versions.map((v) => (
                  <tr key={v.version}>
                    <th scope="row">{v.version}</th>
                    <td>
                      {t(`vstatus.${v.status}`)}
                      {v.published ? ` (${t('policies.published')})` : ''}
                    </td>
                    <td>{formatDate(v.effectiveFrom, language)}</td>
                    <td>{v.effectiveTo ? formatDate(v.effectiveTo, language) : '-'}</td>
                    <td>{t(`verify.${v.verificationStatus}`)}</td>
                    <td>{whoLabel(t, v.authorRef, me?.ref)}</td>
                    <td>{v.approverRef ? whoLabel(t, v.approverRef, me?.ref) : '-'}</td>
                    <td>
                      <button
                        type="button"
                        className="epw-button"
                        aria-label={`${t('policies.open')}: ${s.title} ${t('policies.version')} ${v.version}`}
                        onClick={() => setOpen({ service: s.service, version: v.version })}
                      >
                        {t('policies.open')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {open && open.service === s.service ? (
            <VersionDetail
              key={`${open.service}-${open.version}`}
              client={client}
              t={t}
              language={language}
              me={me}
              service={open.service}
              version={open.version}
              versions={s.versions}
              onChanged={onChanged}
              onClose={() => setOpen(null)}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
