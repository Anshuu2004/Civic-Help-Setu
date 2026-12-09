import { useState, useMemo } from 'react';
import {
  seedSyntheticGrievances,
  getReminderDashboard,
  previewReminder,
  sendReminder,
  listReminders,
  getReminderAuditLog,
  updateReminderConfig,
  resetReminderStore,
  DEFAULT_REMINDER_CONFIG,
} from '../services/overdueGrievanceReminderService.js';

const IDENTITIES = [
  { key: 'reviewer', label: 'Reviewer (demo, view only)', actor: { role: 'reviewer', id: 'demo-reviewer' } },
  { key: 'supervisor', label: 'Supervisor (demo)', actor: { role: 'supervisor', id: 'demo-supervisor' } },
  { key: 'admin', label: 'Administrator (demo)', actor: { role: 'admin', id: 'demo-admin' } },
  { key: 'citizen', label: 'Citizen (demo, no access)', actor: { role: 'citizen', id: 'demo-citizen' } },
];

const NO_ROWS = [];

const DUE_LABEL = {
  overdue: (r) => `Overdue by ${r.daysOverdue} day${r.daysOverdue === 1 ? '' : 's'}`,
  approaching: (r) => `Due in ${r.daysUntilDue} day${r.daysUntilDue === 1 ? '' : 's'}`,
  on_track: (r) => `On track (${r.daysUntilDue} days left)`,
};

const css = `
.odr-wrap{max-width:1120px;margin:1rem auto;padding:1.25rem;color:#0f172a;background:#f8fafc;border-radius:.75rem}
.odr-card{border:1px solid #cbd5e1;border-radius:.75rem;padding:1rem;background:#fff;margin-top:1rem}
.odr-card h2{font-size:1.1rem;margin:0 0 .6rem}
.odr-btn{min-height:44px;padding:.5rem .9rem;border-radius:.5rem;border:1px solid #1e3a8a;background:#1e3a8a;color:#fff;font-size:.95rem;cursor:pointer}
.odr-btn.secondary{background:#fff;color:#1e3a8a}
.odr-btn:disabled{opacity:.55;cursor:not-allowed}
.odr-btn:focus-visible,.odr-input:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.odr-input{width:100%;box-sizing:border-box;min-height:44px;padding:.45rem .6rem;border:1px solid #475569;border-radius:.5rem;font:inherit}
.odr-field{margin:0 0 1rem}
.odr-field label{font-weight:600;display:block;margin-bottom:.35rem}
.odr-filters{display:grid;grid-template-columns:minmax(0,1fr);gap:.75rem}
@media (min-width:640px){.odr-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
.odr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem;margin:1rem 0 0}
.odr-stat{border:1px solid #cbd5e1;border-radius:.6rem;padding:.6rem;background:#fff}
.odr-stat b{display:block;font-size:1.4rem}
.odr-list{list-style:none;margin:0;padding:0}
.odr-item{border:1px solid #cbd5e1;border-radius:.6rem;padding:.8rem;margin:0 0 .6rem;background:#fff}
.odr-item.overdue{border-left:6px solid #b91c1c}
.odr-item.approaching{border-left:6px solid #b45309}
.odr-item.on_track{border-left:6px solid #047857}
.odr-badge{display:inline-block;padding:.1rem .5rem;border-radius:999px;font-size:.78rem;border:1px solid #475569;margin-right:.35rem}
.odr-badge.official{background:#ecfdf5;border-color:#047857;color:#065f46}
.odr-badge.overdue{background:#fef2f2;border-color:#b91c1c;color:#7f1d1d}
.odr-badge.approaching{background:#fffbeb;border-color:#b45309;color:#78350f}
.odr-badge.on_track{background:#f0fdf4;border-color:#047857;color:#064e3b}
.odr-msg{padding:.6rem .8rem;border-radius:.5rem;margin:.75rem 0;border:1px solid}
.odr-msg.ok{background:#ecfdf5;border-color:#047857;color:#064e3b}
.odr-msg.err{background:#fef2f2;border-color:#b91c1c;color:#7f1d1d}
.odr-msg.info{background:#eff6ff;border-color:#1d4ed8;color:#1e3a8a}
.odr-error{color:#b91c1c;font-size:.88rem;margin:.3rem 0 0}
.odr-draft{background:#f1f5f9;border:1px dashed #475569;border-radius:.5rem;padding:.6rem;margin:.6rem 0}
.odr-scroll{overflow-x:auto}
.odr-table{border-collapse:collapse;width:100%;font-size:.85rem}
.odr-table th,.odr-table td{border-bottom:1px solid #e2e8f0;padding:.35rem .5rem;text-align:left;vertical-align:top}
`;

export default function OverdueGrievanceRemindersWorkspace({ initialIdentity = 'supervisor', options }) {
  const [identityKey, setIdentityKey] = useState(initialIdentity);
  const [dueFilter, setDueFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [composeId, setComposeId] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState('');
  const [noteError, setNoteError] = useState('');
  const [message, setMessage] = useState(null);
  const [configEdits, setConfigEdits] = useState(null);
  const [targetEdits, setTargetEdits] = useState(null);
  const [configErrors, setConfigErrors] = useState({});
  const [nonce, setNonce] = useState(0);

  const identity = IDENTITIES.find((i) => i.key === identityKey) || IDENTITIES[0];
  const actor = identity.actor;

  const data = useMemo(() => {
    void nonce;
    try {
      const seeded = seedSyntheticGrievances(options);
      if (!seeded.ok) throw new Error(seeded.message);
      const dash = getReminderDashboard({ actor, dueState: dueFilter, department: deptFilter }, options);
      if (!dash.ok) return { ok: false, denied: dash.status === 403 || dash.status === 401, error: dash.message };
      const log = getReminderAuditLog({ actor }, options);
      const hist = listReminders({ actor }, options);
      return { ok: true, dash, audit: log.ok ? log.entries : NO_ROWS, reminders: hist.ok ? hist.reminders : NO_ROWS };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not load the dashboard.' };
    }
  }, [actor, dueFilter, deptFilter, options, nonce]);

  const refresh = () => setNonce((n) => n + 1);
  const dash = data.ok ? data.dash : null;
  const rows = dash ? dash.rows : NO_ROWS;
  const config = configEdits || (dash ? dash.config : DEFAULT_REMINDER_CONFIG);
  const targets = targetEdits || (dash ? dash.config.targetDays : DEFAULT_REMINDER_CONFIG.targetDays);
  const isAdmin = actor.role === 'admin';

  const report = (res, okText) => {
    if (res.ok) setMessage({ type: 'ok', text: okText });
    else setMessage({ type: 'err', text: res.message || 'Something went wrong.' });
    refresh();
  };

  const openCompose = (caseId) => {
    setComposeId(caseId);
    setNote('');
    setDraft('');
    setNoteError('');
    setMessage(null);
  };

  const onPreview = () => {
    const res = previewReminder({ actor, caseId: composeId, note }, options);
    if (res.ok) {
      setDraft(res.message);
      setNoteError('');
      setMessage(null);
    } else {
      setDraft('');
      setNoteError(res.errors?.note || '');
      setMessage({ type: 'err', text: res.message });
    }
  };

  const onSend = () => {
    const res = sendReminder({ actor, caseId: composeId, note }, options);
    if (res.ok) {
      setComposeId('');
      setDraft('');
      report(res, `Reminder recorded for ${res.reminder.caseId}. The case status was not changed.`);
    } else {
      setNoteError(res.errors?.note || '');
      report(res, '');
    }
  };

  const onSaveConfig = (e) => {
    e.preventDefault();
    const res = updateReminderConfig({ actor, patch: { ...config, targetDays: targets } }, options);
    setConfigErrors(res.errors || {});
    if (res.ok) {
      setConfigEdits(null);
      setTargetEdits(null);
    }
    report(res, 'Reminder settings saved and recorded in the audit log.');
  };

  const onReset = () => {
    setComposeId('');
    report(resetReminderStore({ actor }, options), 'Demo data reset.');
  };

  const composeRow = rows.find((r) => r.caseId === composeId);

  return (
    <main className="odr-wrap" aria-labelledby="odr-title">
      <style>{css}</style>
      <header>
        <h1 id="odr-title" style={{ fontSize: '1.6rem', margin: '0 0 .35rem' }}>Overdue grievance reminders</h1>
        <p style={{ margin: 0, color: '#334155' }}>
          See open cases that are near or past their response target, and record a reminder to the responsible department. A reminder never closes a case.
        </p>
        <p className="odr-msg info">
          Demo workspace: cases are synthetic and data stays in this browser. Recorded reminders are logged entries only; no email, SMS or notification is sent. Choose who you are acting as below; real sign-in is not connected.
        </p>
        <div style={{ maxWidth: '22rem' }} className="odr-field">
          <label htmlFor="odr-identity">Acting as</label>
          <select id="odr-identity" className="odr-input" value={identityKey} onChange={(e) => { setIdentityKey(e.target.value); setComposeId(''); setMessage(null); setConfigEdits(null); setTargetEdits(null); }}>
            {IDENTITIES.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
          </select>
        </div>
      </header>

      <div role="status" aria-live="polite">{message && message.type === 'ok' && <p className="odr-msg ok">{message.text}</p>}</div>
      <div role="alert">{message && message.type === 'err' && <p className="odr-msg err">{message.text}</p>}</div>

      {!data.ok && (
        <div role="alert" className="odr-msg err">
          <p style={{ margin: '0 0 .5rem' }}>{data.denied ? 'Your role cannot open this dashboard. Switch to a reviewer, supervisor or administrator.' : data.error}</p>
          {!data.denied && <button type="button" className="odr-btn" onClick={refresh}>Retry</button>}
        </div>
      )}

      {data.ok && (
        <>
          <section className="odr-stats" aria-label="Summary">
            <div className="odr-stat"><b>{dash.counts.overdue}</b>Overdue</div>
            <div className="odr-stat"><b>{dash.counts.approaching}</b>Approaching target</div>
            <div className="odr-stat"><b>{dash.counts.on_track}</b>On track</div>
          </section>

          <section className="odr-card" aria-labelledby="odr-cases-h">
            <h2 id="odr-cases-h">Cases against response targets</h2>
            <div className="odr-filters">
              <div className="odr-field">
                <label htmlFor="odr-due">Show</label>
                <select id="odr-due" className="odr-input" value={dueFilter} onChange={(e) => setDueFilter(e.target.value)}>
                  <option value="">All open cases</option>
                  <option value="overdue">Overdue</option>
                  <option value="approaching">Approaching target</option>
                  <option value="on_track">On track</option>
                </select>
              </div>
              <div className="odr-field">
                <label htmlFor="odr-dept">Department</label>
                <select id="odr-dept" className="odr-input" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
                  <option value="">All departments</option>
                  {dash.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            {rows.length === 0 ? <p>No cases match this view.</p> : (
              <ul className="odr-list">
                {rows.map((r) => (
                  <li key={r.caseId} className={`odr-item ${r.dueState}`}>
                    <strong>{r.caseId}</strong> - {r.category} - {r.department}
                    <div style={{ margin: '.4rem 0' }}>
                      <span className="odr-badge official">Official status: {r.officialStatusLabel}</span>
                      <span className={`odr-badge ${r.dueState}`}>{DUE_LABEL[r.dueState](r)}</span>
                      <span className="odr-badge">Target {r.targetDays} days</span>
                    </div>
                    <div style={{ fontSize: '.88rem', color: '#334155' }}>
                      {r.reminderCount > 0 ? `${r.reminderCount} reminder(s) recorded, last on ${r.lastReminderAt.slice(0, 10)}.` : 'No reminders recorded yet.'}
                      {r.cooldownActive && ` Next reminder allowed after ${r.cooldownEndsAt.replace('T', ' ').slice(0, 16)} UTC.`}
                    </div>
                    {dash.canSend && r.dueState !== 'on_track' && (
                      <button
                        type="button"
                        className="odr-btn secondary"
                        style={{ marginTop: '.5rem' }}
                        disabled={r.cooldownActive}
                        aria-label={`Prepare reminder for ${r.caseId}`}
                        onClick={() => openCompose(r.caseId)}
                      >
                        {r.cooldownActive ? 'Reminder recently recorded' : 'Prepare reminder'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!dash.canSend && <p className="odr-msg info">Your role can view this dashboard but cannot record reminders.</p>}
          </section>

          {composeId && composeRow && (
            <section className="odr-card" aria-labelledby="odr-compose-h">
              <h2 id="odr-compose-h">Reminder for {composeId}</h2>
              <div className="odr-field">
                <label htmlFor="odr-note">Optional staff note</label>
                <textarea id="odr-note" className="odr-input" rows={3} value={note} onChange={(e) => { setNote(e.target.value); setDraft(''); }} aria-invalid={noteError ? 'true' : undefined} aria-describedby={`odr-note-hint${noteError ? ' odr-note-err' : ''}`} />
                <p id="odr-note-hint" style={{ margin: '.25rem 0 0', fontSize: '.85rem', color: '#475569' }}>
                  {note.length} of {config.maxNoteLength} characters. Do not include phone numbers, emails, ID numbers or passwords.
                </p>
                {noteError && <p id="odr-note-err" className="odr-error">{noteError}</p>}
              </div>
              {draft && (
                <div className="odr-draft" aria-live="polite">
                  <strong>Draft (not recorded yet)</strong>
                  <p style={{ margin: '.3rem 0 0' }}>{draft}</p>
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
                <button type="button" className="odr-btn secondary" onClick={onPreview}>Preview reminder</button>
                <button type="button" className="odr-btn" onClick={onSend}>Record reminder</button>
                <button type="button" className="odr-btn secondary" onClick={() => setComposeId('')}>Cancel</button>
              </div>
            </section>
          )}

          <section className="odr-card" aria-labelledby="odr-hist-h">
            <h2 id="odr-hist-h">Recorded reminders</h2>
            {data.reminders.length === 0 ? <p>No reminders recorded yet.</p> : (
              <ul className="odr-list">
                {data.reminders.slice(0, 10).map((r) => (
                  <li key={r.id} className="odr-item">
                    <strong>{r.caseId}</strong> at {r.at.replace('T', ' ').slice(0, 16)} UTC by {r.sentByRole} (record only, not delivered)
                    <p style={{ margin: '.3rem 0 0' }}>{r.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isAdmin && (
            <section className="odr-card" aria-labelledby="odr-config-h">
              <h2 id="odr-config-h">Reminder settings (administrators only)</h2>
              <form onSubmit={onSaveConfig} noValidate>
                {Object.entries(targets).map(([cat, days]) => (
                  <div className="odr-field" key={cat}>
                    <label htmlFor={`odr-t-${cat.replace(/\s+/g, '-')}`}>{cat}: response target in days (1 to 365)</label>
                    <input id={`odr-t-${cat.replace(/\s+/g, '-')}`} className="odr-input" type="number" value={days} aria-invalid={configErrors[`targetDays.${cat}`] ? 'true' : undefined} onChange={(e) => setTargetEdits({ ...targets, [cat]: e.target.value })} />
                    {configErrors[`targetDays.${cat}`] && <p className="odr-error">{configErrors[`targetDays.${cat}`]}</p>}
                  </div>
                ))}
                {[['dueSoonWindowDays', 'Days before the target to count as approaching (1 to 14)'], ['cooldownHours', 'Hours between reminders for the same case (1 to 168)'], ['maxNoteLength', 'Maximum note length (50 to 1000)']].map(([key, label]) => (
                  <div className="odr-field" key={key}>
                    <label htmlFor={`odr-${key}`}>{label}</label>
                    <input id={`odr-${key}`} className="odr-input" type="number" value={config[key]} aria-invalid={configErrors[key] ? 'true' : undefined} onChange={(e) => setConfigEdits({ ...config, [key]: e.target.value })} />
                    {configErrors[key] && <p className="odr-error">{configErrors[key]}</p>}
                  </div>
                ))}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
                  <button type="submit" className="odr-btn">Save settings</button>
                  <button type="button" className="odr-btn secondary" onClick={onReset}>Reset demo data</button>
                </div>
              </form>
            </section>
          )}

          <section className="odr-card" aria-labelledby="odr-audit-h">
            <h2 id="odr-audit-h">Audit log</h2>
            {data.audit.length === 0 ? <p>No audit entries yet.</p> : (
              <div className="odr-scroll">
                <table className="odr-table">
                  <caption style={{ textAlign: 'left' }}>Reminders and settings changes, newest first. Note text is never recorded here.</caption>
                  <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Role</th><th scope="col">Action</th><th scope="col">Case</th><th scope="col">Detail</th></tr></thead>
                  <tbody>
                    {data.audit.slice(0, 25).map((e) => (
                      <tr key={e.id}><td>{e.at.replace('T', ' ').slice(0, 19)}</td><td>{e.actorRole}</td><td>{e.action}</td><td>{e.caseId}</td><td>{e.detail}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
