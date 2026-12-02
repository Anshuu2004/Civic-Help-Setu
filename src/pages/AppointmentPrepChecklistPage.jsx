import { useState } from 'react';
import {
  MAX_COPIES,
  buildPrepPlan,
  loadPrep,
  prepProgress,
  prepServices,
  savePrep,
} from '../services/appointmentPrepChecklistService.js';
import { safeHttpUrl } from '../utils/safeContent.js';
import { suggestDocumentFilename, validateDocumentUpload } from '../services/documentNamingHelperService.js';
import AppointmentPrepReminder from '../components/services/AppointmentPrepReminder.jsx';

const SERVICES = prepServices();

export default function AppointmentPrepChecklistPage() {
  const [serviceId, setServiceId] = useState(SERVICES[0]?.id || '');
  const [saved, setSaved] = useState(() => loadPrep(SERVICES[0]?.id));
  const [error, setError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploads, setUploads] = useState([]);

  const plan = buildPrepPlan(serviceId, saved);
  const progress = prepProgress(plan, saved.packed);

  const open = (id) => {
    setServiceId(id);
    setSaved(loadPrep(id));
    setError('');
    setUploads([]);
    setUploadError('');
  };

  const change = (patch) => {
    const next = { ...saved, ...patch };
    setSaved(next);
    const result = savePrep(serviceId, next);
    setError(result.ok ? '' : result.error);
  };

  const toggle = (id) =>
    change({ packed: saved.packed.includes(id) ? saved.packed.filter((x) => x !== id) : [...saved.packed, id] });

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Appointment preparation checklist</h1>
        <p>
          Tick off what you have packed for your visit. The list is saved on this device. It does not
          book an appointment, and the office may ask for more or fewer items.
        </p>

        {(!saved.ok || error) && (
          <div role="alert">
            <p>{error || saved.error}</p>
            <button type="button" className="btn" onClick={() => open(serviceId)}>
              Retry
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label>
            Service
            <select value={serviceId} onChange={(e) => open(e.target.value)}>
              {SERVICES.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </label>
          {[
            ['copies', 'Copies of each document'],
            ['photos', 'Photographs'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min="0"
                max={MAX_COPIES}
                value={saved[key]}
                onChange={(e) => change({ [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>

        {!plan ? (
          <p>No service with a published document list is available.</p>
        ) : (
          <>
            <p aria-live="polite">
              <strong>
                {progress.done} of {progress.total} packed
              </strong>
              {progress.ready && ' — everything on this list is packed.'}
            </p>
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {plan.items.map((item) => (
                <li key={item.id}>
                  <label>
                    <input type="checkbox" checked={saved.packed.includes(item.id)} onChange={() => toggle(item.id)} />{' '}
                    {item.label}
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" className="btn" onClick={() => change({ packed: [] })}>
              Clear ticks
            </button>{' '}
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
            <AppointmentPrepReminder
              key={plan.serviceId}
              serviceId={plan.serviceId}
              serviceName={plan.serviceName}
              checklistItems={plan.items.map((item) => item.label)}
            />
            <section aria-labelledby="document-upload-title" style={{ marginTop: '1.5rem' }}>
              <h2 id="document-upload-title">Name a document file</h2>
              <p>Choose a checklist item and a file to get a clear filename. Files are read only in this browser, never uploaded or saved here.</p>
              <label htmlFor="document-upload">Choose a PDF, JPG or PNG (10 MB max)</label>{' '}
              <input
                id="document-upload"
                type="file"
                accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
                onChange={(event) => {
                  const selected = Array.from(event.target.files || []);
                  const invalid = selected.map((file) => ({ file, result: validateDocumentUpload(file) })).find((entry) => !entry.result.ok);
                  if (invalid) {
                    setUploadError(`${invalid.file.name}: ${invalid.result.error}`);
                    setUploads([]);
                    event.target.value = '';
                    return;
                  }
                  const names = selected.map((file) => suggestDocumentFilename(plan.serviceName, plan.items.find((item) => item.type !== 'PHOTOCOPY')?.label || 'supporting_document', file.name));
                  setUploads(selected.map((file, index) => ({ file, filename: names[index].filename })));
                  setUploadError('');
                }}
              />
              {uploadError && (
                <div role="alert">
                  <p>{uploadError}</p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setUploadError('');
                      document.getElementById('document-upload')?.click();
                    }}
                  >Choose another file</button>
                </div>
              )}
              {uploads.length > 0 && (
                <ul aria-live="polite">
                  {uploads.map(({ file, filename }, index) => (
                    <li key={`${file.name}-${index}`}>
                      <label>
                        Match to checklist item
                        <select
                          aria-label={`Checklist item for ${file.name}`}
                          value={uploads[index].itemId || plan.items.find((item) => item.type !== 'PHOTOCOPY')?.id || ''}
                          onChange={(event) => {
                            const item = plan.items.find((entry) => entry.id === event.target.value);
                            const suggestion = suggestDocumentFilename(plan.serviceName, item?.label, file.name);
                            setUploads((current) => current.map((entry, i) => i === index ? { ...entry, itemId: item?.id, filename: suggestion.filename } : entry));
                          }}
                        >
                          {plan.items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                        </select>
                      </label>{' '}
                      <span>{file.name} → {filename}</span>{' '}
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          const url = URL.createObjectURL(file);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = filename;
                          link.click();
                          URL.revokeObjectURL(url);
                        }}
                      >Download renamed copy</button>
                    </li>
                  ))}
                </ul>
              )}
              <p>Suggested names use the service and document type only. Check the service portal’s file type, size and naming rules before uploading there; those rules are unknown unless the official source publishes them.</p>
            </section>
            <p>
              Document names are from{' '}
              {plan.source ? (
                <a href={safeHttpUrl(plan.source.url) || undefined} target="_blank" rel="noopener noreferrer">
                  {plan.source.name}
                </a>
              ) : (
                'the service record (no official source linked)'
              )}
              . Last verified: {plan.lastVerified || 'unknown'}. Copies and photographs are your own choice.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
