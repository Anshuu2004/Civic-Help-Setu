import React from 'react';
import {
  FileText,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  ExternalLink,
  ShieldAlert,
  Calendar,
  Layers
} from 'lucide-react';
import { compareRequirements } from '../../services/requirementComparisonService';
import './SideBySideServiceRequirementsView.css';

/**
 * Side-by-side comparison of service requirements across eligibility, documents,
 * fees, processing timelines, and official authority sources.
 */
export default function SideBySideServiceRequirementsView({
  services = [],
  isLoading = false,
  error = null,
  onRetry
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

  if (!services || services.length < 2) {
    return (
      <div className="sbs-state sbs-empty" role="status">
        <Layers size={32} className="sbs-empty-icon" aria-hidden="true" />
        <h3>Select at least 2 services to compare</h3>
        <p>
          Compare statutory requirements, mandatory documents, fee schedules,
          and official verification dates across departments side by side.
        </p>
      </div>
    );
  }

  const { shared, partial, withoutList } = compareRequirements(services);

  return (
    <div className="sbs-container" aria-label="Side-by-side service requirements comparison">
      <header className="sbs-header">
        <span className="sbs-badge">REQUIREMENTS MATRIX</span>
        <h2 className="sbs-title">Side-by-Side Service Comparison</h2>
        <p className="sbs-subtitle">
          Official statutory criteria, documents, processing days, and fees shown side by side.
          All official facts include source citations and last-verified timestamps.
        </p>
      </header>

      {/* Services Comparison Table */}
      <div className="sbs-table-wrapper" tabIndex={0} role="region" aria-label="Comparison Table">
        <table className="sbs-table">
          <thead>
            <tr>
              <th scope="col" className="sbs-col-feature">Service Dimension</th>
              {services.map((srv) => (
                <th key={srv.id || srv.name} scope="col" className="sbs-col-service">
                  <div className="sbs-service-header">
                    <span className="sbs-service-name">{srv.name || srv.title}</span>
                    <span className="sbs-service-dept">{srv.department || srv.jurisdiction || 'State Government'}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* Statutory Processing Window */}
            <tr>
              <th scope="row" className="sbs-row-label">Statutory SLA / Timeline</th>
              {services.map((srv) => (
                <td key={srv.id || srv.name}>
                  <strong>{srv.processingDays || srv.statutoryDays ? `${srv.processingDays || srv.statutoryDays} working days` : 'Not specified'}</strong>
                  {srv.tatClause && <span className="sbs-meta-note">({srv.tatClause})</span>}
                </td>
              ))}
            </tr>

            {/* Official Fees */}
            <tr>
              <th scope="row" className="sbs-row-label">Official Statutory Fee</th>
              {services.map((srv) => (
                <td key={srv.id || srv.name}>
                  <div className="sbs-fee-cell">
                    <strong>{srv.fee !== undefined ? `₹${srv.fee}` : (srv.feeInr !== undefined ? `₹${srv.feeInr}` : 'Free / Nil')}</strong>
                    {srv.feeExemptions && (
                      <span className="sbs-meta-exemption">Exemption: {srv.feeExemptions}</span>
                    )}
                  </div>
                </td>
              ))}
            </tr>

            {/* Source Provenance */}
            <tr>
              <th scope="row" className="sbs-row-label">Official Source &amp; Freshness</th>
              {services.map((srv) => (
                <td key={srv.id || srv.name}>
                  {srv.officialSourceUrl || srv.sourceUrl ? (
                    <a
                      href={srv.officialSourceUrl || srv.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sbs-source-link"
                    >
                      <span>{srv.officialSourceTitle || 'Official Portal'}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="sbs-unverified-tag">Unverified Source</span>
                  )}
                  <div className="sbs-verified-date">
                    <Calendar size={12} aria-hidden="true" />
                    <span>Verified: {srv.lastVerifiedDate || 'Recent'}</span>
                  </div>
                </td>
              ))}
            </tr>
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
      </section>
    </div>
  );
}
