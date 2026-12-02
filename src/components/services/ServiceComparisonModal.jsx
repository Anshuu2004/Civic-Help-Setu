import { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Printer, Scale, FileDown, AlertTriangle, ExternalLink, Calendar, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  comparisonService,
  extractJurisdictionValues,
  generateAIExplanation,
  MIN_COMPARE_RECORDS,
  NOT_AVAILABLE,
  SOURCE_UNAVAILABLE,
  DATE_UNAVAILABLE,
  NON_ELIGIBILITY_NOTICE,
} from '../../services/comparisonService';
import { useModalKeyboard } from '../../hooks/useModalKeyboard';
import EligibilityComparisonExplainerSection from './EligibilityComparisonExplainerSection';
import RequirementComparisonPanel from './RequirementComparisonPanel';
import ServiceComparisonExportModal from './ServiceComparisonExportModal';

export const ComparisonValue = ({ value, partialUnavailable = false }) => {
  if (!value || value.length === 0) {
    return (
      <span className="compare-missing">
        {NOT_AVAILABLE}
        {partialUnavailable ? ' — do not assume requirements are identical' : ''}
      </span>
    );
  }
  if (value.length === 1) return <span>{value[0]}</span>;
  return (
    <ul className="compare-list">
      {value.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
};

const FieldProvenance = ({ cell }) => {
  if (!cell) return null;
  const { source, lastVerified, isDateMissing } = cell;

  return (
    <div className="compare-cell-meta">
      <span className="compare-cell-source">
        <span>Source: </span>
        {source?.url ? (
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="compare-source-link"
          >
            <span>{source.name || 'Official source'}</span>
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        ) : source?.name ? (
          <span>{source.name}</span>
        ) : (
          <span className="compare-missing-meta">{SOURCE_UNAVAILABLE}</span>
        )}
      </span>
      <span className="compare-cell-date">
        <Calendar size={11} aria-hidden="true" />
        {isDateMissing ? (
          <span className="compare-missing-meta">{DATE_UNAVAILABLE}</span>
        ) : (
          <span>Verified: {lastVerified}</span>
        )}
      </span>
    </div>
  );
};

const ServiceComparisonModal = ({ isOpen, onClose, comparedServices, onRemove, onClear }) => {
  const [highlightDiffs, setHighlightDiffs] = useState(true);
  const [showOnlyDiffs, setShowOnlyDiffs] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const modalRef = useModalKeyboard(isOpen, onClose);

  const safeServices = useMemo(
    () => (Array.isArray(comparedServices) ? comparedServices.filter(Boolean) : []),
    [comparedServices]
  );

  // Derived during render and declared before the early return, so the hook order never changes.
  const aiExplanation = useMemo(
    () =>
      safeServices.length >= MIN_COMPARE_RECORDS
        ? generateAIExplanation(safeServices)
        : null,
    [safeServices]
  );

  if (!isOpen) return null;

  const hasEnoughRecords = safeServices.length >= MIN_COMPARE_RECORDS;
  const matrix = hasEnoughRecords ? comparisonService.buildComparisonMatrix(safeServices) : [];
  const diffSummary = comparisonService.getDifferencesSummary(safeServices);
  const visibleMatrix = showOnlyDiffs ? matrix.filter((row) => row.differs) : matrix;

  const modal = (
    <div
      className="compare-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="compare-dialog animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-modal-title"
        tabIndex={-1}
      >
        <header className="compare-header">
          <div>
            <h2 id="compare-modal-title">Compare civic service requirements</h2>
            <p>
              Comparing {safeServices.length} of up to 3 verified service records across jurisdictions,
              documents, fees, and source verification dates.
            </p>
          </div>
          <div className="compare-header-actions">
            {hasEnoughRecords && (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => setShowExportModal(true)}>
                  <FileDown size={16} aria-hidden="true" /> Export Dossier
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                  <Printer size={16} aria-hidden="true" /> Print
                </button>
              </>
            )}
            <button type="button" className="compare-icon-btn" onClick={onClose} aria-label="Close comparison">
              <X size={22} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="compare-toolbar">
          <div className="compare-toolbar-controls">
            <label>
              <input
                type="checkbox"
                checked={highlightDiffs}
                onChange={(e) => setHighlightDiffs(e.target.checked)}
              />
              <span>Highlight differences</span>
            </label>
            {hasEnoughRecords && (
              <label>
                <input
                  type="checkbox"
                  checked={showOnlyDiffs}
                  onChange={(e) => setShowOnlyDiffs(e.target.checked)}
                />
                <span>Show only differences</span>
              </label>
            )}
          </div>
          <div className="compare-toolbar-summary">
            {diffSummary.totalRows > 0 && (
              <span className="compare-summary-pill">
                {diffSummary.differingRows} of {diffSummary.totalRows} fields differ
              </span>
            )}
            {diffSummary.unitMismatchRows > 0 && (
              <span className="compare-summary-pill compare-summary-pill--warn">
                {diffSummary.unitMismatchRows} unit difference{diffSummary.unitMismatchRows === 1 ? '' : 's'}
              </span>
            )}
            {safeServices.length > 0 && (
              <button type="button" className="compare-link-btn" onClick={onClear}>
                Clear all
              </button>
            )}
          </div>
        </div>

        <div className="compare-body">
          {safeServices.length === 0 ? (
            <div className="compare-empty">
              <Scale size={40} aria-hidden="true" />
              <p>No services selected for comparison.</p>
              <p>Tick Compare on at least 2 service cards to compare requirements side by side.</p>
            </div>
          ) : !hasEnoughRecords ? (
            <div className="compare-empty" role="status">
              <Scale size={40} aria-hidden="true" />
              <p>Select at least 2 service records to compare requirements across jurisdictions.</p>
              <p>
                Currently selected: <strong>{safeServices[0].name}</strong> (
                {extractJurisdictionValues(safeServices[0])[0] || 'Jurisdiction unavailable'}).
              </p>
              <button
                type="button"
                className="compare-link-btn"
                onClick={() => onRemove(safeServices[0].id)}
              >
                Remove {safeServices[0].name}
              </button>
            </div>
          ) : (
            <>
              <div className="compare-advisory-banner" role="note">
                <ShieldAlert size={16} aria-hidden="true" />
                <span>{NON_ELIGIBILITY_NOTICE}</span>
              </div>

              <table className="compare-table">
                <caption className="sr-only">
                  Side-by-side comparison of civic service requirements across jurisdictions
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Detail</th>
                    {safeServices.map((service) => {
                      const jurisdictionLabel = extractJurisdictionValues(service)[0];
                      return (
                        <th scope="col" key={service.id}>
                          <div className="compare-col-head">
                            <div>
                              <div>{service.name}</div>
                              <div className="compare-col-jurisdiction">
                                {jurisdictionLabel || 'Jurisdiction unavailable'}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="compare-icon-btn"
                              onClick={() => onRemove(service.id)}
                              aria-label={`Remove ${service.name} from comparison`}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleMatrix.map((row) => (
                    <tr
                      key={row.attribute}
                      className={highlightDiffs && row.differs ? 'compare-diff' : undefined}
                    >
                      <th scope="row">
                        <div className="compare-row-head">
                          <span>{row.attribute}</span>
                          <div className="compare-row-badges">
                            {row.differs && (
                              <span
                                className="compare-badge compare-badge--diff"
                                aria-label={`${row.attribute} differs across selected records`}
                              >
                                Differs
                              </span>
                            )}
                            {row.inconsistentUnits && (
                              <span className="compare-badge compare-badge--unit">
                                Inconsistent units
                              </span>
                            )}
                            {row.hasPartialUnavailable && (
                              <span className="compare-badge compare-badge--missing">
                                Partial data
                              </span>
                            )}
                          </div>
                        </div>
                        {row.unitWarning && (
                          <p className="compare-unit-note" role="note">
                            <AlertTriangle size={12} aria-hidden="true" />
                            <span>{row.unitWarning}</span>
                          </p>
                        )}
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={safeServices[i].id} data-label={safeServices[i].name}>
                          <div className="compare-cell-value">
                            <ComparisonValue
                              value={cell.value}
                              partialUnavailable={row.hasPartialUnavailable}
                            />
                          </div>
                          <FieldProvenance cell={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">Full guide</th>
                    {safeServices.map((service) => (
                      <td key={service.id} data-label={service.name}>
                        <Link to={`/services/${service.id}`} className="btn btn-primary" onClick={onClose}>
                          View guide
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>

              <RequirementComparisonPanel comparedServices={safeServices} />
              <EligibilityComparisonExplainerSection comparedServices={safeServices} />

              {aiExplanation && aiExplanation.explanation && (
                <div className="ai-explanation-section compare-ai-summary">
                  <h3>Recorded Difference Summary</h3>
                  <p>{aiExplanation.explanation}</p>
                  <p className="compare-ai-disclaimer">
                    Summary reflects recorded catalogue fields only — does not declare eligibility. Verify against official sources.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
        <ServiceComparisonExportModal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
          comparedServices={safeServices}
        />
      </div>
    </div>
  );

  // Portal to body so the fixed overlay is not trapped by animated page ancestors.
  return typeof document === 'undefined' ? modal : createPortal(modal, document.body);
};

export default ServiceComparisonModal;
