/**
 * src/pages/DuplicateGrievanceWorkspace.jsx
 *
 * Complaint intake, tracking and duplicate review across channels (#2753).
 *
 * Citizens file complaints (web; the mobile app posts the same request with channel
 * "mobile"), follow them, correct them, appeal a link and read in-app notifications in
 * English, Hindi, Bengali or Tamil. Intake staff type in complaints received by e-mail or at
 * the call centre. Reviewers see possible duplicates with both complaints side by side, the
 * explanation, the matching constraints and the review history, and confirm, reject, undo
 * or resolve appeals. Supervisors run retention and read the audit log.
 *
 * Live mode (sign-in configured): data and roles come from /api/duplicate-grievances.
 * Demo mode (no sign-in configured): the same workflow runs in this tab with SYNTHETIC wards,
 * complaints and people; nothing is sent.
 *
 * Suggestions come from the core service (src/services/semanticDuplicateGrievanceService.js).
 * They are advisory: a person decides, and complaints are never merged.
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, ClipboardList, GitCompare, History, Search, ShieldCheck } from 'lucide-react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { GRIEVANCE_UI_LANGUAGES, createGrievanceTranslator, pickGrievanceLanguage } from '../data/duplicateGrievanceStrings';
import { createDemoGrievanceClient, createHttpGrievanceClient } from '../services/duplicateGrievanceClient';

const LETTERS = 'abcdefghjkmnpqrstuvwxyz';
const ROLE_KEYS = { citizen: 'role.citizen', intake: 'role.intake', reviewer: 'role.reviewer', supervisor: 'role.supervisor', auditor: 'role.auditor' };
const BAND_TEXT = { suggest: 'strong suggestion', review: 'needs a closer look' };
const STATUS_TEXT = { pending: 'Waiting for review', confirmed: 'Linked (confirmed)', rejected: 'Not the same issue (rejected)', undone: 'Link removed' };
const DETECTION_TEXT = { pending: 'not checked yet', ok: 'checked', degraded: 'checked with the word-overlap fallback', unavailable: 'check failed: manual triage', invalid: 'could not be checked', skipped: 'not checked (text removed)' };

const panel = { padding: '1.1rem', marginBottom: '1rem' };
const heading2 = { marginTop: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '0.45rem' };
const touch = { minHeight: '44px' };
const fieldInput = { width: '100%', padding: '0.55rem', minHeight: '44px', boxSizing: 'border-box' };
const label = { display: 'block', fontWeight: 600, margin: '0.6rem 0 0.25rem' };
const hint = { display: 'block', fontSize: '0.9rem', opacity: 0.85, margin: '0.2rem 0' };
const twoColumns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' };
const card = { border: '1px solid rgba(127,127,127,0.35)', borderRadius: '8px', padding: '0.75rem', marginBottom: '0.75rem' };
const tableWrap = { overflowX: 'auto' };
const table = { width: '100%', minWidth: '560px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.95rem' };
const cell = { padding: '0.45rem 0.5rem', borderBottom: '1px solid rgba(127,127,127,0.25)', verticalAlign: 'top' };

const EMPTY = { status: 'loading', errorCode: '', config: null, me: null, mine: [], notifications: null, complaints: [], queue: null, confirmed: [], appeals: [], audit: null };

/** ISO time as "YYYY-MM-DD HH:MM UTC": deterministic, no locale surprises. */
const when = (iso) => (typeof iso === 'string' && iso.length >= 16 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '');
const fixed = (n, d = 2) => (typeof n === 'number' ? n.toFixed(d) : '-');

function newRequestId() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  return `req-${Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('')}`;
}

function errorText(t, result) {
  if (!result || result.ok) return '';
  if (result.code === 'invalid_complaint') {
    const fields = (result.errors || []).map((e) => (String(e).startsWith('unknown:') ? String(e).slice(8) : t(`field.${e}`)));
    return t('error.invalid_complaint', { fields: fields.join(', ') });
  }
  const text = t(`error.${result.code}`);
  return text === `error.${result.code}` ? `${t('error.request_failed')} (${result.code})` : text;
}

function Notice({ tone = 'info', children, live = false }) {
  const colors = { info: '#3b82f6', ok: '#10b981', warn: '#f59e0b', error: '#ef4444' };
  const Icon = tone === 'error' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : ShieldCheck;
  return (
    <div
      role={tone === 'error' ? 'alert' : live ? 'status' : undefined}
      aria-live={tone !== 'error' && live ? 'polite' : undefined}
      className="glass-panel"
      style={{ padding: '0.8rem 1rem', marginBottom: '0.9rem', borderLeft: `4px solid ${colors[tone]}`, display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}
    >
      <Icon size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
      <div>{children}</div>
    </div>
  );
}

function Result({ result, t, okText }) {
  if (!result) return null;
  if (result.ok) return <Notice tone="ok" live>{okText}</Notice>;
  return <Notice tone="error">{errorText(t, result)}</Notice>;
}

function ReasonField({ id, value, onChange, labelText, hintText }) {
  return (
    <>
      <label htmlFor={id} style={label}>{labelText}</label>
      <span id={`${id}-hint`} style={hint}>{hintText}</span>
      <textarea id={id} aria-describedby={`${id}-hint`} value={value} onChange={(e) => onChange(e.target.value)} rows={3} maxLength={500} required style={{ ...fieldInput, minHeight: '88px' }} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Citizen and intake
// ---------------------------------------------------------------------------

function ComplaintFields({ idPrefix, config, value, onChange, t }) {
  const assets = config.assets.filter((a) => a.ward === value.ward);
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value, ...(key === 'ward' ? { assetId: '' } : {}) });
  return (
    <>
      <label htmlFor={`${idPrefix}-ward`} style={label}>{t('file.ward')}</label>
      <select id={`${idPrefix}-ward`} value={value.ward} onChange={set('ward')} required style={fieldInput}>
        <option value="">-</option>
        {config.wards.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
      </select>
      <label htmlFor={`${idPrefix}-asset`} style={label}>{t('file.asset')}</label>
      <select id={`${idPrefix}-asset`} value={value.assetId} onChange={set('assetId')} style={fieldInput} disabled={!value.ward}>
        <option value="">{t('file.assetNone')}</option>
        {assets.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      <label htmlFor={`${idPrefix}-category`} style={label}>{t('file.category')}</label>
      <select id={`${idPrefix}-category`} value={value.category} onChange={set('category')} required style={fieldInput}>
        <option value="">-</option>
        {config.categories.map((c) => <option key={c} value={c}>{t(`category.${c}`)}</option>)}
      </select>
      <label htmlFor={`${idPrefix}-language`} style={label}>{t('file.language')}</label>
      <select id={`${idPrefix}-language`} value={value.language} onChange={set('language')} style={fieldInput}>
        {config.complaintLanguages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
      <label htmlFor={`${idPrefix}-text`} style={label}>{t('file.text')}</label>
      <span id={`${idPrefix}-text-hint`} style={hint}>{t('file.textHint')}</span>
      <textarea id={`${idPrefix}-text`} aria-describedby={`${idPrefix}-text-hint`} value={value.text} onChange={set('text')} rows={4} maxLength={2000} required style={{ ...fieldInput, minHeight: '110px' }} />
    </>
  );
}

function FileComplaintForm({ config, staff, lang, onFile, t }) {
  const blank = { ward: '', assetId: '', category: '', language: lang, text: '', channel: staff ? 'call_centre' : 'web', receivedAt: '' };
  const [value, setValue] = useState(blank);
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = { clientRequestId: requestId, channel: value.channel, ward: value.ward, category: value.category, language: value.language, text: value.text };
    if (value.assetId) body.assetId = value.assetId;
    if (staff && value.receivedAt) body.receivedAt = new Date(value.receivedAt).toISOString();
    const r = await onFile(body);
    setBusy(false);
    setResult(r);
    if (r.ok) {
      setValue(blank);
      setRequestId(newRequestId());
    }
  };

  const id = staff ? 'dg-intake' : 'dg-file';
  return (
    <section className="glass-panel" style={panel} aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} style={heading2}><ClipboardList size={18} aria-hidden="true" />{staff ? 'Enter an e-mail or call-centre complaint' : t('file.heading')}</h2>
      {staff ? (
        <p style={{ marginTop: 0 }}>
          Type in what the person wrote or said. Leave out their name, phone number and e-mail address: they follow the complaint with the
          tracking code you give them. There is no mail or telephone integration; you enter these by hand.
        </p>
      ) : <p style={{ marginTop: 0 }}>{t('file.checkNote')}</p>}
      <form onSubmit={submit} noValidate={false}>
        {staff ? (
          <>
            <label htmlFor={`${id}-channel`} style={label}>Received through</label>
            <select id={`${id}-channel`} value={value.channel} onChange={(e) => setValue({ ...value, channel: e.target.value })} style={fieldInput}>
              {config.channels.staff.map((c) => <option key={c} value={c}>{t(`channel.${c}`)}</option>)}
            </select>
            <label htmlFor={`${id}-received`} style={label}>Received at (optional, up to 30 days ago)</label>
            <input id={`${id}-received`} type="datetime-local" value={value.receivedAt} onChange={(e) => setValue({ ...value, receivedAt: e.target.value })} style={fieldInput} />
          </>
        ) : null}
        <ComplaintFields idPrefix={id} config={config} value={value} onChange={setValue} t={t} />
        <button type="submit" className="btn btn-primary" style={{ ...touch, marginTop: '0.8rem' }} disabled={busy}>{busy ? t('file.sending') : t('file.submit')}</button>
      </form>
      {result && result.ok ? (
        <Notice tone="ok" live>
          <p style={{ margin: 0 }}>{t('file.done', { code: result.trackingCode })}</p>
          {staff && result.detection ? (
            <p style={{ margin: '0.4rem 0 0' }}>
              Duplicate check: {DETECTION_TEXT[result.detectionStatus] || result.detectionStatus}; {result.detection.retrieval.fetched} complaint(s) read from the
              {' '}{result.detection.retrieval.strategy} index, {result.detection.candidates.length} possible duplicate(s) sent to review.
            </p>
          ) : null}
        </Notice>
      ) : <Result result={result} t={t} okText="" />}
    </section>
  );
}

function LinkLine({ link, t }) {
  return (
    <li style={{ marginBottom: '0.3rem' }}>
      {t(`link.${link.status}`)}
      {link.decidedAt ? ` (${when(link.decidedAt)})` : ''}
      {link.appeal ? <> {t(`appeal.${link.appeal.status}`)}</> : null}
    </li>
  );
}

function CorrectionForm({ complaint, config, onCorrect, onClose, t }) {
  const [value, setValue] = useState({ ward: complaint.ward, assetId: complaint.assetId || '', category: complaint.category, language: complaint.language || 'en', text: complaint.text || '' });
  const [result, setResult] = useState(null);
  const id = `dg-correct-${complaint.complaintId}`;
  const submit = async (e) => {
    e.preventDefault();
    const r = await onCorrect(complaint.complaintId, { ...value, assetId: value.assetId || null, expectedVersion: complaint.version });
    setResult(r);
  };
  return (
    <form onSubmit={submit} aria-labelledby={`${id}-heading`} style={{ ...card, marginTop: '0.5rem' }}>
      <h4 id={`${id}-heading`} style={{ margin: 0 }}>{t('correct.heading', { ref: complaint.ref })}</h4>
      <ComplaintFields idPrefix={id} config={config} value={value} onChange={setValue} t={t} />
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.7rem' }}>
        <button type="submit" className="btn btn-primary" style={touch}>{t('correct.save')}</button>
        <button type="button" className="btn btn-secondary" style={touch} onClick={onClose}>{t('correct.cancel')}</button>
      </div>
      <Result result={result} t={t} okText={t('correct.saved')} />
    </form>
  );
}

function AppealForm({ complaint, link, onAppeal, onClose, t }) {
  const [reason, setReason] = useState('');
  const [result, setResult] = useState(null);
  const id = `dg-appeal-${link.pairId}`;
  const submit = async (e) => {
    e.preventDefault();
    setResult(await onAppeal(link.pairId, { complaintId: complaint.complaintId, reason }));
  };
  return (
    <form onSubmit={submit} aria-labelledby={`${id}-heading`} style={{ ...card, marginTop: '0.5rem' }}>
      <h4 id={`${id}-heading`} style={{ margin: 0 }}>{t('appeal.heading', { ref: complaint.ref })}</h4>
      <ReasonField id={`${id}-reason`} value={reason} onChange={setReason} labelText={t('appeal.reason')} hintText={t('appeal.reasonHint')} />
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.7rem' }}>
        <button type="submit" className="btn btn-primary" style={touch}>{t('appeal.send')}</button>
        <button type="button" className="btn btn-secondary" style={touch} onClick={onClose}>{t('correct.cancel')}</button>
      </div>
      <Result result={result} t={t} okText={t('appeal.sent')} />
    </form>
  );
}

function MyComplaints({ items, config, onCorrect, onAppeal, t }) {
  const [open, setOpen] = useState(null); // { kind, id }
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-mine-heading">
      <h2 id="dg-mine-heading" style={heading2}><ClipboardList size={18} aria-hidden="true" />{t('mine.heading')}</h2>
      {items.length === 0 ? <p>{t('mine.empty')}</p> : null}
      {items.map((c) => (
        <article key={c.complaintId} style={card} aria-labelledby={`dg-mine-${c.complaintId}`}>
          <h3 id={`dg-mine-${c.complaintId}`} style={{ margin: '0 0 0.3rem', fontSize: '1.05rem' }}>{c.ref}: {t(`category.${c.category}`)}</h3>
          <p style={{ margin: '0 0 0.3rem' }}>{t('mine.received', { date: when(c.receivedAt), channel: t(`channel.${c.channel}`) })}</p>
          <p style={{ margin: '0 0 0.3rem' }}>{t('track.code')}: <strong>{c.trackingCode}</strong></p>
          {c.textRemoved ? <p><em>{t('mine.textRemoved')}</em></p> : <p lang={c.language || undefined} style={{ whiteSpace: 'pre-wrap' }}>{c.text}</p>}
          {c.revisions.length ? <p style={hint}>{t('mine.corrections', { count: c.revisions.length })}</p> : null}
          {c.links.length ? <ul style={{ paddingLeft: '1.2rem' }}>{c.links.map((l) => <LinkLine key={l.pairId} link={l} t={t} />)}</ul> : <p style={hint}>{t('mine.noLinks')}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {!c.textRemoved ? (
              <button type="button" className="btn btn-secondary" style={touch} aria-expanded={open?.kind === 'correct' && open.id === c.complaintId}
                onClick={() => setOpen(open?.kind === 'correct' && open.id === c.complaintId ? null : { kind: 'correct', id: c.complaintId })}>
                {t('mine.correct')}
              </button>
            ) : null}
            {c.links.filter((l) => l.canAppeal).map((l) => (
              <button key={l.pairId} type="button" className="btn btn-secondary" style={touch} aria-expanded={open?.kind === 'appeal' && open.id === l.pairId}
                onClick={() => setOpen(open?.kind === 'appeal' && open.id === l.pairId ? null : { kind: 'appeal', id: l.pairId })}>
                {t('mine.appeal')}
              </button>
            ))}
          </div>
          {open?.kind === 'correct' && open.id === c.complaintId ? <CorrectionForm complaint={c} config={config} onCorrect={onCorrect} onClose={() => setOpen(null)} t={t} /> : null}
          {c.links.filter((l) => open?.kind === 'appeal' && open.id === l.pairId).map((l) => (
            <AppealForm key={l.pairId} complaint={c} link={l} onAppeal={onAppeal} onClose={() => setOpen(null)} t={t} />
          ))}
        </article>
      ))}
    </section>
  );
}

function NotificationsPanel({ data, onRead, t }) {
  if (!data) return null;
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-notif-heading">
      <h2 id="dg-notif-heading" style={heading2}><Bell size={18} aria-hidden="true" />{t('notif.heading')} <span style={{ fontWeight: 400, fontSize: '0.95rem' }}>({t('notif.unread', { count: data.unread })})</span></h2>
      {data.items.length === 0 ? <p>{t('notif.empty')}</p> : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {data.items.map((n) => (
            <li key={n.id} style={{ ...card, display: 'flex', gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div>
                <strong>{n.read ? t('notif.read') : t('notif.new')}</strong> · {when(n.createdAt)}
                <p style={{ margin: '0.3rem 0 0' }}>{n.message}</p>
              </div>
              {!n.read ? <button type="button" className="btn btn-secondary" style={touch} onClick={() => onRead(n.id)}>{t('notif.markRead')}</button> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TrackPanel({ onTrack, config, t }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setResult(await onTrack(code));
  };
  const ward = (id) => config?.wards.find((w) => w.id === id)?.label || id;
  const c = result && result.ok ? result.complaint : null;
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-track-heading">
      <h2 id="dg-track-heading" style={heading2}><Search size={18} aria-hidden="true" />{t('track.heading')}</h2>
      <form onSubmit={submit} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 260px' }}>
          <label htmlFor="dg-track-code" style={label}>{t('track.code')}</label>
          <input id="dg-track-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="DG-ABCDE-FGHIJ-KLMNO-PABCD" style={fieldInput} />
        </div>
        <button type="submit" className="btn btn-primary" style={touch}>{t('track.submit')}</button>
      </form>
      {result && !result.ok ? <Notice tone="error">{errorText(t, result)}</Notice> : null}
      {c ? (
        <div role="status" aria-live="polite" style={{ marginTop: '0.75rem' }}>
          <p style={{ margin: '0 0 0.3rem' }}>{t('track.result', { ref: c.ref, category: t(`category.${c.category}`), ward: ward(c.ward), date: when(c.receivedAt) })}</p>
          {c.links.length ? <ul style={{ paddingLeft: '1.2rem' }}>{c.links.map((l, i) => <LinkLine key={i} link={l} t={t} />)}</ul> : <p style={hint}>{t('mine.noLinks')}</p>}
          {c.notifications.length ? (
            <ul style={{ paddingLeft: '1.2rem' }}>{c.notifications.map((n) => <li key={n.id}>{when(n.createdAt)}: {n.message}</li>)}</ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ClaimPanel({ onClaim, t }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setResult(await onClaim({ trackingCode: code }));
  };
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-claim-heading">
      <h2 id="dg-claim-heading" style={heading2}><ShieldCheck size={18} aria-hidden="true" />{t('claim.heading')}</h2>
      <p id="dg-claim-hint" style={{ marginTop: 0 }}>{t('claim.hint')}</p>
      <form onSubmit={submit} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 260px' }}>
          <label htmlFor="dg-claim-code" style={label}>{t('track.code')}</label>
          <input id="dg-claim-code" aria-describedby="dg-claim-hint" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} style={fieldInput} />
        </div>
        <button type="submit" className="btn btn-primary" style={touch}>{t('claim.submit')}</button>
      </form>
      <Result result={result} t={t} okText={result && result.ok ? t('claim.done', { ref: result.ref }) : ''} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

function StaffComplaint({ c, t, wardLabel }) {
  if (!c) return <div style={card}>Complaint not available.</div>;
  return (
    <div style={card}>
      <h4 style={{ margin: '0 0 0.3rem' }}>{c.ref}</h4>
      <p style={{ margin: '0 0 0.3rem' }}>
        {t(`channel.${c.channel}`)} · received {when(c.receivedAt)} · {t(`category.${c.category}`)} · {wardLabel(c.ward)}
        {c.assetId ? ` · asset ${c.assetId}` : ' · no asset given'} · language {c.language || 'not given'}
      </p>
      {c.textRemoved ? <p><em>Text removed under the retention policy.</em></p> : <p lang={c.language || undefined} style={{ whiteSpace: 'pre-wrap', margin: '0.3rem 0' }}>{c.text}</p>}
      {c.corrections ? <p style={hint}>Corrected by the complainant {c.corrections} time(s); last change: {c.lastCorrectedFields.join(', ')}.</p> : null}
    </div>
  );
}

function PairCard({ pair, onDecide, onUndo, onResolve, t, wardLabel }) {
  const [decision, setDecision] = useState('confirm');
  const [outcome, setOutcome] = useState('upheld');
  const [reason, setReason] = useState('');
  const [result, setResult] = useState(null);
  const id = `dg-pair-${pair.pairId}`;
  const k = pair.constraints;
  const appealOpen = pair.appeal && pair.appeal.status === 'open';
  const act = async (e) => {
    e.preventDefault();
    let r;
    if (pair.status === 'pending') r = await onDecide(pair.pairId, { decision, reason, expectedVersion: pair.version });
    else if (appealOpen) r = await onResolve(pair.pairId, { outcome, reason });
    else r = await onUndo(pair.pairId, { reason });
    setResult(r);
  };
  return (
    <article style={card} aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} style={{ margin: '0 0 0.4rem', fontSize: '1.05rem' }}>
        {pair.complaints.length ? `${pair.complaints[0]?.ref} and ${pair.complaints[1]?.ref}` : pair.pairId}: {STATUS_TEXT[pair.status]}
      </h3>
      <p style={{ margin: '0 0 0.5rem' }}>
        Score <strong>{fixed(pair.score)}</strong> ({BAND_TEXT[pair.band] || pair.band}). Suggestions are advisory: a person decides, and both complaints stay separate.
        {pair.degraded ? ' Scored with the word-overlap fallback because the embedder failed.' : ''}
      </p>
      <div style={twoColumns}>
        {pair.complaints.map((c, i) => <StaffComplaint key={c ? c.complaintId : i} c={c} t={t} wardLabel={wardLabel} />)}
      </div>
      <div style={twoColumns}>
        <div>
          <h4 style={{ margin: '0.3rem 0' }}>Why it was suggested</h4>
          <ul style={{ paddingLeft: '1.2rem', margin: 0 }}>{pair.explanation.map((e) => <li key={e.code}>{e.text}</li>)}</ul>
          {pair.crossLanguage ? (
            <p style={hint}><strong>Different languages.</strong> The built-in similarity is lexical and does not match across languages, so a low wording score here says nothing about whether they describe the same issue.</p>
          ) : null}
        </div>
        <div>
          <h4 style={{ margin: '0.3rem 0' }}>Matching constraints</h4>
          <ul style={{ paddingLeft: '1.2rem', margin: 0 }}>
            <li>Same ward required: {wardLabel(k.ward)}</li>
            <li>Asset: {k.assetRule === 'same_asset' ? 'same asset on both' : 'not given on at least one, counted as unknown'}</li>
            <li>Filed {k.hoursApart} h apart; window {k.timeWindowHours} h</li>
            <li>Parts: wording {fixed(pair.components.semantic)}, asset {fixed(pair.components.asset)}, time {fixed(pair.components.time)}; weights {k.weightSemantic} / {k.weightAsset} / {k.weightTime}</li>
            <li>Bands: suggest at {fixed(k.suggestMin)} or more, review at {fixed(k.reviewMin)} or more</li>
            <li>Found through the {k.retrieval} index ({pair.retrieved} complaint(s) read); rules {pair.ruleVersion}, model {pair.modelVersion}</li>
          </ul>
          {pair.recheck ? (
            <p style={hint}>
              Checked again after a {pair.recheck.trigger === 'correction' ? 'correction' : 'recheck'} on {when(pair.recheck.at)}:{' '}
              {pair.recheck.pass ? `still a possible duplicate (score ${fixed(pair.recheck.score)}).` : `no longer passes (${pair.recheck.reasons.join(', ') || 'below threshold'}).`}
            </p>
          ) : null}
        </div>
      </div>
      <details style={{ marginTop: '0.5rem' }}>
        <summary style={{ cursor: 'pointer', minHeight: '32px' }}><History size={14} aria-hidden="true" /> Review history ({pair.history.length})</summary>
        {pair.history.length === 0 ? <p>No decisions yet. Proposed {when(pair.createdAt)}.</p> : (
          <ol style={{ paddingLeft: '1.2rem' }}>
            {pair.history.map((h, i) => <li key={i}>{when(h.at)}: {h.action.replace(/_/g, ' ')} by {h.by}{h.reason ? ` (${h.reason})` : ''}</li>)}
          </ol>
        )}
        {pair.decisionReason ? <p>Decision reason: {pair.decisionReason}</p> : null}
        {pair.appeal ? <p>Appeal ({pair.appeal.status}) on {when(pair.appeal.at)}: {pair.appeal.reason}{pair.appeal.resolution ? `. Resolution: ${pair.appeal.resolution}` : ''}</p> : null}
      </details>
      {pair.status === 'pending' || pair.status === 'confirmed' ? (
        <form onSubmit={act} style={{ marginTop: '0.6rem' }} aria-label={`Decision for ${pair.pairId}`}>
          {pair.status === 'pending' ? (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 600 }}>Decision</legend>
              {[['confirm', 'Same issue: link them'], ['reject', 'Not the same issue']].map(([v, text]) => (
                <label key={v} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minHeight: '44px' }}>
                  <input type="radio" name={`${id}-decision`} value={v} checked={decision === v} onChange={() => setDecision(v)} /> {text}
                </label>
              ))}
            </fieldset>
          ) : null}
          {appealOpen ? (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 600 }}>Appeal outcome</legend>
              {pair.decidedByYou ? <p style={hint}>You confirmed this link, so a different reviewer must resolve the appeal.</p> : null}
              {[['upheld', 'Keep the link'], ['reversed', 'Remove the link']].map(([v, text]) => (
                <label key={v} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minHeight: '44px' }}>
                  <input type="radio" name={`${id}-outcome`} value={v} checked={outcome === v} onChange={() => setOutcome(v)} /> {text}
                </label>
              ))}
            </fieldset>
          ) : null}
          <ReasonField id={`${id}-reason`} value={reason} onChange={setReason} labelText="Reason (kept in the review history)" hintText="5 to 500 characters. No names or contact details." />
          <button type="submit" className="btn btn-primary" style={{ ...touch, marginTop: '0.6rem' }}>
            {pair.status === 'pending' ? 'Save decision' : appealOpen ? 'Resolve appeal' : 'Undo this link'}
          </button>
          <Result result={result} t={t} okText="Saved." />
        </form>
      ) : null}
    </article>
  );
}

function ReviewSection({ id, title, empty, items, constraints, actions, t, wardLabel }) {
  return (
    <section className="glass-panel" style={panel} aria-labelledby={id}>
      <h2 id={id} style={heading2}><GitCompare size={18} aria-hidden="true" />{title} ({items.length})</h2>
      {constraints ? (
        <p style={hint}>
          Candidates come from an indexed search: same ward, same asset or none, filed within {constraints.timeWindowHours} h. Rules {constraints.ruleVersion};
          similarity {constraints.embedder}.
        </p>
      ) : null}
      {items.length === 0 ? <p>{empty}</p> : items.map((p) => <PairCard key={`${p.pairId}-${p.version}`} pair={p} {...actions} t={t} wardLabel={wardLabel} />)}
    </section>
  );
}

function ComplaintsTable({ items, canRecheck, onRecheck, t, wardLabel }) {
  const [message, setMessage] = useState(null);
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-complaints-heading">
      <h2 id="dg-complaints-heading" style={heading2}><ClipboardList size={18} aria-hidden="true" />Recent complaints in your wards ({items.length})</h2>
      {message ? <Notice tone={message.ok ? 'ok' : 'error'} live>{message.ok ? `Checked again: ${message.candidates.length} possible duplicate(s).` : errorText(t, message)}</Notice> : null}
      {items.length === 0 ? <p>No complaints yet.</p> : (
        <div style={tableWrap} role="region" aria-labelledby="dg-complaints-heading" tabIndex={0}>
          <table style={table}>
            <thead><tr><th style={cell} scope="col">Complaint</th><th style={cell} scope="col">Channel</th><th style={cell} scope="col">Ward</th><th style={cell} scope="col">Received</th><th style={cell} scope="col">Duplicate check</th>{canRecheck ? <th style={cell} scope="col">Action</th> : null}</tr></thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.complaintId}>
                  <td style={cell}>{c.ref} ({t(`category.${c.category}`)})</td>
                  <td style={cell}>{t(`channel.${c.channel}`)}</td>
                  <td style={cell}>{wardLabel(c.ward)}</td>
                  <td style={cell}>{when(c.receivedAt)}</td>
                  <td style={cell}>{DETECTION_TEXT[c.detection.status] || c.detection.status}{c.triage === 'manual' ? ' (manual triage)' : ''}{c.detection.truncated ? ' (search limit reached)' : ''}</td>
                  {canRecheck ? <td style={cell}><button type="button" className="btn btn-secondary" style={touch} onClick={async () => setMessage(await onRecheck(c.complaintId))}>Check again<span className="sr-only"> {c.ref}</span></button></td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SupervisorPanel({ audit, canRetention, onRetention, retention }) {
  const [run, setRun] = useState(null);
  return (
    <section className="glass-panel" style={panel} aria-labelledby="dg-audit-heading">
      <h2 id="dg-audit-heading" style={heading2}><ShieldCheck size={18} aria-hidden="true" />Retention and audit</h2>
      {retention ? (
        <p>
          Complaint text is removed {retention.complaintTextDays} days after filing (held while an appeal is open). Unreviewed and rejected pairs are deleted after
          {' '}{retention.unconfirmedPairDays} days, notifications after {retention.notificationDays} days. Confirmed and undone links keep ids and history only.
        </p>
      ) : null}
      {canRetention ? (
        <>
          <button type="button" className="btn btn-secondary" style={touch} onClick={async () => setRun(await onRetention())}>Run retention now</button>
          {run ? (
            <Notice tone={run.ok ? 'ok' : 'error'} live>
              {run.ok ? `Text removed from ${run.counts.textRemoved} complaint(s), ${run.counts.heldForAppeal} held for an open appeal, ${run.counts.pairsDeleted} pair(s) and ${run.counts.notificationsDeleted} notification(s) deleted.` : `Retention did not run (${run.code}).`}
            </Notice>
          ) : null}
        </>
      ) : null}
      {audit ? (
        <>
          <p>
            Audit chain: {audit.verification.ok ? 'intact' : `broken at entry ${audit.verification.brokenAt}`} ({audit.verification.checked} latest entries checked).
            Entries hold ids, scores and versions, never complaint text.
          </p>
          <div style={tableWrap} role="region" aria-label="Audit entries" tabIndex={0}>
            <table style={table}>
              <thead><tr><th style={cell} scope="col">#</th><th style={cell} scope="col">Time</th><th style={cell} scope="col">Event</th><th style={cell} scope="col">Role</th><th style={cell} scope="col">Record</th></tr></thead>
              <tbody>
                {audit.entries.slice(-40).reverse().map((e) => (
                  <tr key={e.seq}><td style={cell}>{e.seq}</td><td style={cell}>{when(new Date(e.at).toISOString())}</td><td style={cell}>{e.type}{e.permission ? ` (${e.permission})` : ''}</td><td style={cell}>{e.actorRole || '-'}</td><td style={cell}>{e.caseId || e.complaintId || '-'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

async function loadSnapshot(client, lang) {
  const [config, me] = await Promise.all([client.config(), client.whoami()]);
  if (!config.ok) return { ...EMPTY, status: 'error', errorCode: config.code };
  if (!me.ok) return { ...EMPTY, status: me.code === 'authentication_required' ? 'guest' : 'error', errorCode: me.code, config };
  const perms = new Set(me.actor.permissions);
  const results = await Promise.all([
    perms.has('own_complaints') ? client.mine() : null,
    perms.has('notifications') ? client.notifications(lang) : null,
    perms.has('list_complaints') ? client.complaints({ limit: 50 }) : null,
    perms.has('queue') ? client.queue({ lang }) : null,
    perms.has('queue') ? client.queue({ status: 'confirmed', lang, limit: 20 }) : null,
    perms.has('resolve_appeal') ? client.appeals({ lang }) : null,
    perms.has('audit') ? client.auditLog() : null,
  ]);
  const failed = results.find((r) => r && !r.ok);
  if (failed) return { ...EMPTY, status: 'error', errorCode: failed.code, config, me };
  const [mine, notifications, complaints, queue, confirmed, appeals, audit] = results;
  return {
    status: 'ready',
    errorCode: '',
    config,
    me,
    mine: mine ? mine.items : [],
    notifications,
    complaints: complaints ? complaints.items : [],
    queue,
    confirmed: confirmed ? confirmed.items.filter((p) => !(p.appeal && p.appeal.status === 'open')) : [],
    appeals: appeals ? appeals.items : [],
    audit,
  };
}

export default function DuplicateGrievanceWorkspace() {
  const auth = useOptionalAuth();
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const lang = pickGrievanceLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createGrievanceTranslator(lang), [lang]);
  const live = Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  // Clerk's getToken reads the current session each time it is called, so it is captured once.
  const [client] = useState(() => (live ? createHttpGrievanceClient({ getToken: auth.getSessionToken }) : createDemoGrievanceClient()));
  const [person, setPerson] = useState(() => (client.mode === 'demo' ? client.person() : null));
  const [view, setView] = useState(EMPTY);
  const [reloadKey, setReloadKey] = useState(0);
  const [flash, setFlash] = useState(null);

  useEffect(() => {
    let cancelled = false;
    loadSnapshot(client, lang).then((snapshot) => {
      if (!cancelled) setView(snapshot);
    });
    return () => { cancelled = true; };
  }, [client, reloadKey, person, lang]);

  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  const after = useCallback((fn) => async (...args) => {
    const r = await fn(...args);
    if (r && r.ok) refresh();
    return r;
  }, [refresh]);

  const changeLanguage = (code) => {
    if (languageContext && typeof languageContext.setLanguage === 'function') languageContext.setLanguage(code);
    else setLocalLanguage(code);
  };
  const changePerson = (key) => {
    client.setPerson(key);
    setPerson(key);
    setFlash(null);
    setView((prev) => ({ ...prev, status: 'loading' }));
  };
  // Staff actions move the pair to another list, so the confirmation is shown at page level.
  const staffAction = (fn, text) => async (...args) => {
    const r = await fn(...args);
    if (r && r.ok) {
      setFlash(text);
      refresh();
    }
    return r;
  };

  const perms = new Set(view.me && view.me.ok ? view.me.actor.permissions : []);
  const actor = view.me && view.me.ok ? view.me.actor : null;
  const wardLabel = (id) => view.config?.wards?.find((w) => w.id === id)?.label || id;
  const actions = {
    onDecide: staffAction(client.decide, 'Decision saved. The pair moved out of the review queue.'),
    onUndo: staffAction(client.undo, 'Link removed. Both complainants were notified.'),
    onResolve: staffAction(client.resolveAppeal, 'Appeal resolved. The complainant who appealed was notified.'),
  };

  return (
    <div className="section" aria-labelledby="dg-heading">
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '0 0.75rem' }}>
        <header className="glass-panel" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
          <h1 id="dg-heading" style={{ margin: 0, fontSize: '1.6rem' }}>{t('title')}</h1>
          <p style={{ margin: '0.4rem 0 0.6rem', opacity: 0.9 }}>{t('intro')}</p>
          <label htmlFor="dg-language" style={{ fontWeight: 600, marginRight: '0.5rem' }}>{t('language')}</label>
          <select id="dg-language" value={lang} onChange={(e) => changeLanguage(e.target.value)} style={{ ...touch, padding: '0.4rem' }}>
            {GRIEVANCE_UI_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </header>

        <Notice tone="info">{t('privacy')}</Notice>

        {client.mode === 'demo' ? (
          <Notice tone="warn">
            <p style={{ margin: '0 0 0.5rem' }}>{t('mode.demo')}</p>
            <label htmlFor="dg-demo-person" style={{ fontWeight: 600, marginRight: '0.5rem' }}>{t('demo.role')}</label>
            <select id="dg-demo-person" value={person} onChange={(e) => changePerson(e.target.value)} style={{ ...touch, padding: '0.4rem' }}>
              {client.people.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </Notice>
        ) : null}

        {actor ? (
          <p style={{ margin: '0 0 0.9rem' }}>
            {t('you.as', { role: t(ROLE_KEYS[actor.role] || actor.role) })}
            {actor.role !== 'citizen' ? ` Wards: ${actor.jurisdiction === '*' ? 'all' : actor.jurisdiction.join(', ') || 'none assigned'}.` : ''}
            {view.me.storage === 'memory' && client.mode === 'live' ? ` ${t('mode.liveMemory')}` : ''}
          </p>
        ) : null}

        {view.status === 'loading' ? <div className="glass-panel" role="status" aria-live="polite" style={panel}>{t('loading')}</div> : null}

        {view.status === 'error' ? (
          <Notice tone="error">
            <p style={{ margin: '0 0 0.5rem' }}>{errorText(t, { ok: false, code: view.errorCode })}</p>
            <button type="button" className="btn btn-secondary" style={touch} onClick={() => { setView((p) => ({ ...p, status: 'loading' })); refresh(); }}>{t('retry')}</button>
          </Notice>
        ) : null}

        {view.status === 'guest' ? (
          <>
            <Notice tone="warn"><p style={{ margin: 0 }}>{t('error.authentication_required')} <a href="/login">Sign in</a></p></Notice>
            <TrackPanel onTrack={(code) => client.track(code, lang)} config={view.config} t={t} />
          </>
        ) : null}

        {view.status === 'ready' ? (
          <>
            {flash ? <Notice tone="ok" live>{flash}</Notice> : null}
            {perms.has('notifications') ? <NotificationsPanel data={view.notifications} onRead={after(client.markRead)} t={t} /> : null}
            {perms.has('file_citizen') ? <FileComplaintForm key={`file-${person}`} config={view.config} staff={false} lang={lang} onFile={after(client.file)} t={t} /> : null}
            {perms.has('own_complaints') ? <MyComplaints key={`mine-${person}`} items={view.mine} config={view.config} onCorrect={after(client.correct)} onAppeal={after(client.appeal)} t={t} /> : null}
            {perms.has('claim') ? <ClaimPanel key={`claim-${person}`} onClaim={after(client.claim)} t={t} /> : null}
            {perms.has('file_staff') ? <FileComplaintForm key={`intake-${person}`} config={view.config} staff lang={lang} onFile={after(client.file)} t={t} /> : null}
            {perms.has('queue') ? (
              <ReviewSection id="dg-queue-heading" title="Possible duplicates waiting for review" empty="Nothing is waiting for review in your wards."
                items={view.queue.items} constraints={view.queue.constraints} actions={actions} t={t} wardLabel={wardLabel} />
            ) : null}
            {perms.has('resolve_appeal') ? (
              <ReviewSection id="dg-appeals-heading" title="Open appeals" empty="No open appeals." items={view.appeals} actions={actions} t={t} wardLabel={wardLabel} />
            ) : null}
            {perms.has('queue') ? (
              <ReviewSection id="dg-confirmed-heading" title="Confirmed links (undo a wrong link)" empty="No confirmed links." items={view.confirmed} actions={actions} t={t} wardLabel={wardLabel} />
            ) : null}
            {perms.has('list_complaints') ? <ComplaintsTable items={view.complaints} canRecheck={perms.has('recheck')} onRecheck={after(client.recheck)} t={t} wardLabel={wardLabel} /> : null}
            {perms.has('audit') ? <SupervisorPanel audit={view.audit} canRetention={perms.has('retention')} onRetention={after(client.runRetention)} retention={view.config.retention} /> : null}
            <TrackPanel key={`track-${person}`} onTrack={(code) => client.track(code, lang)} config={view.config} t={t} />
          </>
        ) : null}
      </div>
    </div>
  );
}
