import { useState, useMemo } from 'react';
import {
  CATALOG_ROLE_MATRIX,
  CATALOG_ACTIONS,
  evaluateCatalogPermission,
  listScopedCatalogServices,
  applyScopedCatalogEdit,
  assignCatalogRoleScope,
} from '../services/roleScopedCatalogPermissionService';

export default function RoleScopedCatalogPermissionsWorkspace({ initialServices = null }) {
  const [selectedRole, setSelectedRole] = useState('jurisdiction_editor');
  const [actorJurisdiction, setActorJurisdiction] = useState('Maharashtra');
  const [selectedAction, setSelectedAction] = useState('edit');
  const [targetJurisdiction, setTargetJurisdiction] = useState('Maharashtra');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [updatedSummary, setUpdatedSummary] = useState('');
  const [targetActorId, setTargetActorId] = useState('');
  const [assignRole, setAssignRole] = useState('jurisdiction_editor');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { services, error } = useMemo(() => {
    void refreshNonce;
    try {
      return { services: listScopedCatalogServices({ services: initialServices }), error: null };
    } catch (err) {
      return { services: [], error: err.message || 'Unable to load catalog services.' };
    }
  }, [initialServices, refreshNonce]);

  const activeService = useMemo(() => {
    if (services.length === 0) return null;
    return services.find((s) => s.id === selectedServiceId) || services[0];
  }, [services, selectedServiceId]);

  const evaluation = useMemo(() => {
    return evaluateCatalogPermission({
      actor: { role: selectedRole, jurisdictions: actorJurisdiction ? [actorJurisdiction] : [] },
      action: selectedAction,
      targetJurisdiction,
    });
  }, [selectedRole, actorJurisdiction, selectedAction, targetJurisdiction]);

  const handleScopedEdit = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!activeService) return;
    try {
      const res = applyScopedCatalogEdit({
        serviceId: activeService.id,
        updates: updatedSummary.trim() ? { description: updatedSummary.trim() } : {},
        action: selectedAction,
        actor: { role: selectedRole, jurisdictions: actorJurisdiction ? [actorJurisdiction] : [] },
        services: initialServices,
      });
      setFeedback({
        type: 'success',
        text: `Allowed "${selectedAction}" on "${res.service.name || res.service.id}" as "${res.permission.role}".`,
      });
      setUpdatedSummary('');
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Action denied.' });
    }
  };

  const handleAssignRole = (e) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const assigned = assignCatalogRoleScope({
        targetActorId,
        role: assignRole,
        jurisdictions: actorJurisdiction ? [actorJurisdiction] : [],
        actor: { role: selectedRole, jurisdictions: actorJurisdiction ? [actorJurisdiction] : [] },
      });
      setFeedback({
        type: 'success',
        text: `Assigned "${assigned.role}" to "${assigned.targetActorId}" (${assigned.jurisdictions.join(', ') || 'Global'}).`,
      });
      setTargetActorId('');
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Role assignment denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Role-Scoped Catalog Permissions
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Inspect and enforce role-based, jurisdiction-scoped access controls for civic catalog
          editing, source verification, archiving, and role delegation.
        </p>
      </header>

      <section aria-label="Role capability matrix" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>Role Matrix</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
          {Object.entries(CATALOG_ROLE_MATRIX).map(([roleName, policy]) => (
            <div
              key={roleName}
              style={{
                padding: '0.85rem',
                borderRadius: '0.65rem',
                border: '1px solid var(--color-border, #e2e8f0)',
                backgroundColor: 'var(--color-surface, #ffffff)',
              }}
            >
              <strong style={{ display: 'block', marginBottom: '0.25rem' }}>{roleName}</strong>
              <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0 0 0.4rem 0' }}>{policy.description}</p>
              <div style={{ fontSize: '0.78rem', color: '#1e293b' }}>
                Actions: {policy.actions.join(', ')}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                Scope: {policy.jurisdictionScoped ? 'Jurisdiction-scoped' : 'Global'}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-label="Permission evaluator"
        style={{
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1.25rem',
        }}
      >
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 0 }}>Simulate &amp; Enforce Scope</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label htmlFor="perm-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Actor role
            </label>
            <select
              id="perm-role"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {Object.keys(CATALOG_ROLE_MATRIX).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="perm-actor-jur" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Actor jurisdiction
            </label>
            <input
              id="perm-actor-jur"
              type="text"
              value={actorJurisdiction}
              onChange={(e) => setActorJurisdiction(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="perm-action" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Catalog action
            </label>
            <select
              id="perm-action"
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {CATALOG_ACTIONS.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="perm-target-jur" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Target jurisdiction
            </label>
            <input
              id="perm-target-jur"
              type="text"
              value={targetJurisdiction}
              onChange={(e) => setTargetJurisdiction(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>
        </div>

        <div
          role="status"
          style={{
            marginTop: '0.85rem',
            padding: '0.65rem 0.9rem',
            borderRadius: '0.5rem',
            backgroundColor: evaluation.allowed ? '#f0fdf4' : '#fef2f2',
            color: evaluation.allowed ? '#166534' : '#b91c1c',
            border: `1px solid ${evaluation.allowed ? '#bbf7d0' : '#fecaca'}`,
          }}
        >
          <strong>{evaluation.allowed ? 'ALLOWED' : 'DENIED'}</strong> ({evaluation.status}): {evaluation.reason}
        </div>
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
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={() => setRefreshNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}

      {!error && services.length === 0 && (
        <div role="status" style={{ padding: '1.5rem', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          No catalog services available.
        </div>
      )}

      {!error && services.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
          <form
            onSubmit={handleScopedEdit}
            style={{
              padding: '1rem',
              borderRadius: '0.75rem',
              border: '1px solid var(--color-border, #e2e8f0)',
              backgroundColor: 'var(--color-surface, #ffffff)',
            }}
          >
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Execute Scoped Catalog Action</h3>
            <label htmlFor="perm-svc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Target service
            </label>
            <select
              id="perm-svc"
              value={activeService?.id || ''}
              onChange={(e) => setSelectedServiceId(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.6rem 0' }}
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || s.title || s.id}
                </option>
              ))}
            </select>

            <label htmlFor="perm-desc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Updated summary (no PII)
            </label>
            <input
              id="perm-desc"
              type="text"
              value={updatedSummary}
              onChange={(e) => setUpdatedSummary(e.target.value)}
              placeholder="Verified official portal instructions"
              style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.75rem 0' }}
            />
            <button type="submit">Apply Scoped Action</button>
          </form>

          <form
            onSubmit={handleAssignRole}
            style={{
              padding: '1rem',
              borderRadius: '0.75rem',
              border: '1px solid var(--color-border, #e2e8f0)',
              backgroundColor: 'var(--color-surface, #ffffff)',
            }}
          >
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Assign Role Scope (Admin Only)</h3>
            <label htmlFor="perm-handle" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Opaque reviewer handle (no PII)
            </label>
            <input
              id="perm-handle"
              type="text"
              value={targetActorId}
              onChange={(e) => setTargetActorId(e.target.value)}
              placeholder="e.g., editor-mh-01"
              style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.6rem 0' }}
              required
            />

            <label htmlFor="perm-assign-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Assigned role
            </label>
            <select
              id="perm-assign-role"
              value={assignRole}
              onChange={(e) => setAssignRole(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.75rem 0' }}
            >
              {Object.keys(CATALOG_ROLE_MATRIX).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button type="submit">Assign Role Scope</button>
          </form>
        </div>
      )}
    </main>
  );
}
