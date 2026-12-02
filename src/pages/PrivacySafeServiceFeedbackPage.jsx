import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { MOCK_SERVICES } from '../data/services';
import {
  FEEDBACK_CATEGORIES,
  MAX_NOTE_LENGTH,
  MAX_RECORD_REF_LENGTH,
  PRIVACY_NOTICE,
  detectAccidentalSensitiveData,
  validateServiceFeedbackPayload
} from '../services/privacySafeServiceFeedbackService';

export default function PrivacySafeServiceFeedbackPage({ initialRecordRef = '' }) {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const routeServiceId = params?.id || searchParams.get('service') || '';
  const matchedService = MOCK_SERVICES.find((s) => s.id === routeServiceId) || null;

  const [publicRecordRef, setPublicRecordRef] = useState(
    initialRecordRef || (matchedService ? `${matchedService.id} (${matchedService.name})` : '')
  );
  const [category, setCategory] = useState(FEEDBACK_CATEGORIES[0].id);
  const [note, setNote] = useState('');
  const [submissionState, setSubmissionState] = useState({ status: 'idle', message: '', feedbackId: null });

  const sensitiveWarnings = useMemo(() => {
    const refCheck = detectAccidentalSensitiveData(publicRecordRef);
    const noteCheck = detectAccidentalSensitiveData(note);
    return [...new Set([...refCheck.warnings, ...noteCheck.warnings])];
  }, [publicRecordRef, note]);

  async function handleSubmit(event) {
    event.preventDefault();
    const validation = validateServiceFeedbackPayload({
      category,
      publicRecordRef,
      note
    });

    if (!validation.ok) {
      setSubmissionState({
        status: 'error',
        message: validation.message,
        feedbackId: null
      });
      return;
    }

    setSubmissionState({ status: 'submitting', message: 'Submitting directory feedback...', feedbackId: null });
    try {
      const res = await fetch('/api/privacy-safe-service-feedback/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validation.sanitizedPayload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSubmissionState({
          status: 'error',
          message: data.message || 'Feedback could not be submitted. Please check your input or try again later.',
          feedbackId: null
        });
        return;
      }

      setSubmissionState({
        status: 'success',
        message: `Directory feedback recorded for maintainer review (Reference: ${data.feedback.id}).`,
        feedbackId: data.feedback.id
      });
      setNote('');
    } catch {
      setSubmissionState({
        status: 'error',
        message: 'Unable to reach the feedback server. Your report was not submitted.',
        feedbackId: null
      });
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Public Directory Correction
        </p>
        <h1 className="mt-1 text-2xl font-bold">Report Incorrect Service Information</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Help maintainers fix outdated links, office hours, or instructions without sharing personal case details.
        </p>
      </header>

      <div
        role="note"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
      >
        {PRIVACY_NOTICE}
      </div>

      {sensitiveWarnings.length > 0 && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p className="font-semibold">Sensitive data warning</p>
          <ul className="mt-1 list-disc pl-5">
            {sensitiveWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {submissionState.status === 'success' && (
        <div
          role="status"
          aria-live="polite"
          className="mb-6 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {submissionState.message}
        </div>
      )}

      {submissionState.status === 'error' && (
        <div
          role="alert"
          aria-live="polite"
          className="mb-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-950 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {submissionState.message}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <div>
          <label htmlFor="feedback-record-ref" className="block text-sm font-medium">
            Public Record Reference <span className="text-rose-600">*</span>
          </label>
          <input
            id="feedback-record-ref"
            type="text"
            required
            maxLength={MAX_RECORD_REF_LENGTH}
            value={publicRecordRef}
            onChange={(e) => setPublicRecordRef(e.target.value)}
            placeholder="e.g. birth-certificate (Birth Certificate)"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
          />
          <p className="mt-1 text-xs text-slate-500">
            Public directory ID or service name only ({publicRecordRef.length}/{MAX_RECORD_REF_LENGTH}).
          </p>
        </div>

        <div>
          <label htmlFor="feedback-category" className="block text-sm font-medium">
            Issue Category <span className="text-rose-600">*</span>
          </label>
          <select
            id="feedback-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
          >
            {FEEDBACK_CATEGORIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="feedback-note" className="block text-sm font-medium">
            Optional Non-Sensitive Note
          </label>
          <textarea
            id="feedback-note"
            rows={4}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe what public detail is outdated (e.g., 'The portal link returns 404'). Do not include personal details."
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
          />
          <p className="mt-1 text-xs text-slate-500">
            {note.length}/{MAX_NOTE_LENGTH} characters. No identity numbers, documents, or case IDs.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {matchedService ? (
            <Link
              to={`/services/${matchedService.id}`}
              className="text-xs font-medium text-blue-700 underline dark:text-blue-300"
            >
              Back to {matchedService.name}
            </Link>
          ) : (
            <Link to="/services" className="text-xs font-medium text-blue-700 underline dark:text-blue-300">
              Browse Services
            </Link>
          )}
          <button
            type="submit"
            disabled={sensitiveWarnings.length > 0 || submissionState.status === 'submitting'}
            className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Submit Directory Feedback
          </button>
        </div>
      </form>
    </main>
  );
}
