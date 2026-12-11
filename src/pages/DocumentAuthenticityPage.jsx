import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DOCUMENT_CHANNELS } from '../data/documentChannels.js';
import {
  CYBERCRIME_HELPLINE,
  CYBERCRIME_PORTAL,
  SCAM_TYPES,
  STATUS_TEXT,
  WARNINGS,
  channelFor,
  scamReport,
} from '../services/documentAuthenticityService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const block = { display: 'block' };

export default function DocumentAuthenticityPage({
  channels = DOCUMENT_CHANNELS,
  today = new Date().toISOString().slice(0, 10),
}) {
  const documents = [...new Set(channels.map((record) => record.document))];
  const [chosen, setChosen] = useState('');
  const [form, setForm] = useState({ type: '', when: '', details: '' });
  const [result, setResult] = useState(null);
  const channel = chosen ? channelFor(channels, chosen, today) : null;

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setResult(null);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Check that a document is genuine</h1>
        <aside aria-label="Safety warnings">
          <ul>
            {WARNINGS.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </aside>

        <label style={block}>
          Which document?
          <select value={chosen} onChange={(e) => setChosen(e.target.value)} style={field}>
            <option value="">Choose one</option>
            {documents.map((document) => (
              <option key={document} value={document}>{document}</option>
            ))}
          </select>
        </label>

        <div aria-live="polite">
          {channel && (
            <section aria-label="Official channel">
              <p><strong>{STATUS_TEXT[channel.status]}</strong></p>
              {channel.record && (
                <>
                  <p>
                    {channel.record.authority}:{' '}
                    <a href={channel.record.url} rel="noreferrer">{channel.record.url}</a>
                  </p>
                  <p>Link last reviewed on {channel.record.checkedOn}.</p>
                  <p>
                    Look for the verification or status option on that site, or ask the issuing office. This page
                    cannot tell you whether a document is genuine.
                  </p>
                </>
              )}
            </section>
          )}
        </div>

        <section aria-label="Issuer record check">
          <h2>Check a file against its issuer’s record (optional)</h2>
          <p>
            Some issuing offices may publish document fingerprints in an optional log. If yours does, you can check a
            file against its record. The file is fingerprinted on your device and is not uploaded. A missing record does
            not mean a document is false; the office’s own channel above still decides.
          </p>
          <p><Link to="/document-verification">Check a document against the issuer log</Link></p>
        </section>

        <h2>Report a scam</h2>
        <p>
          If money has been taken, call {CYBERCRIME_HELPLINE} at once. File reports at{' '}
          <a href={CYBERCRIME_PORTAL} rel="noreferrer">cybercrime.gov.in</a>. The draft below stays in this page.
        </p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setResult(scamReport(form, today));
          }}
        >
          <label style={block}>
            What happened?
            <select name="type" value={form.type} onChange={set('type')} style={field}>
              <option value="">Choose one</option>
              {SCAM_TYPES.map((type) => (
                <option key={type.id} value={type.id}>{type.label}</option>
              ))}
            </select>
          </label>
          <label style={block}>
            Date
            <input type="date" name="when" value={form.when} onChange={set('when')} style={field} />
          </label>
          <label style={block}>
            Description (no ID numbers, codes or passwords)
            <textarea name="details" rows={4} value={form.details} onChange={set('details')} style={field} />
          </label>
          <button type="submit" className="btn">Prepare report</button>
        </form>
        {result && !result.ok && (
          <ul role="alert">
            {result.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {result?.ok && (
          <label style={block}>
            Copy this into your report
            <textarea readOnly rows={7} value={result.text} style={field} />
          </label>
        )}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
