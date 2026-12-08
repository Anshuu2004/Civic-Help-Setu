import {
  FileText,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Calendar,
  Layers,
  MapPin,
} from 'lucide-react';
import { compareRequirements } from '../../services/requirementComparisonService';
import {
  comparisonService,
  extractJurisdictionValues,
  NOT_AVAILABLE,
  SOURCE_UNAVAILABLE,
  DATE_UNAVAILABLE,
  NON_ELIGIBILITY_NOTICE,
} from '../../services/comparisonService';
import './SideBySideServiceRequirementsView.css';

const REQUIRED_MATRIX_KEYS = new Set([
  'jurisdiction',
  'processingTime',
  'fees',
  'documents',
]);

const ROW_LABEL_OVERRIDES = {
  jurisdiction: 'Jurisdiction',
  processingTime: 'Statutory SLA / Timeline',
  fees: 'Official Statutory Fee',
  documents: 'Required Documents',
};

const renderCellValue = (cell, partialUnavailable) => {
  if (!cell || cell.isUnavailable) {
    return (
      <span className="sbs-unavailable">
        {NOT_AVAILABLE}
        {partialUnavailable ? ' — do not assume identical' : ''}
      </span>
    );
  }
  if (cell.value.length === 1) {
    return <strong>{cell.value[0]}</strong>;
  }
  return (
    <ul className="sbs-cell-list">
      {cell.value.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
};

/**
 * Side-by-side comparison of verified service requirements across jurisdictions,
 * required documents, fees, timelines, and per-field source verification dates.
 */
export default function SideBySideServiceRequirementsView({
  services = [],
  isLoading = false,
  error = null,
  onRetry,
}) {
  if (isLoading) {
    return (
      <div className="sbs-state sbs-loading" role="status" aria-live="polite">
        <div className="sbs-spinner" />
        <p>Loading service requirement comparison...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="sbs-state sbs-error" role="alert">
        <AlertCircle size={28} className="sbs-error-icon" aria-hidden="true" />
        <h3>Failed to compare service requirements</h3>
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="sbs-btn sbs-btn-retry" onClick={onRetry}>
            Try Again
          </button>
        )}
      </div>
    );
  }

  const safeServices = Array.isArray(services) ? services.filter(Boolean) : [];
  if (safeServices.length < 2) {
    return (
      <div className="sbs-state sbs-empty" role="status">
        <Layers size={32} className="sbs-empty-icon" aria-hidden="true" />
        <h3>Select at least 2 services to compare</h3>
        <p>
          Compare statutory requirements, jurisdiction scope, mandatory documents, fee schedules,
          and official verification dates across jurisdictions side by side.
        </p>
      </div>
    );
  }

  const { shared, partial, withoutList } = compareRequirements(safeServices);
  const fullMatrix = comparisonService.buildComparisonMatrix(safeServices);
  const matrixRows = fullMatrix.filter((row) => REQUIRED_MATRIX_KEYS.has(row.key));

  return (
    <div className="sbs-container" aria-label="Side-by-side service requirements comparison">
      <header className="sbs-header">
        <span className="sbs-badge">REQUIREMENTS MATRIX</span>
        <h2 className="sbs-title">Side-by-Side Service Comparison</h2>
        <p className="sbs-subtitle">
          Verified jurisdiction scope, required documents, statutory timelines, and fees shown side by side.
          Each field lists its source and last-verified date, and unavailable fields are marked explicitly.
        </p>
      </header>

      <div className="sbs-advisory" role="note">
        <ShieldAlert size={16} aria-hidden="true" />
        <span>{NON_ELIGIBILITY_NOTICE}</span>
      </div>

      {/* Services Comparison Table */}
      <div className="sbs-table-wrapper" tabIndex={0} role="region" aria-label="Comparison Table">
        <table className="sbs-table">
          <caption className="sr-only">
            Side-by-side comparison of civic service requirements across jurisdictions
          </caption>
          <thead>
            <tr>
              <th scope="col" className="sbs-col-feature">Service Dimension</th>
              {safeServices.map((srv) => {
                const serviceLabel = srv.name || srv.title || 'Unnamed service';
                const jurisdictionLabel = extractJurisdictionValues(srv)[0];
                return (
                  <th key={srv.id || serviceLabel} scope="col" className="sbs-col-service">
                    <div className="sbs-service-header">
                      <span className="sbs-service-name">{serviceLabel}</span>
                      <span className="sbs-service-dept">
                        {srv.department || 'Department unavailable'}
                      </span>
                      <span className="sbs-service-jurisdiction">
                        <MapPin size={12} aria-hidden="true" />
                        <span>{jurisdictionLabel || 'Jurisdiction unavailable'}</span>
                      </span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {matrixRows.map((row) => (
              <tr
                key={row.key}
                className={row.differs ? 'sbs-row-diff' : undefined}
              >
                <th scope="row" className="sbs-row-label">
                  <div className="sbs-row-label-head">
                    <span>{ROW_LABEL_OVERRIDES[row.key] || row.attribute}</span>
                    <div className="sbs-row-badges">
                      {row.differs && (
                        <span className="sbs-diff-badge">Differs</span>
                      )}
                      {row.inconsistentUnits && (
                        <span className="sbs-unit-badge">Inconsistent units</span>
                      )}
                      {row.hasPartialUnavailable && (
                        <span className="sbs-missing-badge">Partial data</span>
                      )}
                    </div>
                  </div>
                  {row.unitWarning && (
                    <span className="sbs-unit-warning" role="note">
                      <AlertTriangle size={12} aria-hidden="true" />
                      <span>{row.unitWarning}</span>
                    </span>
                  )}
                </th>
                {row.cells.map((cell, index) => {
                  const srv = safeServices[index];
                  const serviceLabel = srv.name || srv.title || `Service ${index + 1}`;
                  return (
                    <td key={srv.id || serviceLabel} data-label={serviceLabel}>
                      <div className="sbs-cell-value">
                        {renderCellValue(cell, row.hasPartialUnavailable)}
                      </div>
                      {row.key === 'fees' && srv.feeExemptions && (
                        <span className="sbs-meta-exemption">Exemption: {srv.feeExemptions}</span>
                      )}
                      {row.key === 'processingTime' && srv.tatClause && (
                        <span className="sbs-meta-note">({srv.tatClause})</span>
                      )}
                      <div className="sbs-field-provenance">
                        {cell.source?.url ? (
                          <a
                            href={cell.source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sbs-source-link"
                          >
                            <span>{cell.source.name || 'Official Portal'}</span>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : cell.source?.name ? (
                          <span className="sbs-source-text">{cell.source.name}</span>
                        ) : (
                          <span className="sbs-unverified-tag">{SOURCE_UNAVAILABLE}</span>
                        )}
                        <div className="sbs-verified-date">
                          <Calendar size={12} aria-hidden="true" />
                          <span>
                            {cell.isDateMissing ? DATE_UNAVAILABLE : `Verified: ${cell.lastVerified}`}
                          </span>
                        </div>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Document Matrix Sections */}
      <section className="sbs-doc-analysis" aria-label="Document overlap analysis">
        <h3 className="sbs-doc-heading">Document Overlap &amp; Common Papers</h3>

        <div className="sbs-doc-grid">
          <div className="sbs-doc-card">
            <h4>Shared by All Compared Services ({shared.length})</h4>
            {shared.length === 0 ? (
              <p className="sbs-doc-empty">No common documents required across all selected services.</p>
            ) : (
              <ul className="sbs-doc-list">
                {shared.map((doc) => (
                  <li key={doc.id}>
                    <CheckCircle2 size={16} className="sbs-check-icon" aria-hidden="true" />
                    <span>{doc.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="sbs-doc-card">
            <h4>Service-Specific Documents ({partial.length})</h4>
            {partial.length === 0 ? (
              <p className="sbs-doc-empty">No unique documents required.</p>
            ) : (
              <ul className="sbs-doc-list">
                {partial.map((doc) => (
                  <li key={doc.id}>
                    <FileText size={16} className="sbs-doc-icon" aria-hidden="true" />
                    <div>
                      <span>{doc.label}</span>
                      <div className="sbs-doc-tags">
                        {doc.entries.map((e) => (
                          <span key={e.serviceId} className="sbs-doc-pill">
                            {e.serviceName}
                          </span>
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {withoutList.length > 0 && (
          <p role="status" className="sbs-doc-missing-note">
            Document checklist unavailable for: {withoutList.map((s) => s.name || s.title).join(', ')}. Do not assume no documents are required.
          </p>
        )}
      </section>
    </div>
  );
}
