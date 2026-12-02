import { useState, useMemo } from 'react';
import { BookOpen, Plus, ShieldCheck, AlertTriangle, CheckCircle, XCircle, ExternalLink } from 'lucide-react';
import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_CATEGORY_LABELS,
} from '../../data/civicGlossary.js';
import {
  GLOSSARY_DISCLAIMER,
  getGlossaryEntries,
  getGlossarySuggestions,
  getGlossaryVerificationStatus,
  saveMaintainerGlossaryEntry,
  approveGlossarySuggestion,
  dismissGlossarySuggestion,
} from '../../services/civicGlossaryService.js';
import { getAllServices } from '../../services/serviceCatalog.js';
import { useToast } from '../../context/ToastContext.jsx';
import { safeHttpUrl } from '../../utils/safeContent.js';

const EMPTY_FORM = {
  id: '',
  term: '',
  category: GLOSSARY_CATEGORIES.PROCEDURES,
  abbreviationsText: '',
  acronymFullFormsText: '',
  simpleMeaning: '',
  exampleEn: '',
  context: '',
  sourceName: '',
  sourceUrl: '',
  reviewDate: new Date().toISOString().split('T')[0],
  verificationStatus: 'verified',
  verificationReason: '',
  relatedServiceIds: [],
};

function parseAcronymFullForms(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(':');
      if (idx === -1) return null;
      return {
        acronym: line.slice(0, idx).trim(),
        fullForm: line.slice(idx + 1).trim(),
      };
    })
    .filter((pair) => pair && pair.acronym && pair.fullForm);
}

const GlossaryContentPanel = ({ actorName = 'SuperAdmin', onChanged }) => {
  const { toast } = useToast();
  const [entries, setEntries] = useState(() => getGlossaryEntries());
  const [suggestions, setSuggestions] = useState(() => getGlossarySuggestions());
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [filterStatus, setFilterStatus] = useState('all');
  const [formError, setFormError] = useState('');

  const availableServices = useMemo(() => {
    try {
      return getAllServices();
    } catch {
      return [];
    }
  }, []);

  const refresh = () => {
    setEntries(getGlossaryEntries());
    setSuggestions(getGlossarySuggestions());
    onChanged?.();
  };

  const pendingSuggestions = useMemo(
    () => suggestions.filter((item) => item.status === 'pending_editorial_review'),
    [suggestions]
  );

  const visibleEntries = useMemo(() => {
    return entries.filter((entry) => {
      const v = getGlossaryVerificationStatus(entry);
      if (filterStatus === 'needs-verification') return v.needsVerification;
      if (filterStatus === 'verified') return !v.needsVerification;
      return true;
    });
  }, [entries, filterStatus]);

  const handleToggleService = (serviceId) => {
    setForm((prev) => ({
      ...prev,
      relatedServiceIds: prev.relatedServiceIds.includes(serviceId)
        ? prev.relatedServiceIds.filter((id) => id !== serviceId)
        : [...prev.relatedServiceIds, serviceId],
    }));
  };

  const handleEditEntry = (entry) => {
    const verification = getGlossaryVerificationStatus(entry);
    setForm({
      id: entry.id,
      term: entry.term || '',
      category: entry.category || GLOSSARY_CATEGORIES.PROCEDURES,
      abbreviationsText: (entry.abbreviations || []).join(', '),
      acronymFullFormsText: (entry.acronymFullForms || [])
        .map((pair) => `${pair.acronym}: ${pair.fullForm}`)
        .join('\n'),
      simpleMeaning: entry.simpleMeaning || '',
      exampleEn: entry.examples?.en || '',
      context: entry.context || '',
      sourceName: entry.reviewedSource?.name || '',
      sourceUrl: entry.reviewedSource?.url || '',
      reviewDate: entry.reviewedSource?.reviewDate || new Date().toISOString().split('T')[0],
      verificationStatus: verification.needsVerification ? 'needs-verification' : 'verified',
      verificationReason: entry.verificationReason || '',
      relatedServiceIds: entry.relatedServiceIds || [],
    });
    setFormError('');
    setShowForm(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setFormError('');
    const result = saveMaintainerGlossaryEntry(
      {
        ...form,
        acronymFullForms: parseAcronymFullForms(form.acronymFullFormsText),
      },
      actorName
    );
    if (!result.ok) {
      setFormError(result.error);
      toast?.error?.(result.error);
      return;
    }
    toast?.success?.(`Saved glossary entry "${result.entry.term}".`);
    setForm(EMPTY_FORM);
    setShowForm(false);
    refresh();
  };

  const handleApproveSuggestion = (suggestion) => {
    const res = approveGlossarySuggestion(
      suggestion.id,
      { category: GLOSSARY_CATEGORIES.PROCEDURES },
      actorName
    );
    if (res.ok) {
      toast?.success?.(`Published "${res.entry.term}" (flagged for official source verification).`);
      refresh();
    } else {
      toast?.error?.(res.error || 'Could not approve suggestion.');
    }
  };

  const handleDismissSuggestion = (suggestionId) => {
    const res = dismissGlossarySuggestion(suggestionId, actorName);
    if (res.ok) {
      toast?.info?.('Glossary suggestion dismissed.');
      refresh();
    } else {
      toast?.error?.(res.error || 'Could not dismiss suggestion.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.25rem' }}>
            <BookOpen size={20} color="var(--accent-main)" />
            <span>Glossary Content Workflow</span>
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Add, verify, and link plain-language terms and acronym full forms. {GLOSSARY_DISCLAIMER}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setForm(EMPTY_FORM);
            setFormError('');
            setShowForm((open) => !open);
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
        >
          <Plus size={16} />
          <span>{showForm ? 'Close form' : 'Add glossary entry'}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="glass-panel"
          style={{ padding: '1.25rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}
        >
          <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
            {form.id ? `Edit entry: ${form.term}` : 'New glossary entry'}
          </h3>

          {formError && (
            <div role="alert" style={{ color: '#ef4444', fontSize: '0.85rem', fontWeight: '600' }}>
              {formError}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Term or acronym title *</span>
              <input
                type="text"
                className="input-field"
                value={form.term}
                onChange={(e) => setForm((f) => ({ ...f, term: e.target.value }))}
                placeholder="e.g. Right to Information (RTI)"
                required
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Category *</span>
              <select
                className="input-field"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              >
                {Object.entries(GLOSSARY_CATEGORY_LABELS)
                  .filter(([k]) => k !== GLOSSARY_CATEGORIES.ALL)
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Abbreviations (comma-separated)</span>
              <input
                type="text"
                className="input-field"
                value={form.abbreviationsText}
                onChange={(e) => setForm((f) => ({ ...f, abbreviationsText: e.target.value }))}
                placeholder="e.g. RTI, PIO"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Acronym full forms (one per line: ACRONYM: Full Form)</span>
              <textarea
                rows="2"
                className="input-field"
                value={form.acronymFullFormsText}
                onChange={(e) => setForm((f) => ({ ...f, acronymFullFormsText: e.target.value }))}
                placeholder={'RTI: Right to Information\nPIO: Public Information Officer'}
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
            <span>Plain-language explanation (informational, not legal advice) *</span>
            <textarea
              rows="2"
              className="input-field"
              value={form.simpleMeaning}
              onChange={(e) => setForm((f) => ({ ...f, simpleMeaning: e.target.value }))}
              required
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Illustrative example</span>
              <input
                type="text"
                className="input-field"
                value={form.exampleEn}
                onChange={(e) => setForm((f) => ({ ...f, exampleEn: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>When citizens see it</span>
              <input
                type="text"
                className="input-field"
                value={form.context}
                onChange={(e) => setForm((f) => ({ ...f, context: e.target.value }))}
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Official source name</span>
              <input
                type="text"
                className="input-field"
                value={form.sourceName}
                onChange={(e) => setForm((f) => ({ ...f, sourceName: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Official source URL (https://)</span>
              <input
                type="url"
                className="input-field"
                value={form.sourceUrl}
                onChange={(e) => setForm((f) => ({ ...f, sourceUrl: e.target.value }))}
                placeholder="https://services.india.gov.in"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Review date</span>
              <input
                type="date"
                className="input-field"
                value={form.reviewDate}
                onChange={(e) => setForm((f) => ({ ...f, reviewDate: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Verification status</span>
              <select
                className="input-field"
                value={form.verificationStatus}
                onChange={(e) => setForm((f) => ({ ...f, verificationStatus: e.target.value }))}
              >
                <option value="verified">Verified</option>
                <option value="needs-verification">Needs verification</option>
              </select>
            </label>
          </div>

          {form.verificationStatus === 'needs-verification' && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span>Verification reason / reviewer note</span>
              <input
                type="text"
                className="input-field"
                value={form.verificationReason}
                onChange={(e) => setForm((f) => ({ ...f, verificationReason: e.target.value }))}
                placeholder="e.g. State circular link needs confirmation"
              />
            </label>
          )}

          {availableServices.length > 0 && (
            <div>
              <span style={{ display: 'block', fontSize: '0.82rem', marginBottom: '0.35rem' }}>
                Link relevant service guidance
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', maxHeight: '110px', overflowY: 'auto' }}>
                {availableServices.slice(0, 18).map((svc) => {
                  const selected = form.relatedServiceIds.includes(svc.id);
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleService(svc.id)}
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '999px',
                        border: selected ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
                        background: selected ? 'var(--accent-main)' : 'transparent',
                        color: selected ? '#000' : 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {svc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Publish glossary entry
            </button>
          </div>
        </form>
      )}

      {/* Pending Contributor Suggestions */}
      {pendingSuggestions.length > 0 && (
        <div className="glass-panel" style={{ padding: '1rem', borderRadius: '0.75rem' }}>
          <h3 style={{ margin: '0 0 0.65rem', fontSize: '1rem' }}>
            Pending Glossary Suggestions ({pendingSuggestions.length})
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {pendingSuggestions.map((sugg) => (
              <div
                key={sugg.id}
                style={{
                  padding: '0.75rem',
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-light)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: '220px' }}>
                  <div style={{ fontWeight: '700' }}>{sugg.term}</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{sugg.suggestedDefinition}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-tertiary)' }}>Source/Rationale: {sugg.rationale}</div>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleApproveSuggestion(sugg)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}
                  >
                    <CheckCircle size={14} color="#22c55e" />
                    <span>Approve (needs verification)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleDismissSuggestion(sugg.id)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}
                  >
                    <XCircle size={14} color="#ef4444" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter & Entries List */}
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.84rem', fontWeight: '600' }}>Filter entries:</span>
        {[
          { id: 'all', label: `All (${entries.length})` },
          {
            id: 'needs-verification',
            label: `Needs verification (${entries.filter((e) => getGlossaryVerificationStatus(e).needsVerification).length})`,
          },
          {
            id: 'verified',
            label: `Verified (${entries.filter((e) => !getGlossaryVerificationStatus(e).needsVerification).length})`,
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={`btn ${filterStatus === item.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setFilterStatus(item.id)}
            style={{ fontSize: '0.8rem', padding: '0.3rem 0.7rem' }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {visibleEntries.map((entry) => {
          const verification = getGlossaryVerificationStatus(entry);
          const categoryLabel =
            GLOSSARY_CATEGORY_LABELS[entry.category] || GLOSSARY_CATEGORY_LABELS[GLOSSARY_CATEGORIES.PROCEDURES];
          return (
            <div
              key={entry.id}
              className="glass-panel"
              style={{
                padding: '0.9rem 1rem',
                borderRadius: '0.65rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: 1, minWidth: '240px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                  <strong>{entry.term}</strong>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({categoryLabel})</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      color: verification.needsVerification ? '#eab308' : '#22c55e',
                    }}
                  >
                    {verification.needsVerification ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
                    {verification.needsVerification ? 'Needs verification' : 'Verified'}
                  </span>
                </div>
                <p style={{ margin: '0 0 0.25rem', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {entry.simpleMeaning}
                </p>
                {entry.reviewedSource && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-tertiary)', display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>Source: {entry.reviewedSource.name}</span>
                    {safeHttpUrl(entry.reviewedSource.url) && (
                      <a href={safeHttpUrl(entry.reviewedSource.url)} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={11} />
                      </a>
                    )}
                    <span>· Reviewed {entry.reviewedSource.reviewDate || 'unknown'}</span>
                  </div>
                )}
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => handleEditEntry(entry)} style={{ fontSize: '0.78rem' }}>
                Edit / Verify
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default GlossaryContentPanel;
