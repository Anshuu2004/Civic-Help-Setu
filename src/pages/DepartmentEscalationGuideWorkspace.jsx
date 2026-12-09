import { useMemo, useState } from 'react';
import { GuideError, createGuideStore } from '../services/departmentEscalationGuideService';
import { safeHttpUrl, safeMailtoHref, safeTelHref } from '../utils/safeContent';

const card = { padding: '1rem', borderRadius: '0.75rem', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', marginBottom: '1rem' };
const label = { display: 'block', fontSize: '0.88rem', fontWeight: 600 };
const field = { width: '100%', padding: '0.5rem 0.6rem', marginTop: '0.25rem', boxSizing: 'border-box' };
const hint = { fontSize: '0.8rem', color: '#334155', margin: '0.2rem 0 0' };
const BADGE = {
  verified: { bg: '#dcfce7', fg: '#14532d' },
  stale: { bg: '#fef3c7', fg: '#78350f' },
  unverified: { bg: '#fee2e2', fg: '#7f1d1d' },
  sample: { bg: '#e0e7ff', fg: '#1e1b4b' },
};

function Channel({ c, allowed }) {
  let link = '';
  if (allowed) {
    if (c.type === 'portal') link = safeHttpUrl(c.value);
    else if (c.type === 'phone') link = safeTelHref(c.value);
    else if (c.type === 'email') link = safeMailtoHref(c.value);
  }
  return (
    <li style={{ margin: '0.3rem 0', wordBreak: 'break-word' }}>
      <strong>{c.label}</strong> ({c.type}):{' '}
      {link ? (
        <a href={link} {...(c.type === 'portal' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{c.value}</a>
      ) : c.value}
    </li>
  );
}

export default function DepartmentEscalationGuideWorkspace({ store: injected = null }) {
  const [store] = useState(() => injected || createGuideStore());
  const [role, setRole] = useState('viewer');
  const [selected, setSelected] = useState('');
  const [ready, setReady] = useState({});
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState(null);
  const [src, setSrc] = useState('');
  const [when, setWhen] = useState('');

  const actor = { role, id: 'signed-in-user' };
  const views = useMemo(() => {
    void version;
    return store.list(actor);
    // actor is derived from role
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, role, version]);
  const audit = useMemo(() => { void version; return store.getAudit().slice(-6).reverse(); }, [store, version]);

  const current = views.find((v) => v.id === selected) || views[0] || null;
  const staff = role === 'editor' || role === 'admin';

  const run = (fn, ok) => {
    setMsg(null);
    try {
      fn();
      setMsg({ type: 'success', text: ok });
    } catch (err) {
      const extra = err instanceof GuideError && err.details.length ? ` ${err.details.join(' ')}` : '';
      setMsg({ type: 'error', text: `${err.message || 'Something went wrong.'}${extra}` });
    } finally {
      setVersion((v) => v + 1);
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '860px', margin: '1rem auto', padding: '1rem', backgroundColor: '#f8fafc', color: '#0f172a', borderRadius: '0.75rem' }}>
      <header style={{ marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, margin: '0 0 0.35rem' }}>Department escalation guide</h1>
        <p style={{ margin: 0, color: '#334155' }}>
          For each department: the escalation steps, what to have ready, office hours and the official contact channels.
        </p>
      </header>

      <div role="note" style={{ ...card, backgroundColor: '#eef2ff', borderColor: '#a5b4fc' }}>
        <strong>The built-in records are sample data.</strong> They are not real offices or numbers. A record is shown as
        verified only when it has an official .gov.in or .nic.in source and a verification date within the last 120 days.
        Never share OTPs or passwords while escalating.
      </div>

      <section aria-labelledby="eg-pick" style={card}>
        <h2 id="eg-pick" style={{ fontSize: '1.1rem', marginTop: 0 }}>Choose a department</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label htmlFor="eg-dept" style={label}>Department</label>
            <select id="eg-dept" value={current ? current.id : ''} onChange={(e) => { setSelected(e.target.value); setReady({}); }} style={field} disabled={views.length === 0}>
              {views.map((v) => <option key={v.id} value={v.id}>{v.name}{v.published ? '' : ' (draft)'}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="eg-role" style={label}>I am viewing as</label>
            <select id="eg-role" value={role} onChange={(e) => setRole(e.target.value)} style={field}>
              <option value="viewer">Citizen</option>
              <option value="editor">Editor</option>
              <option value="admin">Admin</option>
            </select>
          </div>
        </div>
      </section>

      {!current ? (
        <p role="status" style={card}>No published departments yet. An admin needs to publish a verified record.</p>
      ) : (
        <>
          <section aria-labelledby="eg-name" style={card}>
            <h2 id="eg-name" style={{ fontSize: '1.2rem', marginTop: 0 }}>{current.name}</h2>
            <p style={{ margin: '0 0 0.5rem' }}>{current.jurisdiction}</p>
            <p style={{ display: 'inline-block', margin: 0, padding: '0.3rem 0.6rem', borderRadius: '0.4rem', fontWeight: 600, fontSize: '0.88rem', backgroundColor: BADGE[current.verification].bg, color: BADGE[current.verification].fg }}>
              {current.verificationLabel}
            </p>
            {current.lastVerified ? <p style={hint}>Last verified {current.lastVerified}{current.sourceUrl ? <> from <a href={safeHttpUrl(current.sourceUrl)} target="_blank" rel="noopener noreferrer">the official source</a></> : null}.</p> : <p style={hint}>No verification date recorded.</p>}
            {!current.published ? <p role="status" style={hint}>This record is a draft and is not visible to citizens.</p> : null}
          </section>

          <section aria-labelledby="eg-steps" style={card}>
            <h2 id="eg-steps" style={{ fontSize: '1.1rem', marginTop: 0 }}>Escalation steps</h2>
            <ol style={{ paddingLeft: '1.2rem', margin: 0 }}>
              {current.steps.map((s) => {
                const fid = (f) => `eg-${current.id}-${s.level}-${f.id}`;
                const done = s.requiredReferenceFields.filter((f) => ready[fid(f)]).length;
                return (
                  <li key={s.level} style={{ marginBottom: '1rem' }}>
                    <strong>{s.title}</strong> - {s.officeRole}. Expect a reply within {s.responseDays} days before moving to the next step.
                    <fieldset style={{ border: '1px solid #cbd5e1', borderRadius: '0.5rem', margin: '0.5rem 0 0', padding: '0.5rem 0.75rem' }}>
                      <legend style={{ fontSize: '0.85rem', fontWeight: 600 }}>Have ready ({done} of {s.requiredReferenceFields.length})</legend>
                      {s.requiredReferenceFields.map((f) => (
                        <div key={f.id} style={{ minHeight: '32px' }}>
                          <input type="checkbox" id={fid(f)} checked={Boolean(ready[fid(f)])} onChange={(e) => setReady((r) => ({ ...r, [fid(f)]: e.target.checked }))} />{' '}
                          <label htmlFor={fid(f)}>{f.label}</label>
                        </div>
                      ))}
                    </fieldset>
                  </li>
                );
              })}
            </ol>
          </section>

          <section aria-labelledby="eg-contact" style={card}>
            <h2 id="eg-contact" style={{ fontSize: '1.1rem', marginTop: 0 }}>Office hours and contact channels</h2>
            <p style={{ margin: '0 0 0.25rem' }}><strong>Office hours:</strong> {current.officeHoursText}</p>
            <p role="status" style={{ margin: '0 0 0.75rem', fontWeight: 600, color: current.officeNow.open ? '#14532d' : '#7f1d1d' }}>{current.officeNow.text}</p>
            {current.channelsWithheld ? (
              <p role="status" style={{ margin: 0 }}>Contact details are hidden until this record is verified against an official source.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {current.channels.map((c, i) => <Channel key={i} c={c} allowed={current.verification !== 'sample'} />)}
              </ul>
            )}
            {current.verification === 'sample' ? <p style={hint}>Sample contacts are shown as plain text and are not clickable.</p> : null}
          </section>
        </>
      )}

      {staff && current ? (
        <section aria-labelledby="eg-admin" style={card}>
          <h2 id="eg-admin" style={{ fontSize: '1.1rem', marginTop: 0 }}>Review and publishing ({role})</h2>
          <form
            onSubmit={(e) => { e.preventDefault(); run(() => store.recordVerification(current.id, { sourceUrl: src.trim(), lastVerified: when }, actor), 'Verification recorded. The record is now a draft until an admin publishes it.'); }}
            style={{ display: 'grid', gap: '0.7rem' }}
          >
            <div>
              <label htmlFor="eg-src" style={label}>Official source URL</label>
              <input id="eg-src" type="url" value={src} onChange={(e) => setSrc(e.target.value)} placeholder="https://example.gov.in/contacts" style={field} />
            </div>
            <div>
              <label htmlFor="eg-when" style={label}>Date verified</label>
              <input id="eg-when" type="date" value={when} onChange={(e) => setWhen(e.target.value)} style={field} />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              <button type="submit" style={{ minHeight: '44px', padding: '0.5rem 1rem' }}>Record verification</button>
              <button type="button" style={{ minHeight: '44px', padding: '0.5rem 1rem' }} onClick={() => run(() => store.publish(current.id, actor), 'Published.')}>Publish</button>
              <button type="button" style={{ minHeight: '44px', padding: '0.5rem 1rem' }} onClick={() => run(() => store.unpublish(current.id, actor), 'Unpublished.')}>Unpublish</button>
            </div>
            <p style={hint}>Only an admin can publish, and only a record that is currently verified.</p>
          </form>
        </section>
      ) : null}

      <div aria-live="polite">
        {msg ? (
          <div role={msg.type === 'error' ? 'alert' : 'status'} style={{ ...card, backgroundColor: msg.type === 'error' ? '#fef2f2' : '#f0fdf4', borderColor: msg.type === 'error' ? '#fecaca' : '#bbf7d0', color: msg.type === 'error' ? '#991b1b' : '#14532d' }}>
            {msg.text}
          </div>
        ) : null}
      </div>

      <section aria-labelledby="eg-audit" style={card}>
        <h2 id="eg-audit" style={{ fontSize: '1.1rem', marginTop: 0 }}>Recent changes</h2>
        {audit.length === 0 ? <p role="status" style={{ margin: 0 }}>No changes recorded yet.</p> : (
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {audit.map((a) => <li key={a.seq} style={{ fontSize: '0.85rem', wordBreak: 'break-word' }}>#{a.seq} {a.action} by {a.actorRole}{a.departmentId ? ` on ${a.departmentId}` : ''}: {a.outcome}</li>)}
          </ul>
        )}
      </section>
    </main>
  );
}
