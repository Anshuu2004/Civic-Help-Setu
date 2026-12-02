import { useState, useEffect, useRef } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { X, Search, BookOpen, ExternalLink, ShieldCheck, ShieldAlert, MessageSquarePlus, Send, CheckCircle, AlertTriangle } from 'lucide-react';
import { GLOSSARY_CATEGORIES, GLOSSARY_CATEGORY_LABELS, GLOSSARY_QUERY_MAX_LENGTH } from '../../data/civicGlossary.js';
import { submitGlossarySuggestion, GLOSSARY_DISCLAIMER } from '../../services/civicGlossaryService.js';
import { lookUpTerms } from '../../services/glossaryExampleService.js';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useTheme } from '../../context/ThemeContext';
import { safeHttpUrl } from '../../utils/safeContent';

const ModalServiceLink = ({ service, onNavigate }) => {
  const inRouter = useInRouterContext();
  const target = `/services/${service.id}`;
  const style = {
    fontSize: '0.68rem',
    padding: '0.12rem 0.45rem',
    borderRadius: '4px',
    background: 'rgba(56, 189, 248, 0.12)',
    color: 'var(--accent-main)',
    textDecoration: 'none',
    fontWeight: '600',
  };

  if (inRouter) {
    return (
      <Link to={target} onClick={onNavigate} style={style}>
        {service.name}
      </Link>
    );
  }
  return (
    <a href={target} onClick={onNavigate} style={style}>
      {service.name}
    </a>
  );
};

const CivicGlossaryModal = ({
  isOpen,
  onClose,
}) => {
  const { language } = useLanguage();
  const { toast } = useToast();
  const { theme } = useTheme();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(GLOSSARY_CATEGORIES.ALL);
  const [showSuggestModal, setShowSuggestModal] = useState(false);
  const [suggestTerm, setSuggestTerm] = useState('');
  const [suggestMeaning, setSuggestMeaning] = useState('');
  const [suggestRationale, setSuggestRationale] = useState('');
  const [suggestContact, setSuggestContact] = useState('');
  const [submittedId, setSubmittedId] = useState(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      setTimeout(() => searchInputRef.current?.focus(), 0);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const { entries: results, isCloseMatch, categoryCounts } = lookUpTerms(searchTerm, language, {
    category: selectedCategory,
  });

  const handleSuggestionSubmit = (e) => {
    e.preventDefault();
    const result = submitGlossarySuggestion({
      term: suggestTerm || searchTerm,
      suggestedDefinition: suggestMeaning,
      rationale: suggestRationale,
      userContact: suggestContact,
    });

    if (result.ok) {
      setSubmittedId(result.suggestionId);
      toast.success(result.message);
      setSuggestTerm('');
      setSuggestMeaning('');
      setSuggestRationale('');
      setSuggestContact('');
    } else {
      toast.error(result.error);
    }
  };

  const resetSearchAndCategory = () => {
    setSearchTerm('');
    setSelectedCategory(GLOSSARY_CATEGORIES.ALL);
    searchInputRef.current?.focus();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="glossary-modal-heading"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.75)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'flex-end',
        zIndex: 1100,
        paddingTop: '5.5rem',
        paddingRight: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="card animate-fade-in"
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '1.75rem',
          borderRadius: '1.25rem',
          background: theme === 'dark' ? 'var(--bg-card, #131b2e)' : 'var(--bg-card, #ffffff)',
          border: '1px solid var(--border-main)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <BookOpen size={22} color="var(--accent-main)" />
            <h3 id="glossary-modal-heading" style={{ fontSize: '1.35rem', fontWeight: '800', margin: 0 }}>
              Civic Jargon &amp; Plain Language Dictionary
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close glossary modal"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-tertiary)',
              cursor: 'pointer',
              padding: '0.25rem',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: '0.65rem' }}>
          Confusing administrative terms, acronyms, and form labels explained in simple words with official references.
        </p>

        <div
          role="note"
          style={{
            fontSize: '0.76rem',
            color: 'var(--text-secondary)',
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid var(--border-light)',
            borderRadius: '0.5rem',
            padding: '0.45rem 0.65rem',
            marginBottom: '0.85rem',
          }}
        >
          <strong>Not legal advice:</strong> {GLOSSARY_DISCLAIMER}
        </div>

        {/* Search Input supporting terms and common abbreviations */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 0.85rem',
            borderRadius: '0.6rem',
            background: 'var(--glass-bg)',
            border: '1px solid var(--border-light)',
            marginBottom: '0.75rem',
          }}
        >
          <Search size={18} color="var(--text-tertiary)" />
          <input
            ref={searchInputRef}
            type="text"
            className="input-field"
            placeholder="Search jargon or abbreviation (e.g., NOC, EWS, IFSC, MICR, affidavit, encumbrance)..."
            value={searchTerm}
            maxLength={GLOSSARY_QUERY_MAX_LENGTH}
            aria-label="Search glossary terms"
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchTerm) {
                e.stopPropagation();
                e.preventDefault();
                setSearchTerm('');
              }
            }}
            style={{ border: 'none', background: 'transparent', padding: '0.2rem', width: '100%', outline: 'none' }}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear glossary search"
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-tertiary)',
                cursor: 'pointer',
                padding: '0.15rem',
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div
          role="group"
          aria-label="Filter dictionary by category"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.9rem' }}
        >
          {Object.entries(GLOSSARY_CATEGORY_LABELS).map(([catKey, catLabel]) => {
            const isSelected = selectedCategory === catKey;
            const count = categoryCounts?.[catKey] ?? 0;
            return (
              <button
                key={catKey}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedCategory(catKey)}
                style={{
                  padding: '0.22rem 0.55rem',
                  borderRadius: '999px',
                  fontSize: '0.72rem',
                  fontWeight: isSelected ? '700' : '500',
                  border: isSelected ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
                  background: isSelected ? 'var(--accent-main)' : 'transparent',
                  color: isSelected ? '#000000' : 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {catLabel} ({count})
              </button>
            );
          })}
        </div>

        {/* Suggestion Form Drawer */}
        {showSuggestModal && (
          <div
            style={{
              background: 'rgba(56, 189, 248, 0.05)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              borderRadius: '0.75rem',
              padding: '1rem',
              marginBottom: '1.25rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.9rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                Suggest an Administrative Definition or Correction
              </span>
              <button
                type="button"
                onClick={() => setShowSuggestModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSuggestionSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div>
                <input
                  type="text"
                  className="input-field"
                  placeholder="Term or Acronym (e.g., EWS, NOC)"
                  value={suggestTerm || searchTerm}
                  onChange={(e) => setSuggestTerm(e.target.value)}
                  required
                  style={{ width: '100%', fontSize: '0.82rem' }}
                />
              </div>
              <div>
                <textarea
                  className="input-field"
                  rows="2"
                  placeholder="Plain-language definition..."
                  value={suggestMeaning}
                  onChange={(e) => setSuggestMeaning(e.target.value)}
                  required
                  style={{ width: '100%', fontSize: '0.82rem' }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <input
                  type="text"
                  className="input-field"
                  placeholder="Official Source Circular / URL"
                  value={suggestRationale}
                  onChange={(e) => setSuggestRationale(e.target.value)}
                  required
                  style={{ fontSize: '0.82rem' }}
                />
                <input
                  type="email"
                  className="input-field"
                  placeholder="Your Email (Optional)"
                  value={suggestContact}
                  onChange={(e) => setSuggestContact(e.target.value)}
                  style={{ fontSize: '0.82rem' }}
                />
              </div>
              {submittedId && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--success)', fontSize: '0.8rem' }}>
                  <CheckCircle size={14} />
                  <span>Submitted (ID: {submittedId})</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowSuggestModal(false)}
                  className="btn btn-secondary"
                  style={{ padding: '0.3rem 0.75rem', fontSize: '0.78rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ padding: '0.3rem 0.85rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <Send size={12} />
                  <span>Submit Suggestion</span>
                </button>
              </div>
            </form>
          </div>
        )}

        <p role="status" aria-live="polite" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: isCloseMatch ? '0 0 0.75rem' : '0 0 0.5rem' }}>
          {isCloseMatch
            ? `No exact match for "${searchTerm.trim()}". Showing close spellings (${results.length}).`
            : `${results.length} term${results.length === 1 ? '' : 's'} shown.`}
        </p>

        {/* Terms list */}
        <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', paddingRight: '0.25rem' }}>
          {results.length === 0 ? (
            <div
              role="status"
              style={{
                textAlign: 'center',
                padding: '2rem',
                color: 'var(--text-secondary)',
                background: 'rgba(234, 179, 8, 0.08)',
                border: '1px solid rgba(234, 179, 8, 0.25)',
                borderRadius: '0.75rem',
              }}
            >
              <ShieldAlert size={26} color="#eab308" style={{ margin: '0 auto 0.5rem' }} />
              <div style={{ fontWeight: '700', fontSize: '1rem', color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                {searchTerm.trim()
                  ? `No verified definition found for "${searchTerm.trim()}".`
                  : 'No glossary entries match the selected category.'}
              </div>
              <p style={{ margin: '0 auto 1rem', fontSize: '0.82rem', maxWidth: '480px', lineHeight: '1.5' }}>
                Civic Help Setu does not invent automated or AI legal advice. If you know what this term means in your local administration, you can suggest it for reviewed publication.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={resetSearchAndCategory}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.82rem' }}
                >
                  Show all terms
                </button>
                {searchTerm.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setSuggestTerm(searchTerm);
                      setShowSuggestModal(true);
                    }}
                    className="btn btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
                  >
                    <MessageSquarePlus size={14} color="var(--accent-main)" />
                    <span>Suggest definition for "{searchTerm}"</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            results.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: '1.1rem',
                  borderRadius: '0.75rem',
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-light)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: 'var(--text-primary)' }}>
                      {item.term}
                    </h4>
                    <span
                      style={{
                        fontSize: '0.68rem',
                        padding: '0.1rem 0.45rem',
                        borderRadius: '999px',
                        border: '1px solid var(--border-light)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {item.categoryLabel}
                    </span>
                    <span
                      style={{
                        fontSize: '0.68rem',
                        padding: '0.1rem 0.45rem',
                        borderRadius: '999px',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        background: item.needsVerification ? 'rgba(234, 179, 8, 0.14)' : 'rgba(34, 197, 94, 0.12)',
                        color: item.needsVerification ? '#eab308' : '#22c55e',
                      }}
                    >
                      {item.needsVerification ? <AlertTriangle size={11} /> : <ShieldCheck size={11} />}
                      {item.needsVerification ? 'Needs verification' : 'Verified'}
                    </span>
                  </div>
                  {item.term !== item.englishTerm && (
                    <span style={{ fontSize: '0.78rem', color: 'var(--accent-main)', fontWeight: '600' }}>
                      {item.englishTerm}
                    </span>
                  )}
                </div>

                {item.acronymFullForms && item.acronymFullForms.length > 0 && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 0.4rem' }}>
                    <strong>Full forms:</strong>{' '}
                    {item.acronymFullForms.map((pair) => `${pair.acronym} — ${pair.fullForm}`).join('; ')}
                  </p>
                )}

                {item.needsVerification && item.verificationReasons?.length > 0 && (
                  <p style={{ fontSize: '0.78rem', color: '#eab308', margin: '0 0 0.4rem' }}>
                    <strong>Verification needed:</strong> {item.verificationReasons.join(' ')}
                  </p>
                )}

                <p style={{ fontSize: '0.875rem', color: 'var(--text-primary)', margin: '0 0 0.45rem', lineHeight: '1.5' }}>
                  <strong>In Simple Terms:</strong> {item.meaning}
                </p>

                {item.example && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 0.45rem' }}>
                    <strong>Example:</strong> {item.example}
                  </p>
                )}

                {item.context && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>
                    <strong>When is it needed?</strong> {item.context}
                  </div>
                )}

                {/* Reviewed Source & Related Services */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.4rem', borderTop: '1px dashed var(--border-light)' }}>
                  {item.source ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', flexWrap: 'wrap' }}>
                      <ShieldCheck size={13} color={item.needsVerification ? '#eab308' : 'var(--success)'} />
                      <span style={{ color: 'var(--text-tertiary)' }}>Source:</span>
                      {safeHttpUrl(item.source.url) ? (
                        <a
                          href={safeHttpUrl(item.source.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--accent-main)', display: 'inline-flex', alignItems: 'center', gap: '2px', textDecoration: 'underline' }}
                        >
                          {item.source.name}
                          <ExternalLink size={10} />
                        </a>
                      ) : (
                        <span>{item.source.name}</span>
                      )}
                      {item.source.reviewDate && (
                        <span style={{ color: 'var(--text-tertiary)' }}>
                          · Reviewed {item.source.reviewDate}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>No source recorded</span>
                  )}

                  {item.relatedServiceLinks && item.relatedServiceLinks.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Service guidance:</span>
                      {item.relatedServiceLinks.map((srv) => (
                        <ModalServiceLink key={srv.id} service={srv} onNavigate={onClose} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Actions */}
        <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-main)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setShowSuggestModal(!showSuggestModal)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--accent-main)',
              fontSize: '0.8rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.3rem',
            }}
          >
            <MessageSquarePlus size={14} />
            <span>Suggest a Term or Correction</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem' }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default CivicGlossaryModal;
