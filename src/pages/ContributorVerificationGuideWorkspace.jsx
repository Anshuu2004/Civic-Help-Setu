import { useState, useEffect } from 'react';
import {
  VERIFICATION_CHECKLIST_STEPS,
  validateContributorSubmission,
} from '../services/contributorVerificationGuideService.js';

export default function ContributorVerificationGuideWorkspace() {
  const [serviceId, setServiceId] = useState('birth-certificate');
  const [sourceUrl, setSourceUrl] = useState('https://crstn.org/');
  const [jurisdiction, setJurisdiction] = useState('Tamil Nadu');
  const [effectiveDate, setEffectiveDate] = useState('2026-01-01');
  const [lastVerifiedAt, setLastVerifiedAt] = useState('2026-11-01');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
    return undefined;
  }, []);

  const handleValidate = (e) => {
    e.preventDefault();
    setError('');
    const res = validateContributorSubmission({
      serviceId,
      sourceUrl,
      jurisdiction,
      effectiveDate,
      lastVerifiedAt,
    });
    if (!res.ok) {
      setError(res.error);
      setResult(null);
      return;
    }
    setResult(res);
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Contributor Guide for Service Data Verification">
      <header style={{ marginBottom: '1.5rem' }}>
        <h1>Contributor Guide: Service Data Verification</h1>
        <p>
          Follow these standards before submitting service guide updates or corrections to Civic Help Setu.
          Never include Aadhaar numbers, PAN, OTPs, passwords, or personal citizen information.
        </p>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: pre-flight verification rules run locally.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <section aria-label="Verification Standards Checklist" style={{ marginBottom: '1.5rem' }}>
        <h2>Verification Standards</h2>
        <ol style={{ paddingLeft: '1.25rem' }}>
          {VERIFICATION_CHECKLIST_STEPS.map((step) => (
            <li key={step.id} style={{ marginBottom: '0.5rem' }}>
              <strong>{step.title}</strong> — {step.detail}
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Pre-Flight Verification Validator">
        <h2>Pre-Flight Submission Validator</h2>
        <form onSubmit={handleValidate} style={{ display: 'grid', gap: '0.75rem', maxWidth: 520, marginBottom: '1rem' }}>
          <label>
            Service ID
            <input type="text" value={serviceId} onChange={(e) => setServiceId(e.target.value)} required />
          </label>
          <label>
            Official Source URL
            <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} required />
          </label>
          <label>
            Jurisdiction
            <input type="text" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} required />
          </label>
          <label>
            Effective Date
            <input type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
          </label>
          <label>
            Last Verified Date
            <input type="date" value={lastVerifiedAt} onChange={(e) => setLastVerifiedAt(e.target.value)} required />
          </label>
          <button type="submit">Validate Citation Readiness</button>
        </form>

        {result && (
          <div role="status" aria-live="polite" style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
            <strong>Ready for Review:</strong> {String(result.readyForReview)} |{' '}
            <strong>Status:</strong> {result.verificationStatus}
            {result.issues.length > 0 && (
              <ul>
                {result.issues.map((iss, idx) => (
                  <li key={idx}>{iss.severity}: {iss.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
