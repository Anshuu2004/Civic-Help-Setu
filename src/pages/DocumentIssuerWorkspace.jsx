/**
 * src/pages/DocumentIssuerWorkspace.jsx
 *
 * Issuer and log-administrator dashboard for the document transparency log (#2757).
 *
 * Issuers record the fingerprint of a document they issued (hashed in this browser; the
 * file is never uploaded), and revoke or replace their own records with a coded reason and
 * a short public text. Log administrators can revoke or replace any record and record a
 * published key rotation. Auditors read the records and the audit trail. Every action is
 * appended through the core log (documentTransparencyLogService.js) on the server, which
 * keeps the acting person's pseudonymous reference with the entry.
 *
 * Live mode uses /api/document-verification with the Clerk session; the role comes only
 * from server-side metadata. Without sign-in configured, a demo runs the same workflow in
 * this tab with synthetic offices and a demo-user selector.
 */
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import { DEMO_ACTORS, createHttpDocumentLogClient, getDemoDocumentLogClient, hashFile, isFingerprint, normaliseFingerprint } from '../services/documentVerificationClient.js';
import { REASON_CODES } from '../services/documentTransparencyLogService.js';
import { errorText, fieldStyle, hashStyle, labelStyle, minuteUtc, shortHash, touch, useAsyncData, useDocVerifyLanguage } from '../components/documentVerification/docVerifyHelpers.js';
import { FingerprintInput, LanguagePicker, Notice } from '../components/documentVerification/DocVerifyParts.jsx';

const panel = { padding: '1rem', marginBottom: '1rem' };
const tableWrap = { overflowX: 'auto' };
const table = { width: '100%', minWidth: '640px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.95rem' };
const cell = { padding: '0.45rem 0.5rem', borderBottom: '1px solid rgba(127,127,127,0.25)', verticalAlign: 'top' };
const EMPTY_DOC = Object.freeze({ file: null, text: '' });

async function resolveFingerprint(value) {
  if (value.file) {
    const hashed = await hashFile(value.file);
    return hashed.ok ? hashed : { ok: false, code: 'invalid_entry', errors: [hashed.code] };
  }
  const h = normaliseFingerprint(value.text);
  return isFingerprint(h) ? { ok: true, docHash: h } : { ok: false, code: 'invalid_entry', errors: ['docHash'] };
}

function ReasonFields({ idPrefix, t, reasonCodes, value, onChange }) {
  return (
    <>
      <label htmlFor={`${idPrefix}-code`} style={labelStyle}>{t('reason.code')}</label>
      <select id={`${idPrefix}-code`} value={value.reasonCode} onChange={(e) => onChange({ ...value, reasonCode: e.target.value })} style={fieldStyle}>
        {reasonCodes.map((code) => (
          <option key={code} value={code}>{t(`reason.${code}`)}</option>
        ))}
      </select>
      <label htmlFor={`${idPrefix}-text`} style={labelStyle}>{t('reason.text')}</label>
      <input id={`${idPrefix}-text`} type="text" maxLength={200} value={value.reasonText} onChange={(e) => onChange({ ...value, reasonText: e.target.value })} style={fieldStyle} />
    </>
  );
}

function NonceCheckbox({ id, t, checked, onChange }) {
  return (
    <p style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 24, height: 24, flexShrink: 0 }} />
      <label htmlFor={id}>{t('issue.nonce')}</label>
    </p>
  );
}

/** One action form with its own busy state. */
function ActionForm({ id, title, submitLabel, onSubmit, children }) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="glass-panel" style={panel} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} style={{ marginTop: 0, fontSize: '1.15rem' }}>{title}</h2>
      <form
        noValidate
        aria-busy={busy ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            await onSubmit();
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        <button type="submit" className="btn btn-primary" disabled={busy} style={touch}>{submitLabel}</button>
      </form>
    </section>
  );
}

function IssueForm({ t, client, issuer, onDone }) {
  const [doc, setDoc] = useState(EMPTY_DOC);
  const [docType, setDocType] = useState(issuer.docTypes[0]);
  const [issuedOn, setIssuedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [ref, setRef] = useState('');
  const [nonce, setNonce] = useState(false);
  return (
    <ActionForm
      id="di-issue"
      title={t('issue.title')}
      submitLabel={t('issue.submit')}
      onSubmit={async () => {
        if (!nonce) return onDone('issue', { ok: false, code: 'nonce_required' });
        const fp = await resolveFingerprint(doc);
        if (!fp.ok) return onDone('issue', fp);
        const result = await client.issue({ docHash: fp.docHash, docType, issuedAt: issuedOn, nonceAttested: true, ...(ref.trim() ? { ref: ref.trim() } : {}) });
        if (result.ok) {
          setDoc(EMPTY_DOC);
          setRef('');
          setNonce(false);
        }
        return onDone('issue', result);
      }}
    >
      <FingerprintInput idPrefix="di-issue-doc" value={doc} onChange={setDoc} fileLabel={t('form.fileOrFingerprint')} textLabel={t('form.fingerprintShort')} hint={t('form.fileHint')} />
      <label htmlFor="di-issue-type" style={labelStyle}>{t('issue.docType')}</label>
      <select id="di-issue-type" value={docType} onChange={(e) => setDocType(e.target.value)} style={fieldStyle}>
        {issuer.docTypes.map((d) => (
          <option key={d} value={d}>{t(`docType.${d}`)}</option>
        ))}
      </select>
      <label htmlFor="di-issue-date" style={labelStyle}>{t('issue.issuedOn')}</label>
      <input id="di-issue-date" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} style={fieldStyle} />
      <label htmlFor="di-issue-ref" style={labelStyle}>{t('issue.ref')}</label>
      <input id="di-issue-ref" type="text" maxLength={64} autoComplete="off" value={ref} onChange={(e) => setRef(e.target.value)} style={fieldStyle} />
      <NonceCheckbox id="di-issue-nonce" t={t} checked={nonce} onChange={setNonce} />
    </ActionForm>
  );
}

function RevokeForm({ t, client, reasonCodes, onDone }) {
  const [doc, setDoc] = useState(EMPTY_DOC);
  const [reason, setReason] = useState({ reasonCode: reasonCodes[0], reasonText: '' });
  return (
    <ActionForm
      id="di-revoke"
      title={t('revoke.title')}
      submitLabel={t('revoke.submit')}
      onSubmit={async () => {
        const fp = await resolveFingerprint(doc);
        if (!fp.ok) return onDone('revoke', fp);
        const result = await client.revoke({ docHash: fp.docHash, ...reason });
        if (result.ok) {
          setDoc(EMPTY_DOC);
          setReason({ reasonCode: reasonCodes[0], reasonText: '' });
        }
        return onDone('revoke', result);
      }}
    >
      <FingerprintInput idPrefix="di-revoke-doc" value={doc} onChange={setDoc} fileLabel={t('form.fileOrFingerprint')} textLabel={t('revoke.fingerprint')} />
      <ReasonFields idPrefix="di-revoke-reason" t={t} reasonCodes={reasonCodes} value={reason} onChange={setReason} />
    </ActionForm>
  );
}

function ReplaceForm({ t, client, reasonCodes, onDone }) {
  const [oldHash, setOldHash] = useState('');
  const [next, setNext] = useState(EMPTY_DOC);
  const [reason, setReason] = useState({ reasonCode: 'superseded', reasonText: '' });
  const [nonce, setNonce] = useState(false);
  return (
    <ActionForm
      id="di-replace"
      title={t('replace.title')}
      submitLabel={t('replace.submit')}
      onSubmit={async () => {
        if (!nonce) return onDone('replace', { ok: false, code: 'nonce_required' });
        const old = normaliseFingerprint(oldHash);
        if (!isFingerprint(old)) return onDone('replace', { ok: false, code: 'invalid_entry', errors: ['docHash'] });
        const fp = await resolveFingerprint(next);
        if (!fp.ok) return onDone('replace', { ...fp, errors: ['newDocHash'] });
        const result = await client.replace({ docHash: old, newDocHash: fp.docHash, ...reason, nonceAttested: true });
        if (result.ok) {
          setOldHash('');
          setNext(EMPTY_DOC);
          setNonce(false);
          setReason({ reasonCode: 'superseded', reasonText: '' });
        }
        return onDone('replace', result);
      }}
    >
      <label htmlFor="di-replace-old" style={labelStyle}>{t('replace.old')}</label>
      <input id="di-replace-old" type="text" autoComplete="off" spellCheck={false} value={oldHash} onChange={(e) => setOldHash(e.target.value)} style={{ ...fieldStyle, ...hashStyle }} />
      <FingerprintInput idPrefix="di-replace-new" value={next} onChange={setNext} fileLabel={t('replace.newFile')} textLabel={t('replace.newFingerprint')} />
      <ReasonFields idPrefix="di-replace-reason" t={t} reasonCodes={reasonCodes} value={reason} onChange={setReason} />
      <NonceCheckbox id="di-replace-nonce" t={t} checked={nonce} onChange={setNonce} />
    </ActionForm>
  );
}

function RotationForm({ t, client, onDone }) {
  const [form, setForm] = useState({ oldKeyId: '', newKeyId: '', newPublicKey: '' });
  const field = (key, label) => (
    <>
      <label htmlFor={`di-rotation-${key}`} style={labelStyle}>{label}</label>
      <input id={`di-rotation-${key}`} type="text" autoComplete="off" spellCheck={false} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value.trim() })} style={{ ...fieldStyle, ...(key === 'newPublicKey' ? hashStyle : {}) }} />
    </>
  );
  return (
    <ActionForm id="di-rotation" title={t('rotation.title')} submitLabel={t('rotation.submit')} onSubmit={async () => onDone('key_rotation', await client.keyRotation(form))}>
      <p>{t('rotation.hint')}</p>
      {field('oldKeyId', t('rotation.old'))}
      {field('newKeyId', t('rotation.new'))}
      {field('newPublicKey', t('rotation.pub'))}
    </ActionForm>
  );
}

function RecordsTable({ t, records }) {
  if (!records.length) return <p>{t('records.empty')}</p>;
  return (
    <div style={tableWrap} tabIndex={0} role="region" aria-label={t('records.title')}>
      <table style={table}>
        <thead>
          <tr>
            {['col.seq', 'col.type', 'col.fingerprint', 'col.docType', 'col.status', 'col.when', 'col.reason'].map((k) => (
              <th key={k} scope="col" style={cell}>{t(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.seq}>
              <td style={cell}>{r.seq}</td>
              <td style={cell}>{t(`type.${r.type}`)}</td>
              <td style={{ ...cell, ...hashStyle, maxWidth: '18rem' }}>
                {r.docHash || '-'}
                {r.newDocHash ? (
                  <>
                    {' -> '}
                    {r.newDocHash}
                  </>
                ) : null}
              </td>
              <td style={cell}>{r.docType ? t(`docType.${r.docType}`) : '-'}</td>
              <td style={cell}>{r.currentStatus ? t(`status.${r.currentStatus}`) : '-'}</td>
              <td style={cell}>{minuteUtc(r.loggedAt)}</td>
              <td style={cell}>{r.reasonCode ? `${t(`reason.${r.reasonCode}`)}${r.reasonText ? `: ${r.reasonText}` : ''}` : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditTable({ t, items }) {
  if (!items.length) return <p>{t('audit.empty')}</p>;
  return (
    <div style={tableWrap} tabIndex={0} role="region" aria-label={t('audit.title')}>
      <table style={table}>
        <thead>
          <tr>
            {['col.when', 'col.type', 'col.outcome', 'col.code', 'col.seq'].map((k) => (
              <th key={k} scope="col" style={cell}>{t(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id}>
              <td style={cell}>{minuteUtc(a.at)}</td>
              <td style={cell}>{a.action}</td>
              <td style={cell}>{a.outcome}</td>
              <td style={cell}>{a.code || '-'}</td>
              <td style={cell}>{a.seq === null || a.seq === undefined ? '-' : a.seq}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DocumentIssuerWorkspace({ liveClient = null, demoClientFactory = getDemoDocumentLogClient }) {
  const { language, t, setLanguage } = useDocVerifyLanguage();
  const auth = useOptionalAuth();
  const liveAvailable = Boolean(liveClient) || Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  const [live] = useState(() => liveClient || (liveAvailable ? createHttpDocumentLogClient({ getToken: auth.getSessionToken }) : null));
  const [wantDemo, setWantDemo] = useState(!liveAvailable);
  const demoLoader = useMemo(() => (wantDemo ? demoClientFactory : null), [wantDemo, demoClientFactory]);
  const demoState = useAsyncData(demoLoader, 0);
  const demo = wantDemo ? demoState.data : null;
  const [demoActor, setDemoActor] = useState(DEMO_ACTORS[0].key);
  const [refreshKey, setRefreshKey] = useState(0);
  const [message, setMessage] = useState(null);
  const client = wantDemo ? demo : live;

  const loadSnapshot = useCallback(async () => {
    if (demo) demo.setActor(demoActor);
    const [config, me] = await Promise.all([client.config(), client.whoami()]);
    if (!me.ok) {
      const status = me.status === 401 || me.code === 'authentication_required' || me.code === 'invalid_token' ? 'signin' : me.code === 'log_role_required' ? 'no_role' : 'error';
      return { status, error: me, config };
    }
    const perms = me.actor.permissions;
    const [records, head, audit] = await Promise.all([client.records({ limit: 50 }), client.head(), perms.includes('view_audit') ? client.audit() : null]);
    return {
      status: 'ready',
      config: config.ok ? config : null,
      me,
      perms,
      records: records.ok ? records.items : [],
      recordsError: records.ok ? null : records,
      head: head.ok ? head.signedHead : null,
      audit: audit && audit.ok ? audit.items : null,
    };
  }, [client, demo, demoActor]);
  const snapState = useAsyncData(client ? loadSnapshot : null, refreshKey);
  const snap = snapState.data;

  const onDone = useCallback(
    (kind, result) => {
      if (result && result.ok) {
        const seq = result.record ? result.record.seq : '-';
        setMessage({ tone: 'ok', text: result.duplicate ? t('done.duplicate', { seq }) : t(`done.${kind}`, { seq }) });
        setRefreshKey((k) => k + 1);
      } else {
        setMessage({ tone: 'error', text: errorText(t, result) });
      }
    },
    [t],
  );

  const perms = snap && snap.perms ? snap.perms : [];
  const reasonCodes = snap && snap.config && Array.isArray(snap.config.reasonCodes) ? snap.config.reasonCodes : [...REASON_CODES];
  const issuer = snap && snap.me ? snap.me.issuer : null;
  const writesEnabled = Boolean(snap && snap.me && snap.me.writesEnabled);
  const actor = snap && snap.me ? snap.me.actor : null;

  return (
    <div className="section" lang={language}>
      <div className="container" style={{ maxWidth: 980, overflowWrap: 'anywhere' }}>
        <h1>{t('dash.title')}</h1>
        <LanguagePicker id="di-language" language={language} onChange={setLanguage} t={t} />
        <p>{t('dash.intro')}</p>

        {wantDemo ? (
          <Notice tone="warn">
            <p>{t('mode.demo')}</p>
            <label htmlFor="di-demo-actor" style={labelStyle}>{t('dash.demoActor')}</label>
            <select
              id="di-demo-actor"
              value={demoActor}
              onChange={(e) => {
                setDemoActor(e.target.value);
                setMessage(null);
              }}
              style={fieldStyle}
            >
              {DEMO_ACTORS.map((a) => (
                <option key={a.key} value={a.key}>{t(`demo.${a.key}`)}</option>
              ))}
            </select>
            {liveAvailable ? <button type="button" className="btn" onClick={() => setWantDemo(false)} style={touch}>{t('leaveDemo')}</button> : null}
          </Notice>
        ) : null}

        {(snapState.loading && !snap) || (wantDemo && demoState.loading) ? <p role="status">{t('loading')}</p> : null}
        {wantDemo && demoState.error ? <p role="alert">{t('result.unsupported_browser.body')}</p> : null}

        {snap && snap.status !== 'ready' ? (
          <Notice tone="warn" live>
            <p>{snap.status === 'signin' ? t('dash.signin') : snap.status === 'no_role' ? t('dash.noRole') : errorText(t, snap.error)}</p>
            {!wantDemo ? <button type="button" className="btn" onClick={() => setWantDemo(true)} style={touch}>{t('useDemo')}</button> : null}
          </Notice>
        ) : null}

        {snap && snap.status === 'ready' ? (
          <>
            <p role="status">
              {actor.role === 'issuer' && issuer ? t('dash.youAreIssuer', { issuer: issuer.name }) : t('dash.youAre', { role: t(`role.${actor.role}`) })}
            </p>
            {!writesEnabled ? <Notice tone="warn"><p>{t('dash.writesOff')}</p></Notice> : null}
            {message ? (
              <Notice tone={message.tone} live>
                <p style={{ margin: 0 }}>{message.text}</p>
              </Notice>
            ) : null}

            {writesEnabled && perms.includes('issue') && issuer ? <IssueForm key={`issue-${actor.ref}-${issuer.id}`} t={t} client={client} issuer={issuer} onDone={onDone} /> : null}
            {writesEnabled && (perms.includes('revoke_own') || perms.includes('revoke_any')) ? <RevokeForm key={`revoke-${actor.ref}`} t={t} client={client} reasonCodes={reasonCodes} onDone={onDone} /> : null}
            {writesEnabled && (perms.includes('replace_own') || perms.includes('replace_any')) ? <ReplaceForm key={`replace-${actor.ref}`} t={t} client={client} reasonCodes={reasonCodes} onDone={onDone} /> : null}
            {writesEnabled && perms.includes('record_key_rotation') ? <RotationForm key={`rotation-${actor.ref}`} t={t} client={client} onDone={onDone} /> : null}

            <section className="glass-panel" style={panel} aria-labelledby="di-head-title">
              <h2 id="di-head-title" style={{ marginTop: 0, fontSize: '1.15rem' }}>{t('head.title')}</h2>
              <p>
                {snap.head
                  ? t('head.line', { size: snap.head.head.size, root: shortHash(snap.head.head.rootHash, 16), keyId: snap.head.head.keyId, when: minuteUtc(snap.head.head.at) })
                  : t('head.none')}
              </p>
            </section>

            <section className="glass-panel" style={panel} aria-labelledby="di-records-title">
              <h2 id="di-records-title" style={{ marginTop: 0, fontSize: '1.15rem' }}>{t('records.title')}</h2>
              {snap.recordsError ? <p role="alert">{errorText(t, snap.recordsError)}</p> : <RecordsTable t={t} records={snap.records} />}
            </section>

            {snap.audit ? (
              <section className="glass-panel" style={panel} aria-labelledby="di-audit-title">
                <h2 id="di-audit-title" style={{ marginTop: 0, fontSize: '1.15rem' }}>{t('audit.title')}</h2>
                <AuditTable t={t} items={snap.audit} />
              </section>
            ) : null}
          </>
        ) : null}

        <p style={{ marginTop: '1.5rem' }}>
          <Link to="/document-verification" style={{ ...touch, display: 'inline-flex', alignItems: 'center' }}>{t('citizenLink')}</Link>
        </p>
      </div>
    </div>
  );
}
