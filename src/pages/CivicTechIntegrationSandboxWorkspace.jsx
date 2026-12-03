import { useState } from 'react';

const DEFAULT_FIXTURES = [
  {
    fixtureId: 'SYN-FIX-SERVICES-01',
    endpoint: '/api/v1/sandbox/services',
    title: 'Synthetic Civic Service Directory',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic contract modeled on public state service charter schemas',
    uncertaintyNote: 'Synthetic test values only; statutory days and fees do not represent live district schedules.',
    requiresHumanReview: false
  },
  {
    fixtureId: 'SYN-FIX-ELIGIBILITY-01',
    endpoint: '/api/v1/sandbox/eligibility/evaluate',
    title: 'Synthetic Eligibility Evaluation Fixture',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic threshold fixture (annualIncome <= 100000)',
    uncertaintyNote: 'Rule thresholds are synthetic placeholders; official eligibility requires department verification.',
    requiresHumanReview: true
  },
  {
    fixtureId: 'SYN-FIX-WEBHOOK-01',
    endpoint: '/api/v1/sandbox/webhooks/test',
    title: 'Synthetic Webhook Delivery Receipt',
    jurisdiction: 'TEST_STATE',
    isSyntheticFixture: true,
    sourceBasis: 'Synthetic webhook payload contract',
    uncertaintyNote: 'No external network call is dispatched in sandbox isolation mode.',
    requiresHumanReview: false
  }
];

const AVAILABLE_SCOPES = [
  'SERVICES_READ',
  'ELIGIBILITY_SIMULATE',
  'FIXTURES_READ',
  'WEBHOOK_TEST'
];

export default function CivicTechIntegrationSandboxWorkspace() {
  const [consumerName, setConsumerName] = useState('PartnerNGO_Portal');
  const [tenantId, setTenantId] = useState('partner-ngo');
  const [selectedScopes, setSelectedScopes] = useState(['SERVICES_READ', 'ELIGIBILITY_SIMULATE']);
  const [selectedEndpoint, setSelectedEndpoint] = useState('/api/v1/sandbox/services');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [statusMessage, setStatusMessage] = useState('Sandbox isolated from production. Only synthetic fixtures are served.');
  const [responsePreview, setResponsePreview] = useState(null);
  const [credentials, setCredentials] = useState([]);

  function toggleScope(scope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    );
  }

  async function handleIssueCredential(event) {
    event.preventDefault();
    try {
      const res = await fetch('/api/civic-tech-integration-sandbox/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'maintainer-ui',
          'x-user-role': 'sandbox_maintainer'
        },
        body: JSON.stringify({
          consumerName,
          tenantId,
          scope: selectedScopes
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.message || 'Unable to issue sandbox credential.');
        return;
      }
      setApiKeyInput(data.credential.apiKey);
      setCredentials((prev) => [data.credential, ...prev]);
      setStatusMessage(`Issued scoped sandbox token for ${data.credential.consumerName}.`);
    } catch {
      setStatusMessage('Network error while issuing sandbox credential.');
    }
  }

  async function handleExecuteSandbox() {
    try {
      const res = await fetch('/api/civic-tech-integration-sandbox/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: apiKeyInput,
          endpoint: selectedEndpoint,
          environment: 'sandbox'
        })
      });
      const data = await res.json();
      setResponsePreview(data);
      setStatusMessage(data.ok ? `Executed synthetic request on ${selectedEndpoint}.` : (data.message || 'Request blocked.'));
    } catch {
      setStatusMessage('Network error while executing sandbox request.');
    }
  }

  async function handleRevokeToken(targetKey) {
    try {
      const res = await fetch('/api/civic-tech-integration-sandbox/credentials/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'maintainer-ui',
          'x-user-role': 'sandbox_maintainer'
        },
        body: JSON.stringify({ apiKey: targetKey, reason: 'Operator revocation from sandbox workspace' })
      });
      const data = await res.json();
      if (data.revoked) {
        setCredentials((prev) =>
          prev.map((c) => (c.apiKey === targetKey ? { ...c, revoked: true } : c))
        );
        setStatusMessage(`Revoked token ${data.tokenId}.`);
      } else {
        setStatusMessage(data.message || 'Unable to revoke token.');
      }
    } catch {
      setStatusMessage('Network error while revoking token.');
    }
  }

  async function handleResetTenant() {
    try {
      const res = await fetch('/api/civic-tech-integration-sandbox/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'maintainer-ui',
          'x-user-role': 'sandbox_maintainer'
        },
        body: JSON.stringify({ tenantId })
      });
      const data = await res.json();
      setStatusMessage(
        data.reset
          ? `Reset isolated sandbox state for tenant "${data.tenantId}".`
          : (data.message || 'Reset failed.')
      );
    } catch {
      setStatusMessage('Network error while resetting sandbox tenant.');
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 text-slate-900 dark:text-slate-100">
      <header className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
          Isolated Integration Environment
        </p>
        <h1 className="mt-1 text-2xl font-bold">Civic-Tech Integration Sandbox</h1>
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
          Test external civic-tech integrations against synthetic fixtures and scoped test tokens.
          Production credentials, live citizen records, and personal identifiers (Aadhaar, PAN, phone, email) are strictly blocked.
        </p>
      </header>

      <div
        role="status"
        aria-live="polite"
        className="mb-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-700 dark:bg-slate-900"
      >
        {statusMessage}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-labelledby="token-form-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <h2 id="token-form-heading" className="text-lg font-semibold">
            1. Issue Scoped Sandbox Token
          </h2>
          <form onSubmit={handleIssueCredential} className="mt-4 space-y-4">
            <div>
              <label htmlFor="sandbox-consumer-name" className="block text-sm font-medium">
                Partner / Consumer Name
              </label>
              <input
                id="sandbox-consumer-name"
                type="text"
                value={consumerName}
                onChange={(e) => setConsumerName(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="sandbox-tenant-id" className="block text-sm font-medium">
                Isolated Tenant ID
              </label>
              <input
                id="sandbox-tenant-id"
                type="text"
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              />
            </div>

            <fieldset>
              <legend className="text-sm font-medium">Allowed Scopes (Least Privilege)</legend>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {AVAILABLE_SCOPES.map((scope) => (
                  <label key={scope} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    <span>{scope}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                Issue Test Token
              </button>
              <button
                type="button"
                onClick={handleResetTenant}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-500 dark:border-slate-600 dark:hover:bg-slate-800"
              >
                Reset Tenant State
              </button>
            </div>
          </form>
        </section>

        <section
          aria-labelledby="execute-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <h2 id="execute-heading" className="text-lg font-semibold">
            2. Test Synthetic Endpoint
          </h2>
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="sandbox-api-key" className="block text-sm font-medium">
                Sandbox API Key
              </label>
              <input
                id="sandbox-api-key"
                type="text"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="SBX_KEY_..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="sandbox-endpoint" className="block text-sm font-medium">
                Synthetic Endpoint
              </label>
              <select
                id="sandbox-endpoint"
                value={selectedEndpoint}
                onChange={(e) => setSelectedEndpoint(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              >
                {DEFAULT_FIXTURES.map((fixture) => (
                  <option key={fixture.fixtureId} value={fixture.endpoint}>
                    {fixture.endpoint} — {fixture.title}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExecuteSandbox}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              Run Synthetic Request
            </button>

            {responsePreview && (
              <pre
                aria-label="Sandbox response output"
                className="max-h-48 overflow-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100"
              >
                {JSON.stringify(responsePreview, null, 2)}
              </pre>
            )}
          </div>
        </section>
      </div>

      <section
        aria-labelledby="fixtures-heading"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 id="fixtures-heading" className="text-lg font-semibold">
          Synthetic Fixture Catalog &amp; Uncertainty Notices
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {DEFAULT_FIXTURES.map((fixture) => (
            <article
              key={fixture.fixtureId}
              className="rounded-lg border border-slate-200 p-4 dark:border-slate-700"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  {fixture.fixtureId}
                </span>
                <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
                  Synthetic
                </span>
              </div>
              <h3 className="mt-2 font-semibold">{fixture.title}</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Source basis: {fixture.sourceBasis}
              </p>
              <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
                {fixture.uncertaintyNote}
              </p>
              {fixture.requiresHumanReview && (
                <p className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                  Requires human review before external partner go-live.
                </p>
              )}
            </article>
          ))}
        </div>
      </section>

      {credentials.length > 0 && (
        <section
          aria-labelledby="issued-tokens-heading"
          className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <h2 id="issued-tokens-heading" className="text-lg font-semibold">
            Active Session Sandbox Tokens
          </h2>
          <ul className="mt-3 space-y-2">
            {credentials.map((cred) => (
              <li
                key={cred.tokenId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
              >
                <div>
                  <span className="font-medium">{cred.consumerName}</span>{' '}
                  <span className="text-xs text-slate-500">({cred.tenantId})</span>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Scopes: {cred.scope.join(', ')} · Status: {cred.revoked ? 'Revoked' : 'Active'}
                  </div>
                </div>
                {!cred.revoked && (
                  <button
                    type="button"
                    onClick={() => handleRevokeToken(cred.apiKey)}
                    className="rounded border border-rose-300 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:text-rose-300"
                  >
                    Revoke Token
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
