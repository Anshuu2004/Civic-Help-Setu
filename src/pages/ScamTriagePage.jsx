import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SCAM_ADVISORIES } from '../data/scamAdvisories.js';
import {
  EMERGENCY,
  HELPLINE,
  REPORT_TYPES,
  draftText,
  groupReports,
  publishedAdvisories,
  urgencyOf,
  validateReport,
} from '../services/scamTriageService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const block = { display: 'block' };
const empty = { type: '', date: '', details: '', evidence: '' };
const typeLabel = (id) => REPORT_TYPES.find((type) => type.id === id)?.label;

export default function ScamTriagePage({
  advisories = SCAM_ADVISORIES,
  today = new Date().toISOString().slice(0, 10),
}) {
  const [form, setForm] = useState(empty);
  const [reports, setReports] = useState([]);
  const [errors, setErrors] = useState([]);
  const urgent = urgencyOf(form.details);
  const published = publishedAdvisories(advisories, today);
  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setErrors([]);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Report a scam or impersonator</h1>
        <p>
          If you are in danger call {EMERGENCY}. If money has been taken call {HELPLINE} at once. This page sends
          nothing: file your report at{' '}
          <a href="https://cybercrime.gov.in/" rel="noreferrer">cybercrime.gov.in</a>.
        </p>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const checked = validateReport(form, today);
            setErrors(checked.errors);
            if (!checked.ok) return;
            setReports([...reports, form]);
            setForm(empty);
          }}
        >
          <label style={block}>
            What kind of report?
            <select name="type" value={form.type} onChange={set('type')} style={field}>
              <option value="">Choose one</option>
              {REPORT_TYPES.map((type) => (
                <option key={type.id} value={type.id}>{type.label}</option>
              ))}
            </select>
          </label>
          <label style={block}>
            Date
            <input type="date" name="date" value={form.date} onChange={set('date')} style={field} />
          </label>
          <label style={block}>
            What happened (no ID numbers, codes or passwords)
            <textarea name="details" rows={4} value={form.details} onChange={set('details')} style={field} />
          </label>
          <label style={block}>
            Evidence you hold, such as screenshots (describe it, do not paste numbers)
            <textarea name="evidence" rows={2} value={form.evidence} onChange={set('evidence')} style={field} />
          </label>
          <div role="status">
            {urgent.map((item) => (
              <p key={item.reason}>
                <strong>This may be urgent ({item.reason}). Call {item.call} now.</strong>
              </p>
            ))}
          </div>
          <button type="submit" className="btn">Add report draft</button>
        </form>
        {errors.length > 0 && (
          <ul role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}

        {groupReports(reports).map((group) => (
          <section key={draftText(group.reports[0])} aria-label={typeLabel(group.type)}>
            <h2>{typeLabel(group.type)}</h2>
            {group.reports.length > 1 && (
              <p>{group.reports.length} drafts look like the same incident. Send one and mention the others.</p>
            )}
            {group.reports.map((report, index) => (
              <label key={index} style={block}>
                Draft {index + 1}
                <textarea readOnly rows={6} value={draftText(report)} style={field} />
              </label>
            ))}
          </section>
        ))}

        <h2>Reviewed advisories</h2>
        {published.length === 0 && <p>No reviewed advisory is published at the moment. That does not mean there is no risk.</p>}
        {published.map((item) => (
          <article key={item.id} aria-label={item.title}>
            <h3>{item.title}</h3>
            <p>{item.advice}</p>
            <p>
              <a href={item.sourceUrl} rel="noreferrer">Source</a>. Reviewed by {item.reviewedBy} on {item.reviewedOn};
              expires {item.expiresOn}.
            </p>
          </article>
        ))}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
