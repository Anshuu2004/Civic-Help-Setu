import { useState, useMemo } from 'react';
import {
  buildApplicationPreparationPacket,
  formatPrintablePacketText,
  savePreparationPacketDraft,
  hasForbiddenPII,
} from '../services/applicationPreparationPacketService';
import { getAllServices } from '../services/serviceCatalog';
import { safeHttpUrl } from '../utils/safeContent';

export default function ApplicationPreparationPacketWorkspace({ initialServices = null }) {
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [checkedDocs, setCheckedDocs] = useState([]);
  const [citizenNotes, setCitizenNotes] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const services = useMemo(() => {
    void refreshNonce;
    try {
      return Array.isArray(initialServices) ? initialServices : getAllServices();
    } catch {
      return [];
    }
  }, [initialServices, refreshNonce]);

  const activeServiceId = selectedServiceId || services[0]?.id || '';

  const { packet, error } = useMemo(() => {
    if (!activeServiceId) return { packet: null, error: null };
    try {
      const built = buildApplicationPreparationPacket({
        serviceId: activeServiceId,
        checkedDocuments: checkedDocs,
        citizenNotes,
        services: initialServices,
      });
      return { packet: built, error: null };
    } catch (err) {
      return {
        packet: null,
        error: err.message || 'Unable to generate application preparation packet.',
      };
    }
  }, [activeServiceId, checkedDocs, citizenNotes, initialServices]);

  const toggleDocument = (label) => {
    setCheckedDocs((prev) => (prev.includes(label) ? prev.filter((d) => d !== label) : [...prev, label]));
  };

  const handleSaveDraft = () => {
    setFeedback(null);
    if (hasForbiddenPII(citizenNotes)) {
      setFeedback({
        type: 'error',
        text: 'Citizen notes must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.',
      });
      return;
    }
    try {
      savePreparationPacketDraft({
        serviceId: activeServiceId,
        checkedDocuments: checkedDocs,
        citizenNotes,
      });
      setFeedback({ type: 'success', text: 'Saved preparation packet progress locally.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to save draft.' });
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const official = packet?.officialSection || null;
  const user = packet?.userSection || null;
  const safeUrl = official?.hasVerifiedUrl ? safeHttpUrl(official.officialUrl) : null;

  return (
    <main className="page-container" style={{ maxWidth: '1040px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Printable Application Preparation Packet
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Prepare documents and steps before visiting an office or portal. Official facts and
          verification dates are kept separate from your personal checklist and notes.
        </p>
      </header>

      {services.length === 0 ? (
        <div role="status" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.75rem 0' }}>No catalog services available to prepare a packet.</p>
          <button type="button" onClick={() => setRefreshNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <section
            aria-label="Packet service selection"
            style={{
              display: 'flex',
              gap: '0.75rem',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              padding: '1rem',
              borderRadius: '0.75rem',
              border: '1px solid var(--color-border, #e2e8f0)',
              backgroundColor: 'var(--color-surface, #ffffff)',
              marginBottom: '1rem',
            }}
          >
            <div style={{ flex: '1 1 260px' }}>
              <label htmlFor="pp-service" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Select civic service
              </label>
              <select
                id="pp-service"
                value={activeServiceId}
                onChange={(e) => {
                  setSelectedServiceId(e.target.value);
                  setCheckedDocs([]);
                }}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name || s.title || s.id}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" onClick={handleSaveDraft}>
              Save Preparation Progress
            </button>
            <button type="button" onClick={handlePrint}>
              Print Preparation Packet
            </button>
          </section>

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              style={{
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                marginBottom: '1rem',
                backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
                color: feedback.type === 'error' ? '#b91c1c' : '#166534',
                border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
              }}
            >
              {feedback.text}
            </div>
          )}

          {error && (
            <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
              <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
              <button type="button" onClick={() => setCitizenNotes('')}>
                Reset Notes &amp; Retry
              </button>
            </div>
          )}

          {official && user && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section
                aria-label="Official service facts"
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid #bfdbfe',
                  backgroundColor: '#eff6ff',
                }}
              >
                <h2 style={{ fontSize: '1.1rem', marginTop: 0 }}>
                  Official Service Facts: {official.serviceName}
                </h2>
                <div style={{ fontSize: '0.86rem', color: '#1e293b', display: 'grid', gap: '0.25rem' }}>
                  <div><strong>Department:</strong> {official.department}</div>
                  <div><strong>Jurisdiction:</strong> {official.jurisdiction}</div>
                  <div><strong>Last Verified:</strong> {official.lastVerified}</div>
                  <div><strong>Fees:</strong> {official.fees} · <strong>Timeline:</strong> {official.timeline}</div>
                  <div>
                    <strong>Official Source:</strong>{' '}
                    {safeUrl ? (
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                        {safeUrl}
                      </a>
                    ) : (
                      official.officialUrl
                    )}
                  </div>
                </div>
                <h3 style={{ fontSize: '0.95rem', margin: '0.75rem 0 0.35rem 0' }}>Official Steps</h3>
                <ol style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.85rem' }}>
                  {official.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </section>

              <section
                aria-label="Citizen preparation checklist and notes"
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <h2 style={{ fontSize: '1.1rem', marginTop: 0 }}>
                  Your Preparation Checklist ({user.readinessPercent}% ready)
                </h2>
                {user.checklist.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
                    No document list provided in catalog; verify required documents on the official portal.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.85rem' }}>
                    {user.checklist.map((doc) => (
                      <label key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem' }}>
                        <input
                          type="checkbox"
                          checked={doc.checked}
                          onChange={() => toggleDocument(doc.label)}
                        />
                        <span>{doc.label}</span>
                      </label>
                    ))}
                  </div>
                )}

                <label htmlFor="pp-notes" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                  Citizen Notes (Unofficial — never enter Aadhaar, passwords, OTPs, or phone numbers)
                </label>
                <textarea
                  id="pp-notes"
                  rows={2}
                  value={citizenNotes}
                  onChange={(e) => setCitizenNotes(e.target.value)}
                  placeholder="Personal reminders (e.g., photocopies ready, office timing)..."
                  style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                />

                <details style={{ marginTop: '0.85rem' }}>
                  <summary style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
                    Plain-Text Printable Preview
                  </summary>
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.78rem', backgroundColor: '#f8fafc', padding: '0.75rem', borderRadius: '0.5rem' }}>
                    {formatPrintablePacketText(packet)}
                  </pre>
                </details>
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
}
