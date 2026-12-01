import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { actorLabel, can } from '../../services/accessControl';
import { getAllServices } from '../../services/serviceCatalog';
import {
  BATCH_STATUS_LABELS, BULK_FIELDS, MAX_BULK_RECORDS, OPERATION_LABELS, VALUE_MAX,
  applyBulkEdit, canApply, decideBulkEdit, discardBulkEdit, listBulkEdits, previewBulkEdit, proposeBulkEdit, reviewerCanDecide, rollbackBulkEdit,
} from '../../services/catalogBulkEditService';
import { HIGH_IMPACT_FIELDS, REASON_MAX, SOURCE_REFERENCE_MAX } from '../../data/reviewPolicy';
import './CatalogBulkEditPanel.css';

const ENTRY_LABEL = {
  change: 'Will change',
  unchanged: 'No change needed',
  invalid: 'Skipped: would fail validation',
  archived: 'Skipped: archived',
  missing: 'Skipped: no longer exists',
};
const COUNTS = [['change', 'Will change'], ['unchanged', 'No change needed'], ['invalid', 'Would fail validation'], ['archived', 'Archived'], ['missing', 'No longer exist']];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const formatTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};
const Heading = ({ level, children, ...rest }) => createElement(`h${Math.min(Math.max(level, 1), 6)}`, rest, children);
const Control = ({ id, label, children }) => (
  <div className="cbe-control">
    <label htmlFor={id} className="cbe-label">{label}</label>
    {children}
  </div>
);

const loadServices = () => getAllServices().map((s) => ({ id: s.id, name: s.name, category: s.category }));
const loadBatches = () => {
  try {
    return listBulkEdits();
  } catch {
    return [];
  }
};

// A list change shows only the items added or removed; a text change shows the old and the new text.
const Cell = ({ changes, side }) => {
  if (changes.length === 0) return <span className="sdp-empty">No change</span>;
  return changes.map((c) => {
    const isList = c.addedItems.length > 0 || c.removedItems.length > 0;
    const lines = side === 'before'
      ? (isList ? c.removedItems.map((l) => `Removed: ${l}`) : c.before)
      : (isList ? c.addedItems.map((l) => `Added: ${l}`) : c.after);
    return (
      <div key={c.key}>
        {changes.length > 1 && <strong>{c.label}</strong>}
        {lines.length === 0
          ? <span className="sdp-empty">{side === 'before' ? 'Nothing removed' : 'Not set'}</span>
          : <ul className="sdp-lines">{lines.map((line, i) => <li key={`${i}:${line}`}>{line}</li>)}</ul>}
      </div>
    );
  });
};

/** One row per guide: what happens to it and the exact before and after, written out rather than coloured. */
export const ChangeTable = ({ entries, caption, beforeLabel = 'Now', afterLabel = 'After the edit' }) => (
  <div className="cmp-table-wrap" role="region" aria-label={caption} tabIndex={0}>
    <table className="cmp-table">
      <caption>{caption}</caption>
      <thead>
        <tr><th scope="col">Guide</th><th scope="col">Result</th><th scope="col">{beforeLabel}</th><th scope="col">{afterLabel}</th></tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <th scope="row">{e.name}</th>
            <td>
              {ENTRY_LABEL[e.status] ?? e.status}
              {e.problems.length > 0 && <ul className="sdp-lines">{e.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              {e.openDraft && <p className="cmp-hint">Has an open draft. Publishing it later will show this edit as a newer change.</p>}
            </td>
            <td><Cell changes={e.changes} side="before" /></td>
            <td><Cell changes={e.changes} side="after" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Counts and the per-guide table of a dry run. Nothing in it has been written. */
export const PreviewReport = ({ plan }) => (
  <div className="cmp-report">
    <dl className="cmp-counts" aria-label="Preview result">
      {COUNTS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{plan.counts[key]}</dd></div>)}
    </dl>
    <ChangeTable entries={plan.entries} caption="Exact changes, guide by guide" />
  </div>
);

/** A confirmation step. Focus moves to the confirm button when it opens, so keyboard users land on it. */
const Confirm = ({ label, children, confirmText, onConfirm, onCancel, cancelText = 'Not yet', submit = false, extra = null }) => {
  const button = useRef(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div className="cmp-confirm" role="group" aria-label={label}>
      <p>{children}</p>
      <button ref={button} type={submit ? 'submit' : 'button'} className="btn btn-primary cmp-btn" onClick={submit ? undefined : onConfirm}>{confirmText}</button>
      {extra}
      <button type="button" className="btn btn-secondary cmp-btn" onClick={onCancel}>{cancelText}</button>
    </div>
  );
};

const BatchItem = ({ batch, viewer, mayReview, headingLevel, onDone, onError }) => {
  const [decisionReason, setDecisionReason] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const { approval, applied, rolledBack } = batch;
  const decision = reviewerCanDecide(batch, viewer);
  const gate = canApply(batch);

  const act = (fn, done) => {
    try {
      const result = fn();
      setConfirm(null);
      setConflicts([]);
      onDone(done(result));
    } catch (err) {
      setConflicts(confirm === 'rollback' && Array.isArray(err.conflicts) ? err.conflicts : []);
      onError(err.message);
    }
  };
  const decide = (choice, done) => act(() => decideBulkEdit(batch.batchId, choice, { reason: decisionReason }), () => done);
  const rollback = (keepEditedSince) => act(
    () => rollbackBulkEdit(batch.batchId, { confirm: true, keepEditedSince }),
    (r) => `Rolled back ${plural(r.restored, 'guide')}.${r.kept.length ? ` Kept ${plural(r.kept.length, 'guide')} edited since.` : ''}`
  );

  return (
    <li className="cmp-snapshot cbe-batch">
      <div className="cmp-snapshot__main">
        <Heading level={headingLevel} className="cmp-snapshot__name cbe-batch__title">{batch.summary}</Heading>
        <p className="cmp-snapshot__meta">
          {BATCH_STATUS_LABELS[batch.status] ?? batch.status} · {plural(batch.counts.change, 'guide')} · proposed by {batch.proposedBy}, {formatTime(batch.proposedAt)}
        </p>
        <dl className="sdp-facts cbe-facts">
          <dt>Reason</dt><dd>{batch.reason}</dd>
          {batch.sourceReference && <><dt>Source</dt><dd>{batch.sourceReference}</dd></>}
          {batch.approvalRequired && <><dt>Needs approval</dt><dd>{batch.approvalReasons.join(' ')}</dd></>}
          {approval && (
            <>
              <dt>{approval.decision === 'approved' ? 'Approved by' : 'Returned by'}</dt>
              <dd>
                {approval.by}, {formatTime(approval.at)}: {approval.reason}
                {approval.expiresAt && batch.status === 'ready' ? ` (valid until ${formatTime(approval.expiresAt)})` : ''}
              </dd>
            </>
          )}
          {applied && <><dt>Applied by</dt><dd>{applied.by}, {formatTime(applied.at)}</dd></>}
          {rolledBack && (
            <>
              <dt>Rolled back by</dt>
              <dd>
                {rolledBack.by}, {formatTime(rolledBack.at)}
                {rolledBack.kept.length > 0 && `. Kept edited since: ${rolledBack.kept.map((k) => k.name).join(', ')}`}
              </dd>
            </>
          )}
        </dl>
        <details className="cbe-details">
          <summary>Exact changes ({plural(batch.entries.length, 'guide')})</summary>
          <ChangeTable entries={batch.entries} caption={`Changes in batch ${batch.batchId}`} beforeLabel="Before" afterLabel="After" />
        </details>
      </div>

      <div className="cbe-batch__actions">
        {batch.status === 'awaiting-approval' && (mayReview && decision.allowed ? (
          <Control id={`cbe-decision-${batch.batchId}`} label="Reason for your decision (required)">
            <textarea id={`cbe-decision-${batch.batchId}`} className="input-field" rows={2} maxLength={REASON_MAX} aria-required="true"
              value={decisionReason} onChange={(e) => setDecisionReason(e.target.value)} />
            <div className="cmp-actions">
              <button type="button" className="btn btn-primary cmp-btn" onClick={() => decide('approved', 'Batch approved. It can now be applied.')}>Approve</button>
              <button type="button" className="btn btn-secondary cmp-btn" onClick={() => decide('returned', 'Batch returned. Nothing was changed.')}>Return</button>
            </div>
          </Control>
        ) : (
          <p className="cmp-hint">{mayReview ? decision.why : 'Another admin must approve this batch.'}</p>
        ))}

        {batch.status === 'ready' && !gate.allowed && <p className="cmp-hint">{gate.why}</p>}
        {batch.status === 'ready' && gate.allowed && (confirm === 'apply' ? (
          <Confirm label={`Confirm applying ${batch.batchId}`} confirmText="Confirm and apply" onCancel={() => setConfirm(null)}
            onConfirm={() => act(() => applyBulkEdit(batch.batchId, { confirm: true }), (r) => `Changed ${plural(r.changed, 'guide')}. ${r.skipped} skipped. It can be rolled back here.`)}>
            <strong>Change {plural(batch.counts.change, 'guide')} now?</strong> If any of them changed since the batch was proposed, nothing is written.
          </Confirm>
        ) : (
          <button type="button" className="btn btn-primary cmp-btn" onClick={() => setConfirm('apply')}>Apply…</button>
        ))}

        {batch.status === 'applied' && (confirm === 'rollback' ? (
          <Confirm label={`Confirm rollback of ${batch.batchId}`} confirmText="Confirm rollback" cancelText="Keep current" onCancel={() => setConfirm(null)}
            onConfirm={() => rollback(false)}
            extra={conflicts.length > 0 && (
              <button type="button" className="btn btn-secondary cmp-btn" onClick={() => rollback(true)}>
                Roll back only the other {plural(applied.records.length - conflicts.length, 'guide')}
              </button>
            )}>
            <strong>Put {plural(applied.records.length, 'guide')} back as they were before this edit?</strong> A guide edited since is never overwritten.
          </Confirm>
        ) : (
          <button type="button" className="btn btn-secondary cmp-btn" onClick={() => setConfirm('rollback')}>Roll back…</button>
        ))}

        {batch.status !== 'applied' && (
          <button type="button" className="btn btn-secondary cmp-btn"
            onClick={() => act(() => discardBulkEdit(batch.batchId), () => 'Batch discarded. The catalogue was not changed.')}>
            Discard batch
          </button>
        )}
      </div>
    </li>
  );
};

/**
 * Admin screen for changing one field across many service guides. Nothing is written until the admin has seen the
 * exact changes, given a reason and confirmed; high-impact or large batches also need a second admin. Every applied
 * batch can be rolled back. The rules are enforced in catalogBulkEditService.js. Docs: docs/CATALOG_BULK_EDIT.md
 */
export default function CatalogBulkEditPanel({ onChanged = () => {}, headingLevel = 3 }) {
  const allowed = can('services.bulkEdit');
  const mayReview = can('services.review');
  const viewer = actorLabel('');
  const [services, setServices] = useState(loadServices);
  const [batches, setBatches] = useState(loadBatches);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [field, setField] = useState(BULK_FIELDS[0].key);
  const [operation, setOperation] = useState(BULK_FIELDS[0].operations[0]);
  const [value, setValue] = useState('');
  const [find, setFind] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const previewHeading = useRef(null);

  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? services.filter((s) => `${s.name} ${s.category}`.toLowerCase().includes(q)) : services;
  }, [services, query]);

  const def = BULK_FIELDS.find((f) => f.key === field);
  const impact = HIGH_IMPACT_FIELDS.find((f) => f.key === field);
  const sub = headingLevel + 1;
  const title = <Heading level={headingLevel} id="cbe-title" className="cmp-title">Bulk edit service guides</Heading>;

  if (!allowed) {
    return (
      <section className="cmp" aria-labelledby="cbe-title">
        {title}
        <p className="cmp-hint">Only admins can make bulk edits.</p>
      </section>
    );
  }

  // Any change to the selection or to the edit makes the shown preview stale.
  const stale = (setter) => (next) => {
    setter(next);
    setPreview(null);
    setConfirming(false);
  };
  const toggle = (id) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    stale(setSelected)(next);
  };
  const chooseField = (key) => {
    stale(setField)(key);
    setOperation(BULK_FIELDS.find((f) => f.key === key).operations[0]);
    setValue('');
    setFind('');
    setReplaceWith('');
  };
  const refresh = () => {
    setServices(loadServices());
    setBatches(loadBatches());
    onChanged();
  };
  const report = (text, isError = false) => {
    setMessage(isError ? '' : text);
    setError(isError ? text : '');
  };
  const edit = () => ({ serviceIds: [...selected], field, operation, value, find, replaceWith });

  const doPreview = (event) => {
    event.preventDefault();
    try {
      const plan = previewBulkEdit(edit());
      setPreview(plan);
      setConfirming(false);
      report(`Preview ready. Nothing was changed. ${plural(plan.counts.change, 'guide')} would change.`);
    } catch (err) {
      setPreview(null);
      report(err.message, true);
    }
  };

  // Saves the batch, then applies it at once when no second admin is needed (the admin has confirmed).
  const doPropose = (event) => {
    event.preventDefault();
    if (!preview.approvalRequired && !confirming) return;
    let batch;
    try {
      batch = proposeBulkEdit({ ...edit(), reason, sourceReference, expectedFingerprint: preview.fingerprint });
    } catch (err) {
      report(err.message, true);
      return;
    }
    setPreview(null);
    setConfirming(false);
    setReason('');
    setSourceReference('');
    setSelected(new Set());
    if (batch.status === 'ready') {
      try {
        const r = applyBulkEdit(batch.batchId, { confirm: true });
        report(`Changed ${plural(r.changed, 'guide')}. ${r.skipped} skipped. The batch can be rolled back under Batches.`);
      } catch (err) {
        report(err.message, true);
      }
    } else {
      report('Batch saved. Another admin must approve it under Batches before it can be applied.');
    }
    refresh();
  };

  return (
    <section className="cmp cbe" aria-labelledby="cbe-title">
      {title}
      <p className="cmp-intro">
        Change one field across many guides at once. Nothing is written until you have seen the exact change for every guide, given a reason and
        confirmed. Fees, documents, eligibility and batches of more than 10 guides also need a second admin. Every applied batch can be rolled back.
      </p>
      <p className="cmp-hint">This tool does not check facts. Only enter changes you have confirmed with the issuing office or its official notice.</p>

      <form className="cbe-form" onSubmit={doPreview} noValidate>
        <fieldset className="cbe-fieldset">
          <legend>1. Choose guides</legend>
          <Control id="cbe-filter" label="Filter by name or category">
            <input id="cbe-filter" type="search" className="input-field" value={query} onChange={(e) => setQuery(e.target.value)} />
          </Control>
          <div className="cmp-actions">
            <button type="button" className="btn btn-secondary cmp-btn" onClick={() => stale(setSelected)(new Set([...selected, ...shown.map((s) => s.id)]))}>
              Select all shown ({shown.length})
            </button>
            <button type="button" className="btn btn-secondary cmp-btn" onClick={() => stale(setSelected)(new Set())} disabled={selected.size === 0}>
              Clear selection
            </button>
          </div>
          <p className="cmp-hint" aria-live="polite">{selected.size} selected (at most {MAX_BULK_RECORDS}). Archived guides are not listed.</p>
          {shown.length === 0 ? (
            <p className="cmp-hint">No guide matches that filter.</p>
          ) : (
            <ul className="cbe-choices" aria-label="Service guides">
              {shown.map((s) => (
                <li key={s.id}>
                  <label className="cbe-choice">
                    <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                    <span>{s.name} <span className="cbe-choice__meta">· {s.category}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className="cbe-fieldset">
          <legend>2. Choose the change</legend>
          <div className="cbe-grid">
            <Control id="cbe-field" label="Field">
              <select id="cbe-field" className="input-field" value={field} onChange={(e) => chooseField(e.target.value)}>
                {BULK_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </Control>
            <Control id="cbe-operation" label="Change">
              <select id="cbe-operation" className="input-field" value={operation} onChange={(e) => stale(setOperation)(e.target.value)}>
                {def.operations.map((op) => <option key={op} value={op}>{OPERATION_LABELS[op]}</option>)}
              </select>
            </Control>
            {operation === 'replace' ? (
              <>
                <Control id="cbe-find" label="Text to find (exact, case-sensitive)">
                  <input id="cbe-find" type="text" className="input-field" maxLength={VALUE_MAX} value={find} onChange={(e) => stale(setFind)(e.target.value)} />
                </Control>
                <Control id="cbe-replace" label="Replace with (empty removes the text)">
                  <input id="cbe-replace" type="text" className="input-field" maxLength={VALUE_MAX} value={replaceWith} onChange={(e) => stale(setReplaceWith)(e.target.value)} />
                </Control>
              </>
            ) : def.choices ? (
              <Control id="cbe-value" label="New value">
                <select id="cbe-value" className="input-field" value={value} onChange={(e) => stale(setValue)(e.target.value)}>
                  <option value="">Choose a value</option>
                  {def.choices.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Control>
            ) : (
              <Control id="cbe-value" label={{ set: 'New value', addItem: 'Item to add' }[operation] ?? 'Item to remove (ignores case and spacing)'}>
                <input id="cbe-value" type="text" className="input-field" maxLength={VALUE_MAX} value={value} onChange={(e) => stale(setValue)(e.target.value)} />
              </Control>
            )}
          </div>
          {impact && (
            <p className="sdp-alert">
              {impact.label} is a high-impact field: {impact.why} You will need to name the official source, and another admin must approve the batch.
            </p>
          )}
        </fieldset>

        <div className="cmp-actions">
          <button type="submit" className="btn btn-primary cmp-btn">Preview changes</button>
        </div>
      </form>

      <p className="cmp-notice" role="status" aria-live="polite">{message}</p>
      {error && <p className="cmp-error" role="alert">{error}</p>}

      {preview && (
        <section className="cbe-preview" aria-labelledby="cbe-preview-title">
          <Heading level={sub} id="cbe-preview-title" className="cmp-subhead" tabIndex={-1} ref={previewHeading}>Preview: {preview.summary}</Heading>
          <PreviewReport plan={preview} />
          {preview.counts.change === 0 ? (
            <p className="cmp-hint">This edit would not change any of the selected guides.</p>
          ) : (
            <form className="cbe-form" onSubmit={doPropose} noValidate>
              <Control id="cbe-reason" label="Why these guides need this change (required)">
                <textarea id="cbe-reason" className="input-field" rows={2} maxLength={REASON_MAX} aria-required="true" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Control>
              {preview.sourceRequired && (
                <Control id="cbe-source" label="Official source for the new facts (required)">
                  <input id="cbe-source" type="text" className="input-field" maxLength={SOURCE_REFERENCE_MAX} aria-required="true" aria-describedby="cbe-source-hint"
                    value={sourceReference} onChange={(e) => setSourceReference(e.target.value)} />
                  <p id="cbe-source-hint" className="cmp-hint">The notice, circular or official page this comes from. The reviewer checks the change against it.</p>
                </Control>
              )}
              {preview.approvalRequired ? (
                <>
                  <div className="sdp-alert">
                    <p className="cbe-flush">Another admin must approve this batch before it is applied:</p>
                    <ul className="sdp-lines">{preview.approvalReasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  </div>
                  <div className="cmp-actions"><button type="submit" className="btn btn-primary cmp-btn">Send for approval</button></div>
                </>
              ) : confirming ? (
                <Confirm label="Confirm bulk edit" confirmText="Confirm and apply" submit onCancel={() => setConfirming(false)}>
                  <strong>Change {plural(preview.counts.change, 'guide')} now?</strong> The batch is saved first and can be rolled back under Batches.
                  Skipped guides stay exactly as they are.
                </Confirm>
              ) : (
                <div className="cmp-actions">
                  <button type="button" className="btn btn-primary cmp-btn" onClick={() => setConfirming(true)}>Apply to {plural(preview.counts.change, 'guide')}…</button>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      <Heading level={sub} className="cmp-subhead">Batches</Heading>
      {batches.length === 0 ? (
        <p className="cmp-hint">No bulk edits yet.</p>
      ) : (
        <ul className="cmp-snapshots">
          {batches.map((b) => (
            <BatchItem key={b.batchId} batch={b} viewer={viewer} mayReview={mayReview} headingLevel={sub + 1}
              onDone={(text) => { report(text); refresh(); }}
              onError={(text) => { report(text, true); refresh(); }} />
          ))}
        </ul>
      )}
    </section>
  );
}
