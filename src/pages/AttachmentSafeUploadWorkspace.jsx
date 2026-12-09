/**
 * src/pages/AttachmentSafeUploadWorkspace.jsx
 *
 * Complaint attachment compression and safe upload validation (#2845).
 * Files are checked, cleaned of embedded metadata and shrunk on this device.
 * Nothing is uploaded from this page; it prepares the attachment list that the
 * complaint form sends. Limits are set by an administrator and every change is
 * kept in a history.
 */

import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Image as ImageIcon, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import {
  AttachmentError,
  REMOVED_TEXT,
  WARNING_TEXT,
  createAttachmentBatch,
  createUploadPolicyRegistry,
  formatBytes,
} from '../services/attachmentSafeUploadService.js';
import { createCanvasEncoder } from '../services/attachmentCanvasEncoder.js';

const ROLES = [
  { id: 'citizen', label: 'Citizen' },
  { id: 'moderator', label: 'Moderator' },
  { id: 'admin', label: 'Administrator' },
];

const MB = 1024 * 1024;
const SMALL = { padding: '0.45rem 1rem', fontSize: '0.95rem', gap: '0.4rem' };

function readBytes(file) {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result));
    r.onerror = () => reject(new Error('read failed'));
    r.readAsArrayBuffer(file);
  });
}

function describeRemoved(list) {
  const seen = [];
  for (const k of list) {
    const t = REMOVED_TEXT[k];
    if (t && !seen.includes(t)) seen.push(t);
  }
  return seen;
}

export default function AttachmentSafeUploadWorkspace({ encoder, now, initialRole = 'citizen' } = {}) {
  const [registry] = useState(() => createUploadPolicyRegistry({ now }));
  const policy = registry.getPolicy();
  const [batch] = useState(() =>
    createAttachmentBatch({
      policy: registry.getPolicy(),
      now,
      encoder: encoder || (typeof window !== 'undefined' ? createCanvasEncoder() : undefined),
    })
  );

  const [role, setRole] = useState(initialRole);
  const [attached, setAttached] = useState([]);
  const [busy, setBusy] = useState([]);
  const [failures, setFailures] = useState([]);
  const [notice, setNotice] = useState('');
  const [policyError, setPolicyError] = useState('');
  const [reviews, setReviews] = useState([]);
  const [history, setHistory] = useState(() => registry.history());
  const [formMaxFiles, setFormMaxFiles] = useState(String(policy.maxFiles));
  const [formMaxMb, setFormMaxMb] = useState(String(policy.maxOutputBytes / MB));
  const [formReason, setFormReason] = useState('');
  const [reviewReason, setReviewReason] = useState({});
  const idRef = useRef(0);

  const actor = useMemo(() => ({ id: `demo-${role}`, role }), [role]);
  const totalBytes = attached.reduce((s, a) => s + a.finalBytes, 0);
  const flagged = attached.filter((a) => a.reviewRequired && !reviews.some((r) => r.attachmentId === a.id));

  async function processFile(file, entryId) {
    setBusy((b) => [...b, { entryId, name: file.name }]);
    let result;
    try {
      const bytes = await readBytes(file);
      result = await batch.add({ name: file.name, type: file.type, bytes });
    } catch {
      result = { ok: false, error: { code: 'read_failed', message: 'The file could not be read.', fix: 'Try again. If it keeps failing, choose the file again.', retryable: true, fileName: file.name } };
    }
    setBusy((b) => b.filter((x) => x.entryId !== entryId));
    if (result.ok) {
      setAttached(batch.list());
      setFailures((f) => f.filter((x) => x.entryId !== entryId));
      setNotice(`${result.attachment.displayName} is ready.`);
    } else {
      setFailures((f) => [...f.filter((x) => x.entryId !== entryId), { entryId, file, error: result.error }]);
      setNotice('');
    }
  }

  function onPick(e) {
    const files = Array.from(e.target.files || []);
    setNotice('');
    for (const file of files) {
      idRef.current += 1;
      processFile(file, idRef.current);
    }
    e.target.value = '';
  }

  function removeAttachment(id) {
    batch.remove(id);
    setAttached(batch.list());
    setNotice('Attachment removed.');
  }

  function savePolicy(e) {
    e.preventDefault();
    setPolicyError('');
    try {
      const maxOutputBytes = Math.round(Number(formMaxMb) * MB);
      const next = registry.updatePolicy(
        actor,
        {
          maxFiles: Number(formMaxFiles),
          maxOutputBytes,
          maxTotalBytes: Math.max(policy.maxTotalBytes, maxOutputBytes),
          maxInputBytes: Math.max(policy.maxInputBytes, maxOutputBytes),
          lastVerifiedAt: (now ? now() : new Date()).toISOString(),
        },
        formReason
      );
      batch.setPolicy(next);
      setHistory(registry.history());
      setFormReason('');
      setNotice(`Limits updated to ${next.maxFiles} files and ${formatBytes(next.maxOutputBytes)} each.`);
      setFailures([]);
    } catch (err) {
      setPolicyError(err instanceof AttachmentError ? `${err.message} ${err.fix}` : 'The change could not be saved.');
    }
  }

  function review(att, decision) {
    setPolicyError('');
    try {
      const rec = registry.reviewAttachment(actor, att, decision, reviewReason[att.id] || '');
      setReviews((r) => [...r, rec]);
      if (decision === 'reject') {
        batch.remove(att.id);
        setAttached(batch.list());
      }
      setNotice(`Review saved: ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    } catch (err) {
      setPolicyError(err instanceof AttachmentError ? `${err.message} ${err.fix}` : 'The review could not be saved.');
    }
  }

  const panel = { padding: '1.25rem', marginBottom: '1.25rem' };

  return (
    <section className="section" aria-labelledby="att-heading">
      <div className="container" style={{ maxWidth: '980px', margin: '0 auto' }}>
        <header className="glass-panel" style={{ ...panel, marginBottom: '1rem' }}>
          <h1 id="att-heading" style={{ margin: 0, fontSize: '1.55rem' }}>Complaint attachments</h1>
          <p style={{ margin: '0.4rem 0 0', opacity: 0.9 }}>
            Add photos or PDFs to a complaint. Files are checked and cleaned on this device first: location, camera and author details are removed, and large photos are made smaller. Nothing is uploaded from this page.
          </p>
        </header>

        <div role="status" aria-live="polite" style={{ minHeight: '1.5rem', marginBottom: '0.5rem' }}>
          {notice && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <CheckCircle2 size={16} aria-hidden="true" /> {notice}
            </span>
          )}
          {busy.map((b) => (
            <div key={b.entryId}>Checking {b.name} ...</div>
          ))}
        </div>

        <section className="glass-panel" aria-labelledby="att-add" style={panel}>
          <h2 id="att-add" style={{ marginTop: 0, fontSize: '1.15rem' }}>Add files</h2>
          <label htmlFor="att-file" style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}>
            Photos (JPEG, PNG, WebP) or PDF
          </label>
          <input
            id="att-file"
            type="file"
            multiple
            accept={policy.allowedTypes.join(',')}
            onChange={onPick}
            aria-describedby="att-limits"
            style={{ maxWidth: '100%' }}
          />
          <p id="att-limits" style={{ marginBottom: 0, fontSize: '0.9rem' }}>
            Up to {policy.maxFiles} files, {formatBytes(policy.maxOutputBytes)} each after compression, {formatBytes(policy.maxTotalBytes)} in total.
          </p>

          {failures.length > 0 && (
            <ul role="alert" aria-label="Files that could not be added" style={{ listStyle: 'none', padding: 0, margin: '1rem 0 0' }}>
              {failures.map((f) => (
                <li key={f.entryId} style={{ borderLeft: '4px solid #ef4444', padding: '0.5rem 0.75rem', marginBottom: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', fontWeight: 600 }}>
                    <AlertTriangle size={16} aria-hidden="true" /> {f.file.name}
                  </div>
                  <div>{f.error.message}</div>
                  {f.error.fix && <div style={{ opacity: 0.9 }}>{f.error.fix}</div>}
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                    {f.error.retryable && (
                      <button type="button" className="btn btn-secondary" style={SMALL} onClick={() => processFile(f.file, f.entryId)}>
                        <RotateCcw size={14} aria-hidden="true" /> Try again
                      </button>
                    )}
                    <button type="button" className="btn btn-secondary" style={SMALL} onClick={() => setFailures((x) => x.filter((y) => y.entryId !== f.entryId))}>
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass-panel" aria-labelledby="att-list" style={panel}>
          <h2 id="att-list" style={{ marginTop: 0, fontSize: '1.15rem' }}>
            Attached ({attached.length} of {policy.maxFiles}, {formatBytes(totalBytes)})
          </h2>
          {attached.length === 0 ? (
            <p>No files attached yet. A complaint can be sent without attachments.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {attached.map((a) => {
                const removed = describeRemoved(a.metadata.removed);
                return (
                  <li key={a.id} style={{ borderBottom: '1px solid var(--border-color, rgba(128,128,128,0.3))', padding: '0.7rem 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', overflowWrap: 'anywhere' }}>
                        {a.mime === 'application/pdf' ? <FileText size={16} aria-hidden="true" /> : <ImageIcon size={16} aria-hidden="true" />}
                        {a.displayName}
                      </strong>
                      <button type="button" className="btn btn-secondary" style={SMALL} onClick={() => removeAttachment(a.id)} aria-label={`Remove ${a.displayName}`}>
                        <Trash2 size={14} aria-hidden="true" /> Remove
                      </button>
                    </div>
                    <div style={{ fontSize: '0.92rem' }}>
                      {formatBytes(a.originalBytes)} to {formatBytes(a.finalBytes)}
                      {a.compression.applied && ' (compressed)'}
                    </div>
                    <div style={{ fontSize: '0.92rem' }}>
                      {removed.length > 0 ? `Removed: ${removed.join(', ')}.` : 'No embedded metadata was found.'}
                      {a.metadata.gpsFound === true && ' This file contained a GPS location.'}
                    </div>
                    {a.warnings.map((w) => (
                      <div key={w} style={{ fontSize: '0.92rem', display: 'flex', gap: '0.35rem', alignItems: 'flex-start' }}>
                        <AlertTriangle size={14} aria-hidden="true" style={{ marginTop: '0.2rem', flexShrink: 0 }} /> {WARNING_TEXT[w] || w}
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
          {attached.length > 0 && (
            <details style={{ marginTop: '0.75rem' }}>
              <summary>Attachment list sent with the complaint</summary>
              <pre style={{ overflowX: 'auto', fontSize: '0.8rem' }}>{JSON.stringify(batch.manifest(), null, 2)}</pre>
            </details>
          )}
        </section>

        <section className="glass-panel" aria-labelledby="att-admin" style={panel}>
          <h2 id="att-admin" style={{ marginTop: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <ShieldCheck size={18} aria-hidden="true" /> Limits and moderation
          </h2>
          <p style={{ marginTop: 0, fontSize: '0.92rem' }}>
            Source: {policy.officialSource} Last verified: {policy.lastVerifiedAt.slice(0, 10)}.
          </p>
          <label htmlFor="att-role" style={{ fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Acting as (demo role)</label>
          <select id="att-role" value={role} onChange={(e) => { setRole(e.target.value); setPolicyError(''); }} style={{ padding: '0.45rem', marginBottom: '1rem' }}>
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>

          {policyError && (
            <div role="alert" style={{ borderLeft: '4px solid #ef4444', padding: '0.5rem 0.75rem', marginBottom: '0.75rem' }}>{policyError}</div>
          )}

          <form onSubmit={savePolicy} aria-label="Change limits" style={{ display: 'grid', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <label htmlFor="att-max-files" style={{ display: 'block', fontWeight: 600 }}>Files per complaint</label>
                <input id="att-max-files" type="number" min="1" max="10" value={formMaxFiles} onChange={(e) => setFormMaxFiles(e.target.value)} disabled={role !== 'admin'} style={{ padding: '0.45rem', width: '8rem' }} />
              </div>
              <div>
                <label htmlFor="att-max-mb" style={{ display: 'block', fontWeight: 600 }}>Largest file after compression (MB)</label>
                <input id="att-max-mb" type="number" min="0.1" max="10" step="0.1" value={formMaxMb} onChange={(e) => setFormMaxMb(e.target.value)} disabled={role !== 'admin'} style={{ padding: '0.45rem', width: '8rem' }} />
              </div>
            </div>
            <div>
              <label htmlFor="att-reason" style={{ display: 'block', fontWeight: 600 }}>Reason for change</label>
              <input id="att-reason" value={formReason} onChange={(e) => setFormReason(e.target.value)} disabled={role !== 'admin'} style={{ padding: '0.45rem', width: '100%', maxWidth: '28rem' }} />
            </div>
            <div>
              <button type="submit" className="btn btn-primary" style={SMALL} disabled={role !== 'admin'}>Save limits</button>
              {role !== 'admin' && <span style={{ marginLeft: '0.6rem', fontSize: '0.9rem' }}>Only an administrator can change limits.</span>}
            </div>
          </form>

          <h3 style={{ fontSize: '1rem' }}>Needs moderator review ({flagged.length})</h3>
          {flagged.length === 0 ? (
            <p style={{ marginTop: 0 }}>No attachments are waiting for review.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {flagged.map((a) => (
                <li key={a.id} style={{ marginBottom: '0.75rem' }}>
                  <div style={{ overflowWrap: 'anywhere' }}><strong>{a.displayName}</strong></div>
                  <label htmlFor={`rev-${a.id}`} style={{ display: 'block' }}>Reason</label>
                  <input id={`rev-${a.id}`} value={reviewReason[a.id] || ''} onChange={(e) => setReviewReason((r) => ({ ...r, [a.id]: e.target.value }))} disabled={role === 'citizen'} style={{ padding: '0.45rem', width: '100%', maxWidth: '28rem' }} />
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem' }}>
                    <button type="button" className="btn btn-primary" style={SMALL} disabled={role === 'citizen'} onClick={() => review(a, 'approve')}>Approve</button>
                    <button type="button" className="btn btn-secondary" style={SMALL} disabled={role === 'citizen'} onClick={() => review(a, 'reject')}>Reject</button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3 style={{ fontSize: '1rem' }}>Change history</h3>
          <ol style={{ paddingLeft: '1.2rem', margin: 0 }}>
            {history.map((h) => (
              <li key={h.version} style={{ marginBottom: '0.3rem' }}>
                v{h.version}, {h.at.slice(0, 10)}, {h.actorId}: {h.reason}
                {Object.keys(h.changes).length > 0 && ` (${Object.entries(h.changes).map(([k, c]) => `${k}: ${c.from} to ${c.to}`).join('; ')})`}
              </li>
            ))}
          </ol>
        </section>

        <p style={{ fontSize: '0.85rem', opacity: 0.85, display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <Upload size={14} aria-hidden="true" /> Example limits are synthetic. Roles on this page are a demonstration, not real sign-in.
        </p>
      </div>
    </section>
  );
}
