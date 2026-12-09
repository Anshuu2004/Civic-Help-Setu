import { useMemo, useState } from 'react';
import {
  SLIP_STATUSES,
  STATUS_LABELS,
  SlipError,
  buildSlipBlocks,
  createSlipStore,
  validateSlipInput,
} from '../services/complaintAcknowledgementSlipService';

const ACTOR_ID = 'signed-in-user';
const fieldStyle = { width: '100%', padding: '0.5rem 0.6rem', marginTop: '0.25rem', boxSizing: 'border-box' };
const labelStyle = { display: 'block', fontSize: '0.88rem', fontWeight: 600 };
const hintStyle = { fontSize: '0.8rem', color: '#334155', margin: '0.2rem 0 0' };
const errorTextStyle = { fontSize: '0.82rem', color: '#b91c1c', margin: '0.2rem 0 0' };
const cardStyle = {
  padding: '1rem',
  borderRadius: '0.75rem',
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  color: '#0f172a',
  marginBottom: '1rem',
};

function downloadBytes(bytes, fileName) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ComplaintAcknowledgementSlipWorkspace({ store: injectedStore = null }) {
  const [store] = useState(() => injectedStore || createSlipStore());

  const [role, setRole] = useState('citizen');
  const [owner, setOwner] = useState('me');
  const [status, setStatus] = useState('submitted');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [submittedLocal, setSubmittedLocal] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [statusUrl, setStatusUrl] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastSlip, setLastSlip] = useState(null);
  const [version, setVersion] = useState(0);
  const [cfgHosts, setCfgHosts] = useState('');
  const [cfgCategories, setCfgCategories] = useState('');

  const config = useMemo(() => {
    void version;
    return store.getConfig();
  }, [store, version]);
  const audit = useMemo(() => {
    void version;
    return store.getAudit().slice(-8).reverse();
  }, [store, version]);

  const actor = { role, id: ACTOR_ID };
  const complaint = () => ({
    referenceNumber,
    submittedAt: submittedLocal ? `${submittedLocal}${submittedLocal.length === 16 ? ':00' : ''}+05:30` : '',
    categoryId: categoryId || config.categories[0]?.id || '',
    status,
    statusUrl,
    ownerId: owner === 'me' ? ACTOR_ID : 'another-person',
  });

  const grouped = (errors) => errors.reduce((acc, e) => ({ ...acc, [e.field]: e.message }), {});

  const createSlip = () => {
    setMessage(null);
    setFieldErrors({});
    setLastSlip(null);
    setBusy(true);
    try {
      const issued = store.issueSlip(complaint(), actor);
      setLastSlip(issued);
      downloadBytes(issued.bytes, issued.fileName);
      setMessage({ type: 'success', text: `Slip for ${issued.facts.referenceNumber} created. Your download should start now. If it does not, use Download again.` });
    } catch (err) {
      if (err instanceof SlipError && err.details.length > 0) {
        setFieldErrors(grouped(err.details));
        setMessage({ type: 'error', text: 'Please correct the highlighted fields.' });
      } else if (err instanceof SlipError) {
        setMessage({ type: 'error', text: err.message });
      } else {
        setMessage({ type: 'error', text: 'The slip could not be created or downloaded. Please try again.', retry: true });
      }
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
    }
  };

  const downloadAgain = () => {
    if (!lastSlip) return;
    try {
      downloadBytes(lastSlip.bytes, lastSlip.fileName);
      setMessage({ type: 'success', text: 'Download started again.' });
    } catch {
      setMessage({ type: 'error', text: 'The download did not start. Please try again.', retry: true });
    }
  };

  const liveErrors = useMemo(() => {
    if (status === 'draft') return [];
    return validateSlipInput({ ...complaint(), ownerId: undefined }, config);
    // complaint() reads the fields listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, referenceNumber, submittedLocal, categoryId, statusUrl, config]);

  const preview = lastSlip ? buildSlipBlocks(lastSlip.facts) : null;

  const saveConfig = (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      const patch = {};
      if (cfgHosts.trim()) patch.allowedHostSuffixes = cfgHosts.split(',').map((s) => s.trim()).filter(Boolean);
      if (cfgCategories.trim()) {
        patch.categories = cfgCategories.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const [id, ...rest] = l.split(':');
          return { id: id.trim(), label: rest.join(':').trim() };
        });
      }
      store.updateConfig(patch, actor);
      setMessage({ type: 'success', text: 'Slip settings saved and recorded in the audit log.' });
    } catch (err) {
      const detail = err instanceof SlipError && err.details.length ? ` ${err.details.map((d) => d.message).join(' ')}` : '';
      setMessage({ type: 'error', text: `${err.message}${detail}` });
    } finally {
      setVersion((v) => v + 1);
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '860px', margin: '1rem auto', padding: '1rem', backgroundColor: '#f8fafc', color: '#0f172a', borderRadius: '0.75rem' }}>
      <header style={{ marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, margin: '0 0 0.35rem' }}>
          Complaint acknowledgement slip
        </h1>
        <p style={{ margin: 0, color: '#334155' }}>
          Download a PDF that shows only the reference number, the submission time, the category and
          the official status link. Personal details and the complaint text are never put on the slip.
        </p>
      </header>

      <div role="note" style={{ ...cardStyle, backgroundColor: '#fffbeb', borderColor: '#fcd34d', color: '#78350f' }}>
        <strong>Draft, submitted and official are different.</strong> A draft has no slip. A submitted
        slip only acknowledges receipt. Only an officer or admin can issue a slip with official status.
      </div>

      <section aria-labelledby="slip-form-title" style={cardStyle}>
        <h2 id="slip-form-title" style={{ fontSize: '1.1rem', marginTop: 0 }}>Slip details</h2>
        <form
          onSubmit={(e) => { e.preventDefault(); createSlip(); }}
          noValidate
          aria-describedby="slip-form-help"
          style={{ display: 'grid', gap: '0.85rem' }}
        >
          <p id="slip-form-help" style={hintStyle}>All fields are required. Times are in India time (IST).</p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="slip-role" style={labelStyle}>I am acting as</label>
              <select id="slip-role" value={role} onChange={(e) => setRole(e.target.value)} style={fieldStyle}>
                <option value="citizen">Citizen</option>
                <option value="officer">Department officer</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label htmlFor="slip-owner" style={labelStyle}>This complaint belongs to</label>
              <select id="slip-owner" value={owner} onChange={(e) => setOwner(e.target.value)} style={fieldStyle}>
                <option value="me">Me</option>
                <option value="other">Another person</option>
              </select>
            </div>
            <div>
              <label htmlFor="slip-status" style={labelStyle}>Complaint state</label>
              <select id="slip-status" value={status} onChange={(e) => setStatus(e.target.value)} style={fieldStyle}>
                {SLIP_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>
          </div>

          {status === 'draft' ? (
            <p role="status" style={{ ...cardStyle, marginBottom: 0, backgroundColor: '#f1f5f9' }}>
              This complaint is still a draft, so it has no reference number and no slip. Submit it
              first, then come back and choose "Submitted".
            </p>
          ) : null}

          <div>
            <label htmlFor="slip-ref" style={labelStyle}>Complaint reference number</label>
            <input
              id="slip-ref"
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.referenceNumber)}
              aria-describedby={fieldErrors.referenceNumber ? 'slip-ref-err' : 'slip-ref-hint'}
              style={fieldStyle}
            />
            <p id="slip-ref-hint" style={hintStyle}>
              {config.referenceMinLength} to {config.referenceMaxLength} letters, digits, "-" or "/". Do not enter a phone or ID number.
            </p>
            {fieldErrors.referenceNumber ? <p id="slip-ref-err" style={errorTextStyle}>{fieldErrors.referenceNumber}</p> : null}
          </div>

          <div>
            <label htmlFor="slip-time" style={labelStyle}>Submission date and time (IST)</label>
            <input
              id="slip-time"
              type="datetime-local"
              value={submittedLocal}
              onChange={(e) => setSubmittedLocal(e.target.value)}
              aria-invalid={Boolean(fieldErrors.submittedAt)}
              aria-describedby={fieldErrors.submittedAt ? 'slip-time-err' : undefined}
              style={fieldStyle}
            />
            {fieldErrors.submittedAt ? <p id="slip-time-err" style={errorTextStyle}>{fieldErrors.submittedAt}</p> : null}
          </div>

          <div>
            <label htmlFor="slip-cat" style={labelStyle}>Category</label>
            <select id="slip-cat" value={categoryId || config.categories[0]?.id || ''} onChange={(e) => setCategoryId(e.target.value)} style={fieldStyle}>
              {config.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            {fieldErrors.categoryId ? <p style={errorTextStyle}>{fieldErrors.categoryId}</p> : null}
          </div>

          <div>
            <label htmlFor="slip-url" style={labelStyle}>Official status URL</label>
            <input
              id="slip-url"
              type="url"
              value={statusUrl}
              onChange={(e) => setStatusUrl(e.target.value)}
              placeholder="https://example.gov.in/status"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.statusUrl)}
              aria-describedby={fieldErrors.statusUrl ? 'slip-url-err' : 'slip-url-hint'}
              style={fieldStyle}
            />
            <p id="slip-url-hint" style={hintStyle}>Must be https on {config.allowedHostSuffixes.join(' or ')}.</p>
            {fieldErrors.statusUrl ? <p id="slip-url-err" style={errorTextStyle}>{fieldErrors.statusUrl}</p> : null}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
            <button
              type="submit"
              disabled={busy || status === 'draft'}
              style={{ padding: '0.65rem 1.1rem', minHeight: '44px', fontWeight: 600, background: '#1e3a8a', color: '#ffffff', border: 0, borderRadius: '0.5rem' }}
            >
              {busy ? 'Creating slip...' : 'Create and download PDF'}
            </button>
            {lastSlip ? (
              <button type="button" onClick={downloadAgain} style={{ padding: '0.65rem 1.1rem', minHeight: '44px' }}>
                Download again
              </button>
            ) : null}
            {status !== 'draft' && liveErrors.length > 0 ? (
              <span style={hintStyle}>{liveErrors.length} detail(s) still need attention.</span>
            ) : null}
          </div>
        </form>

        <div aria-live="polite" style={{ marginTop: '0.75rem' }}>
          {message ? (
            <div
              role={message.type === 'error' ? 'alert' : 'status'}
              style={{
                padding: '0.7rem 0.9rem',
                borderRadius: '0.5rem',
                backgroundColor: message.type === 'error' ? '#fef2f2' : '#f0fdf4',
                color: message.type === 'error' ? '#991b1b' : '#14532d',
                border: `1px solid ${message.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
              }}
            >
              {message.text}{' '}
              {message.retry ? <button type="button" onClick={createSlip}>Retry</button> : null}
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="slip-preview-title" style={cardStyle}>
        <h2 id="slip-preview-title" style={{ fontSize: '1.1rem', marginTop: 0 }}>What is on the slip</h2>
        {preview ? (
          <div>
            {preview.map((b, i) => (
              b.tag === 'H1' ? null : (
                <p key={i} style={{ margin: '0.25rem 0', fontWeight: b.tag === 'H2' ? 700 : 400, wordBreak: 'break-word' }}>
                  {b.lines.join(' ')}
                </p>
              )
            ))}
            {lastSlip.facts.omittedFields.length > 0 ? (
              <p style={hintStyle}>Not included: {lastSlip.facts.omittedFields.join(', ')}.</p>
            ) : null}
          </div>
        ) : (
          <p role="status" style={{ margin: 0 }}>
            No slip created yet. Fill in the details above and choose "Create and download PDF".
          </p>
        )}
      </section>

      {role === 'admin' ? (
        <section aria-labelledby="slip-admin-title" style={cardStyle}>
          <h2 id="slip-admin-title" style={{ fontSize: '1.1rem', marginTop: 0 }}>Slip settings (admin only)</h2>
          <form onSubmit={saveConfig} style={{ display: 'grid', gap: '0.7rem' }}>
            <div>
              <label htmlFor="cfg-hosts" style={labelStyle}>Allowed status URL domain suffixes, comma separated</label>
              <input id="cfg-hosts" type="text" value={cfgHosts} onChange={(e) => setCfgHosts(e.target.value)} placeholder={config.allowedHostSuffixes.join(', ')} style={fieldStyle} />
            </div>
            <div>
              <label htmlFor="cfg-cats" style={labelStyle}>Categories, one per line as id:Label</label>
              <textarea id="cfg-cats" rows={4} value={cfgCategories} onChange={(e) => setCfgCategories(e.target.value)} placeholder="water_supply:Water supply" style={fieldStyle} />
            </div>
            <div><button type="submit" style={{ padding: '0.55rem 1rem', minHeight: '44px' }}>Save settings</button></div>
          </form>
        </section>
      ) : null}

      <section aria-labelledby="slip-audit-title" style={cardStyle}>
        <h2 id="slip-audit-title" style={{ fontSize: '1.1rem', marginTop: 0 }}>Recent activity</h2>
        {audit.length === 0 ? (
          <p role="status" style={{ margin: 0 }}>No activity recorded yet.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {audit.map((a) => (
              <li key={a.seq} style={{ fontSize: '0.85rem', wordBreak: 'break-word' }}>
                #{a.seq} {a.action} by {a.actorRole}: {a.outcome}{a.referenceNumber ? ` (${a.referenceNumber})` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
